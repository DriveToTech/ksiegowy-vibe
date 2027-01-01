import type { FastifyPluginAsync } from 'fastify';
import { requireExplicitKsefEnvironment } from '../../lib/ksef-environment.js';
import type { CreateDraftBody, InvoiceDetail } from '@ksiegowy/types';
import { InvoiceDraftService } from '../../services/invoice-draft.service.js';
import { serializeInvoice } from './outgoing-response.js';
import {
  companyIdParamsSchema,
  invoiceParamsSchema,
  invoiceResponseSchema,
  type CompanyIdParams,
  type InvoiceParams,
} from './outgoing-schemas.js';

const invoiceLineSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'name', 'quantity', 'unitNetPrice', 'vatRate'],
  properties: {
    position: { type: 'integer', minimum: 1 },
    name: { type: 'string', minLength: 1 },
    unit: { type: 'string' },
    quantity: { type: 'string', pattern: '^[0-9]+([.][0-9]+)?$' },
    unitNetPrice: { type: 'string', pattern: '^[0-9]+([.][0-9]+)?$' },
    vatRate: { type: 'string', enum: ['23', '8', '5', '0', 'zw', 'np', 'oo'] }
  }
} as const;

const draftUpdateInvoiceLineSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'name', 'quantity', 'unitNetPrice', 'vatRate'],
  properties: {
    position: { type: 'integer', minimum: 1 },
    name: { type: 'string', minLength: 1 },
    unit: { type: 'string' },
    quantity: { type: 'string', pattern: '^[0-9]+([.][0-9]+)?$' },
    unitNetPrice: { type: 'string', pattern: '^-?[0-9]+([.][0-9]+)?$' },
    vatRate: { type: 'string', enum: ['23', '8', '5', '0', 'zw', 'np', 'oo'] }
  }
} as const;

const createDraftBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['issueDate', 'lines'],
  properties: {
    contractorId: { type: 'string', minLength: 1 },
    issueDate: { type: 'string', format: 'date' },
    saleDate: { type: 'string', format: 'date' },
    paymentDueDate: { type: 'string', format: 'date' },
    paymentMethod: { type: 'string', enum: ['BANK_TRANSFER', 'CASH', 'CARD', 'OTHER'] },
    currency: { type: 'string', default: 'PLN' },
    notes: { type: 'string' },
    lines: {
      type: 'array',
      minItems: 1,
      items: invoiceLineSchema
    }
  }
} as const;

const updateDraftBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['issueDate', 'lines'],
  properties: {
    contractorId: { type: 'string', minLength: 1 },
    issueDate: { type: 'string', format: 'date' },
    saleDate: { type: 'string', format: 'date' },
    paymentDueDate: { type: 'string', format: 'date' },
    paymentMethod: { type: 'string', enum: ['BANK_TRANSFER', 'CASH', 'CARD', 'OTHER'] },
    currency: { type: 'string', default: 'PLN' },
    notes: { type: 'string' },
    lines: {
      type: 'array',
      minItems: 1,
      items: draftUpdateInvoiceLineSchema
    }
  }
} as const;

export const outgoingInvoiceDraftRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const draftService = new InvoiceDraftService(fastify.prisma, fastify.log);

  /**
   * POST /companies/:companyId/invoices
   * Creates a draft invoice.
   */
  fastify.post<{ Params: CompanyIdParams; Body: CreateDraftBody }>(
    '/companies/:companyId/invoices',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: {
        params: companyIdParamsSchema,
        body: createDraftBodySchema,
        response: {
          201: invoiceResponseSchema,
        }
      }
    },
    async (request, reply) => {
      const invoice = await draftService.createDraft({
        companyId: request.params.companyId,
        environment: requireExplicitKsefEnvironment(request),
        content: request.body,
      });

      return reply.code(201).send(serializeInvoice(invoice));
    }
  );

  /**
   * PUT /companies/:companyId/invoices/:id
   * Updates a DRAFT invoice (lines, dates, contractor, payment info, notes).
   * Recalculates totals and replaces all lines and VAT breakdown.
   */
  fastify.put<{ Params: InvoiceParams; Body: CreateDraftBody }>(
    '/companies/:companyId/invoices/:id',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: {
        params: invoiceParamsSchema,
        body: updateDraftBodySchema,
        response: {
          200: invoiceResponseSchema
        }
      }
    },
    async (request): Promise<InvoiceDetail> => {
      const { companyId, id } = request.params;

      return serializeInvoice(await draftService.updateDraft({
        companyId,
        invoiceId: id,
        environment: requireExplicitKsefEnvironment(request),
        content: request.body,
      }));
    }
  );

  /**
   * POST /companies/:companyId/invoices/:id/revert-to-draft
   * Reverts an ISSUED (not yet sent to KSeF) invoice back to DRAFT for editing.
   * Only allowed when status=ISSUED and ksefStatus=NOT_SENT.
   */
  fastify.post<{ Params: InvoiceParams }>(
    '/companies/:companyId/invoices/:id/revert-to-draft',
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

      return serializeInvoice(await draftService.revertToDraft({ companyId, invoiceId: id, environment }));
    }
  );
};
