import type { FastifyPluginAsync } from 'fastify';
import { requireExplicitKsefEnvironment } from '../../lib/ksef-environment.js';
import type { InvoiceDetail } from '@ksiegowy/types';
import { InvoiceIssuanceService } from '../../services/invoice-issuance.service.js';
import { serializeInvoice } from './outgoing-response.js';
import { invoiceParamsSchema, invoiceResponseSchema, type InvoiceParams } from './outgoing-schemas.js';

export const outgoingInvoiceIssuanceRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const issuanceService = new InvoiceIssuanceService(fastify.prisma, fastify.log, process.env['STORAGE_BASE_PATH'] ?? './storage');

  /**
   * POST /companies/:companyId/invoices/:id/issue
   * Transitions DRAFT → ISSUING → ISSUED: reserves the invoice number, then
   * generates and verifies PDF + XML before creating the final status.
   * Stale ISSUING rows are reset to DRAFT while retaining their number.
   */
  fastify.post<{ Params: InvoiceParams }>(
    '/companies/:companyId/invoices/:id/issue',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: {
        params: invoiceParamsSchema,
        response: {
          200: invoiceResponseSchema
        }
      }
    },
    async (request): Promise<InvoiceDetail> => {
      const { companyId, id } = request.params;
      const environment = requireExplicitKsefEnvironment(request);

      return serializeInvoice(await issuanceService.issueInvoice({ companyId, invoiceId: id, environment }));
    }
  );
};
