import type { FastifyPluginAsync } from 'fastify';
import {
  KSEF_ENVIRONMENT_QUERY_SCHEMA,
  requireExplicitKsefEnvironment,
  resolveEffectiveKsefEnvironment,
} from '../../lib/ksef-environment.js';
import type { SendInvoiceEmailResponse } from '@ksiegowy/types';
import { InvoiceDocumentService } from '../../services/invoice-document.service.js';
import { InvoiceEmailService } from '../../services/invoice-email.service.js';
import { invoiceParamsSchema, type InvoiceParams } from './outgoing-schemas.js';

export const outgoingInvoiceDeliveryRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const documentService = new InvoiceDocumentService(fastify.prisma);

  /**
   * GET /companies/:companyId/invoices/:id/pdf
   * Streams the PDF file for the invoice.
   */
  fastify.get<{ Params: InvoiceParams }>(
    '/companies/:companyId/invoices/:id/pdf',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: {
        params: invoiceParamsSchema,
        querystring: KSEF_ENVIRONMENT_QUERY_SCHEMA,
      }
    },
    async (request, reply) => {
      const { companyId, id } = request.params;
      const environment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);

      const { data, fileName } = await documentService.readDocument({ companyId, invoiceId: id, environment, extension: 'pdf' });

      reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `attachment; filename="${fileName}"`)
        .header('Content-Length', data.length);

      return reply.send(data);
    }
  );

  /**
   * GET /companies/:companyId/invoices/:id/xml
   * Streams the FA(3) XML file for the invoice.
   */
  fastify.get<{ Params: InvoiceParams }>(
    '/companies/:companyId/invoices/:id/xml',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: {
        params: invoiceParamsSchema
      }
    },
    async (request, reply) => {
      const { companyId, id } = request.params;
      const environment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);

      const { data, fileName } = await documentService.readDocument({ companyId, invoiceId: id, environment, extension: 'xml' });

      reply
        .header('Content-Type', 'application/xml')
        .header('Content-Disposition', `attachment; filename="${fileName}"`)
        .header('Content-Length', data.length);

      return reply.send(data);
    }
  );

  /**
   * POST /companies/:companyId/invoices/:id/send-email
   * Sends the invoice PDF to the buyer's email via Resend.
   * Returns 501 if RESEND_API_KEY is not configured.
   */
  fastify.post<{ Params: InvoiceParams }>(
    '/companies/:companyId/invoices/:id/send-email',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: {
        params: invoiceParamsSchema,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            properties: { emailId: { type: 'string' } },
            required: ['emailId']
          }
        }
      }
    },
    async (request): Promise<SendInvoiceEmailResponse> => {
      const { companyId, id } = request.params;
      const environment = requireExplicitKsefEnvironment(request);

      return new InvoiceEmailService(fastify.prisma, fastify.log).sendInvoiceEmail({ companyId, invoiceId: id, environment });
    }
  );
};
