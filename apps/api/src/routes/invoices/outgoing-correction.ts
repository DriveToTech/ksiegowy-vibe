import type { FastifyPluginAsync } from 'fastify';
import { requireExplicitKsefEnvironment } from '../../lib/ksef-environment.js';
import type { CreateCorrectionBody } from '@ksiegowy/types';
import { InvoiceCorrectionService } from '../../services/invoice-correction.service.js';
import { serializeInvoice } from './outgoing-response.js';
import { invoiceParamsSchema, invoiceResponseSchema, type InvoiceParams } from './outgoing-schemas.js';

const createCorrectionBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    reason: { type: 'string', minLength: 1 },
    impactType: { type: 'string', enum: ['1', '2', '3'] },
    correctionMode: { type: 'string', enum: ['cancellation', 'formal'] },
    correctedInvoiceNumber: { type: 'string', minLength: 1 },
  }
} as const;

export const outgoingInvoiceCorrectionRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const correctionService = new InvoiceCorrectionService(fastify.prisma, fastify.log);

  /**
   * POST /companies/:companyId/invoices/:id/correct
   * Creates a KOR (correction) invoice draft that negates the original invoice.
   * Only allowed for invoices accepted by KSeF.
   */
  fastify.post<{ Params: InvoiceParams; Body: CreateCorrectionBody }>(
    '/companies/:companyId/invoices/:id/correct',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: {
        params: invoiceParamsSchema,
        body: createCorrectionBodySchema,
        response: {
          200: invoiceResponseSchema,
          201: invoiceResponseSchema
        }
      }
    },
    async (request, reply) => {
      const { companyId, id } = request.params;

      const { correction, wasAlreadyCreated } = await correctionService.createCorrection({
        companyId,
        invoiceId: id,
        environment: requireExplicitKsefEnvironment(request),
        request: request.body,
      });

      return reply.code(wasAlreadyCreated ? 200 : 201).send(serializeInvoice(correction));
    }
  );
};
