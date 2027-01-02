import type { FastifyPluginAsync } from 'fastify';
import type { KsefQueueEntry } from '@ksiegowy/types';
import { blockedStoredXmlErrorPrefix } from '../services/ksef-offline-queue.service.js';
import { resolveEffectiveKsefEnvironment } from '../lib/ksef-environment.js';

const companyParamsSchema = {
  type: 'object',
  properties: { companyId: { type: 'string', minLength: 1 } },
  required: ['companyId']
} as const;

interface CompanyParams { companyId: string }

export const ksefRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  /**
   * GET /companies/:companyId/ksef/queue
   * Lists invoices with ksefStatus=OFFLINE_QUEUED for the company.
   */
  fastify.get<{ Params: CompanyParams }>(
    '/companies/:companyId/ksef/queue',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: {
        params: companyParamsSchema,
        response: {
          200: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string' },
                invoiceNumber: { type: ['string', 'null'] },
                issueDate: { type: 'string' },
                totalGross: { type: 'string' },
                currency: { type: 'string' },
                ksefStatus: { type: 'string' },
                blockedReason: { type: ['string', 'null'] },
                updatedAt: { type: 'string' }
              },
              required: ['id', 'invoiceNumber', 'issueDate', 'totalGross', 'currency', 'ksefStatus', 'blockedReason', 'updatedAt']
            }
          }
        }
      }
    },
    async (request): Promise<KsefQueueEntry[]> => {
      const { companyId } = request.params;
    const selectedEnvironment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);

    const queuedStates = await fastify.prisma.invoiceKsefState.findMany({
      where: {
        environment: selectedEnvironment,
        status: 'OFFLINE_QUEUED',
        invoice: { companyId, environment: selectedEnvironment }
      },
      orderBy: { updatedAt: 'asc' },
      select: {
        status: true,
        lastSubmission: { select: { errorMessage: true } },
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            issueDate: true,
            totalGross: true,
            currency: true,
            updatedAt: true,
          }
        }
      }
    });

    return queuedStates.map((state) => ({
      id: state.invoice.id,
      invoiceNumber: state.invoice.invoiceNumber,
      issueDate: state.invoice.issueDate.toISOString().slice(0, 10),
      totalGross: state.invoice.totalGross.toString(),
      currency: state.invoice.currency,
      ksefStatus: 'OFFLINE_QUEUED',
      blockedReason: state.lastSubmission?.errorMessage?.startsWith(blockedStoredXmlErrorPrefix)
        ? state.lastSubmission.errorMessage.slice(blockedStoredXmlErrorPrefix.length)
        : null,
      updatedAt: state.invoice.updatedAt.toISOString()
    }));
    }
  );
};
