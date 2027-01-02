import type { FastifyPluginAsync } from 'fastify';
import { resolveEffectiveKsefEnvironment } from '../../lib/ksef-environment.js';
import type { IncomingInvoiceDetail, IncomingInvoiceListResponse, ListIncomingInvoicesQuery } from '@ksiegowy/types';
import { IncomingInvoiceQueryService } from '../../services/incoming-invoice-query.service.js';
import { serializeDetail, serializeListItem } from './incoming-response.js';
import { incomingDetailSchema, incomingListItemSchema, type CompanyIdParams, type InvoiceParams } from './incoming-schemas.js';

export const incomingInvoiceCatalogRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const queryService = new IncomingInvoiceQueryService(fastify.prisma);

  /**
   * GET /companies/:companyId/incoming
   * Lists incoming invoices with optional status filter and pagination.
   */
  fastify.get<{ Params: CompanyIdParams; Querystring: ListIncomingInvoicesQuery }>(
    '/companies/:companyId/incoming',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: {
        params: { type: 'object', properties: { companyId: { type: 'string' } }, required: ['companyId'] },
        querystring: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            page: { type: 'integer', minimum: 1, default: 1 },
            limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            properties: {
              data: { type: 'array', items: incomingListItemSchema },
              total: { type: 'integer' },
              page: { type: 'integer' },
              limit: { type: 'integer' },
            },
            required: ['data', 'total', 'page', 'limit'],
          },
        },
      },
    },
    async (request): Promise<IncomingInvoiceListResponse> => {
      const { companyId } = request.params;
      const { status, page = 1, limit = 20 } = request.query;
      const selectedEnvironment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);

      const { invoices, total } = await queryService.listInvoices({ companyId, environment: selectedEnvironment, status, page, limit });

      return { data: invoices.map((invoice) => serializeListItem(invoice)), total, page, limit };
    }
  );

  /**
   * GET /companies/:companyId/incoming/:id
   * Returns full detail of a single incoming invoice.
   */
  fastify.get<{ Params: InvoiceParams }>(
    '/companies/:companyId/incoming/:id',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: { response: { 200: incomingDetailSchema } },
    },
    async (request): Promise<IncomingInvoiceDetail> => {
      const { companyId, id } = request.params;
      const selectedEnvironment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);

      return serializeDetail(await queryService.getInvoice({ companyId, invoiceId: id, environment: selectedEnvironment }));
    }
  );
};
