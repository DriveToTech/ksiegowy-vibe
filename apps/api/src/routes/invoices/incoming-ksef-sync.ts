import type { FastifyPluginAsync } from 'fastify';
import { requireExplicitKsefEnvironment } from '../../lib/ksef-environment.js';
import type { KsefIncomingSyncBody, KsefIncomingSyncResult } from '@ksiegowy/types';
import { syncIncomingInvoicesFromKsef } from '../../services/ksef-incoming.service.js';
import type { CompanyIdParams } from './incoming-schemas.js';

const ksefSyncBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['dateFrom', 'dateTo'],
  properties: {
    dateFrom: { type: 'string', format: 'date' },
    dateTo: { type: 'string', format: 'date' }
  }
} as const;

export const incomingInvoiceKsefSyncRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  /**
   * POST /companies/:companyId/incoming/ksef-sync
   * Fetches incoming invoices from KSeF (company as buyer) and upserts into IncomingInvoice.
   * Returns counts of created, linked, and skipped records.
   */
  fastify.post<{ Params: CompanyIdParams; Body: KsefIncomingSyncBody }>(
    '/companies/:companyId/incoming/ksef-sync',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: {
        body: ksefSyncBodySchema,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            properties: {
              syncId: { type: 'string' },
              created: { type: 'integer' },
              linked: { type: 'integer' },
              skipped: { type: 'integer' }
            },
            required: ['syncId', 'created', 'linked', 'skipped']
          }
        }
      }
    },
    async (request): Promise<KsefIncomingSyncResult> => {
      const { companyId } = request.params;
      const { dateFrom, dateTo } = request.body;

      const selectedEnvironment = requireExplicitKsefEnvironment(request);

      const from = new Date(dateFrom);
      const to = new Date(dateTo);

      if (from > to) throw fastify.httpErrors.badRequest('dateFrom must be before or equal to dateTo');

      const MAX_RANGE_DAYS = 366;
      const diffDays = (to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24);
      if (diffDays > MAX_RANGE_DAYS) {
        throw fastify.httpErrors.badRequest(`Date range must not exceed ${MAX_RANGE_DAYS} days`);
      }

      const encryptionKey = process.env['ENCRYPTION_KEY']!;

      return syncIncomingInvoicesFromKsef(
        fastify.prisma, companyId, encryptionKey, selectedEnvironment, dateFrom, dateTo, request.log
      );
    }
  );
};
