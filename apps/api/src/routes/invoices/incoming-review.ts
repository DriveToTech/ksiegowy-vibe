import type { FastifyPluginAsync } from 'fastify';
import { requireExplicitKsefEnvironment } from '../../lib/ksef-environment.js';
import type { ConfirmIncomingInvoiceBody, IncomingInvoiceDetail } from '@ksiegowy/types';
import { IncomingInvoiceReviewService } from '../../services/incoming-invoice-review.service.js';
import { serializeDetail } from './incoming-response.js';
import { incomingDetailSchema, type InvoiceParams } from './incoming-schemas.js';

const confirmBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    contractorId: { type: 'string', minLength: 1 },
    invoiceNumber: { type: 'string' },
    issueDate: { type: 'string', format: 'date' },
    saleDate: { type: 'string', format: 'date' },
    totalNet: { type: 'string', pattern: '^[0-9]+([.][0-9]+)?$' },
    totalVat: { type: 'string', pattern: '^[0-9]+([.][0-9]+)?$' },
    totalGross: { type: 'string', pattern: '^[0-9]+([.][0-9]+)?$' },
    currency: { type: 'string' },
    notes: { type: 'string' },
  },
} as const;

export const incomingInvoiceReviewRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const reviewService = new IncomingInvoiceReviewService(fastify.prisma);

  /**
   * POST /companies/:companyId/incoming/:id/confirm
   * Confirms the incoming invoice after OCR review. Auto-links contractor by NIP if possible.
   */
  fastify.post<{ Params: InvoiceParams; Body: ConfirmIncomingInvoiceBody }>(
    '/companies/:companyId/incoming/:id/confirm',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: { body: confirmBodySchema, response: { 200: incomingDetailSchema } },
    },
    async (request): Promise<IncomingInvoiceDetail> => {
      const { companyId, id } = request.params;
      const selectedEnvironment = requireExplicitKsefEnvironment(request);

      return serializeDetail(await reviewService.confirmInvoice({
        companyId,
        invoiceId: id,
        environment: selectedEnvironment,
        confirmation: request.body,
      }));
    }
  );

  /**
   * POST /companies/:companyId/incoming/:id/reject
   * Rejects the incoming invoice.
   */
  fastify.post<{ Params: InvoiceParams }>(
    '/companies/:companyId/incoming/:id/reject',
    { onRequest: [fastify.authenticate], preHandler: [fastify.requireCompanyRole('ACCOUNTANT')] },
    async (request, reply) => {
      const { companyId, id } = request.params;
      const selectedEnvironment = requireExplicitKsefEnvironment(request);

      await reviewService.rejectInvoice({ companyId, invoiceId: id, environment: selectedEnvironment });

      return reply.code(204).send();
    }
  );
};
