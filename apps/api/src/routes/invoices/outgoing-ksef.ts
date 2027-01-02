import type { FastifyPluginAsync } from 'fastify';
import { requireExplicitKsefEnvironment, resolveEffectiveKsefEnvironment } from '../../lib/ksef-environment.js';
import type { KsefReconciliationBody, KsefStatusResponse, KsefSubmitResponse } from '@ksiegowy/types';
import { InvoiceKsefLifecycleService } from '../../services/invoice-ksef-lifecycle.service.js';
import { invoiceParamsSchema, type InvoiceParams } from './outgoing-schemas.js';

const ksefStatusResponseSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: ['accepted', 'rejected', 'pending'] },
    ksefReferenceNumber: { type: 'string' }
  },
  required: ['status']
} as const;

const submitKsefResponseSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    referenceNumber: { type: 'string' },
    submissionId: { type: 'string' },
    ksefReference: { type: 'string' }
  },
  required: ['referenceNumber', 'submissionId']
} as const;

const ksefReconciliationBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['sessionReferenceNumber', 'referenceNumber'],
  properties: {
    sessionReferenceNumber: { type: 'string', minLength: 1 },
    referenceNumber: { type: 'string', minLength: 1 },
  },
} as const;

export const outgoingInvoiceKsefRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const ksefService = new InvoiceKsefLifecycleService(fastify.prisma, fastify.log);

  const requireEncryptionKey = (): string => {
    const encryptionKey = process.env['ENCRYPTION_KEY'];
    if (!encryptionKey) throw fastify.httpErrors.internalServerError('ENCRYPTION_KEY is not configured');
    return encryptionKey;
  };

  /**
   * POST /companies/:companyId/invoices/:id/submit-ksef
   * Submits the stored, checksum-verified XML archived at issuance; it never rebuilds the document.
   */
  fastify.post<{ Params: InvoiceParams }>(
    '/companies/:companyId/invoices/:id/submit-ksef',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: {
        params: invoiceParamsSchema,
        response: {
          200: submitKsefResponseSchema
        }
      }
    },
    async (request): Promise<KsefSubmitResponse> => {
      const { companyId, id } = request.params;
      const environment = requireExplicitKsefEnvironment(request);
      const encryptionKey = requireEncryptionKey();

      return ksefService.submitInvoice({ companyId, invoiceId: id, environment, encryptionKey });
    }
  );

  /**
   * POST /companies/:companyId/invoices/:id/ksef-reconcile
   * Stores KSeF references found by an operator after an interrupted submit,
   * then uses the normal status endpoint. It never sends the invoice again.
   */
  fastify.post<{ Params: InvoiceParams; Body: KsefReconciliationBody }>(
    '/companies/:companyId/invoices/:id/ksef-reconcile',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: {
        params: invoiceParamsSchema,
        body: ksefReconciliationBodySchema,
        response: { 200: ksefStatusResponseSchema },
      }
    },
    async (request): Promise<KsefStatusResponse> => {
      const { companyId, id } = request.params;
      const environment = requireExplicitKsefEnvironment(request);
      const encryptionKey = requireEncryptionKey();
      const { sessionReferenceNumber, referenceNumber } = request.body;
      if (!sessionReferenceNumber.trim() || !referenceNumber.trim()) {
        throw fastify.httpErrors.badRequest('Both KSeF sessionReferenceNumber and referenceNumber are required');
      }

      return ksefService.reconcileSubmission({ companyId, invoiceId: id, environment, encryptionKey, sessionReferenceNumber, referenceNumber });
    }
  );

  /**
   * GET /companies/:companyId/invoices/:id/ksef-status
   * Polls KSeF for the status of the latest submission for this invoice.
   */
  fastify.get<{ Params: InvoiceParams }>(
    '/companies/:companyId/invoices/:id/ksef-status',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: {
        params: invoiceParamsSchema,
        response: {
          200: ksefStatusResponseSchema
        }
      }
    },
    async (request): Promise<KsefStatusResponse> => {
      const { companyId, id } = request.params;
      const environment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);
      const encryptionKey = requireEncryptionKey();

      return ksefService.pollLatestSubmission({ companyId, invoiceId: id, environment, encryptionKey });
    }
  );
};
