import type { FastifyPluginAsync } from 'fastify';
import { resolveEffectiveKsefEnvironment } from '../../lib/ksef-environment.js';
import type { InvoiceDetail, InvoiceListResponse, ListInvoicesQuery } from '@ksiegowy/types';
import { InvoiceQueryService } from '../../services/invoice-query.service.js';
import { serializeInvoice, serializeInvoiceListItem } from './outgoing-response.js';
import {
  companyIdParamsSchema,
  invoiceListItemSchema,
  invoiceParamsSchema,
  invoiceResponseSchema,
  type CompanyIdParams,
  type InvoiceParams,
} from './outgoing-schemas.js';

const listQuerySchema = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['DRAFT', 'ISSUED', 'CANCELLED']
    },
    ksefStatus: {
      type: 'string',
      enum: ['not_submitted', 'pending', 'accepted', 'rejected']
    },
    search: { type: 'string', minLength: 1, maxLength: 100 },
    issueMonth: { type: 'string', pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$' },
    page: { type: 'integer', minimum: 1, default: 1 },
    limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 }
  }
} as const;

export const outgoingInvoiceCatalogRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const queryService = new InvoiceQueryService(fastify.prisma);

  /**
   * GET /companies/:companyId/invoices
   * Lists invoices with optional status filter and pagination.
   */
  fastify.get<{ Params: CompanyIdParams; Querystring: ListInvoicesQuery }>(
    '/companies/:companyId/invoices',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: {
        params: companyIdParamsSchema,
        querystring: listQuerySchema,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            properties: {
              data: { type: 'array', items: invoiceListItemSchema },
              total: { type: 'integer' },
              page: { type: 'integer' },
              limit: { type: 'integer' },
              totalGross: { type: 'string' }
            },
            required: ['data', 'total', 'page', 'limit', 'totalGross']
          }
        }
      }
    },
    async (request): Promise<InvoiceListResponse> => {
      const { companyId } = request.params;
      const environment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);

      const { invoices, total, page, limit, totalGross } = await queryService.listInvoices({
        companyId,
        environment,
        filters: request.query,
      });

      return { data: invoices.map(serializeInvoiceListItem), total, page, limit, totalGross };
    }
  );

  /**
   * GET /companies/:companyId/invoices/:id
   * Returns a single invoice with lines and vatBreakdown.
   */
  fastify.get<{ Params: InvoiceParams }>(
    '/companies/:companyId/invoices/:id',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: {
        params: invoiceParamsSchema,
        response: {
          200: invoiceResponseSchema
        }
      }
    },
    async (request): Promise<InvoiceDetail> => {
      const { companyId, id } = request.params;
      const environment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);

      return serializeInvoice(await queryService.getInvoice({ companyId, invoiceId: id, environment }));
    }
  );
};
