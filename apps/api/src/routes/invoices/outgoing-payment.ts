import type { FastifyPluginAsync } from 'fastify';
import { requireExplicitKsefEnvironment } from '../../lib/ksef-environment.js';
import type { InvoiceDetail, RecordPaymentBody } from '@ksiegowy/types';
import { InvoicePaymentService } from '../../services/invoice-payment.service.js';
import { serializeInvoice } from './outgoing-response.js';
import { invoiceParamsSchema, invoiceResponseSchema, type InvoiceParams } from './outgoing-schemas.js';

const recordPaymentBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['amount'],
  properties: {
    amount: { type: 'string', pattern: '^[0-9]+([.][0-9]+)?$' },
    receivedAt: { type: 'string', format: 'date' }
  }
} as const;

export const outgoingInvoicePaymentRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const paymentService = new InvoicePaymentService(fastify.prisma, fastify.log);

  /**
   * POST /companies/:companyId/invoices/:id/payment
   * Records a payment received for the invoice (updates paymentReceived field).
   */
  fastify.post<{ Params: InvoiceParams; Body: RecordPaymentBody }>(
    '/companies/:companyId/invoices/:id/payment',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: {
        params: invoiceParamsSchema,
        body: recordPaymentBodySchema,
        response: {
          200: invoiceResponseSchema
        }
      }
    },
    async (request): Promise<InvoiceDetail> => {
      const { companyId, id } = request.params;
      const environment = requireExplicitKsefEnvironment(request);

      return serializeInvoice(await paymentService.recordPayment({
        companyId,
        invoiceId: id,
        environment,
        amount: request.body.amount,
      }));
    }
  );
};
