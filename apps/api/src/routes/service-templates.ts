import type { FastifyPluginAsync } from 'fastify';
import type {
  CreateServiceTemplateBody,
  ListServiceTemplatesQuery,
  ServiceTemplate,
  UpdateServiceTemplateBody,
} from '@ksiegowy/types';
import {
  createServiceTemplate,
  deactivateServiceTemplate,
  listServiceTemplates,
  updateServiceTemplate,
} from '../services/service-template.service.js';

// ── JSON Schema definitions ─────────────────────────────────────────────────

const serviceTemplateSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    companyId: { type: 'string' },
    name: { type: 'string' },
    unit: { type: 'string' },
    vatRate: { type: 'string' },
    description: { type: ['string', 'null'] },
    isActive: { type: 'boolean' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  required: ['id', 'companyId', 'name', 'unit', 'vatRate', 'description', 'isActive', 'createdAt', 'updatedAt'],
} as const;

const companyIdParamsSchema = {
  type: 'object',
  properties: { companyId: { type: 'string', minLength: 1 } },
  required: ['companyId'],
} as const;

const templateParamsSchema = {
  type: 'object',
  properties: {
    companyId: { type: 'string', minLength: 1 },
    tid: { type: 'string', minLength: 1 },
  },
  required: ['companyId', 'tid'],
} as const;

const createBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: {
    name: { type: 'string', minLength: 1 },
    unit: { type: 'string', minLength: 1 },
    vatRate: { type: 'string', enum: ['23', '8', '5', '0', 'zw', 'np', 'oo'] },
    description: { type: 'string' },
  },
} as const;

const patchBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1 },
    unit: { type: 'string', minLength: 1 },
    vatRate: { type: 'string', enum: ['23', '8', '5', '0', 'zw', 'np', 'oo'] },
    description: { type: 'string' },
    isActive: { type: 'boolean' },
  },
} as const;

const listQuerySchema = {
  type: 'object',
  properties: { includeInactive: { type: 'string', enum: ['true', 'false'] } },
} as const;

// ── Types ────────────────────────────────────────────────────────────────────

interface CompanyIdParams { companyId: string }
interface TemplateParams { companyId: string; tid: string }

// ── Helpers ──────────────────────────────────────────────────────────────────

const serializeTemplate = (t: {
  id: string; companyId: string; name: string; unit: string; vatRate: string;
  description: string | null; isActive: boolean; createdAt: Date; updatedAt: Date;
}): ServiceTemplate => ({
  id: t.id,
  companyId: t.companyId,
  name: t.name,
  unit: t.unit,
  vatRate: t.vatRate,
  description: t.description,
  isActive: t.isActive,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});

// ── Plugin ───────────────────────────────────────────────────────────────────

export const serviceTemplatesRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  /**
   * GET /companies/:companyId/service-templates
   * Lists service templates. By default only active ones.
   */
  fastify.get<{ Params: CompanyIdParams; Querystring: ListServiceTemplatesQuery }>(
    '/companies/:companyId/service-templates',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: { params: companyIdParamsSchema, querystring: listQuerySchema, response: { 200: { type: 'array', items: serviceTemplateSchema } } },
    },
    async (request) => {
      const { companyId } = request.params;
      const includeInactive = request.query.includeInactive === 'true';

      const templates = await listServiceTemplates(fastify.prisma, companyId, { includeInactive });

      return templates.map(serializeTemplate);
    },
  );

  /**
   * POST /companies/:companyId/service-templates
   * Creates a new service template.
   */
  fastify.post<{ Params: CompanyIdParams; Body: CreateServiceTemplateBody }>(
    '/companies/:companyId/service-templates',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: { params: companyIdParamsSchema, body: createBodySchema, response: { 201: serviceTemplateSchema } },
    },
    async (request, reply) => {
      const { companyId } = request.params;
      const body = request.body;

      const template = await createServiceTemplate(fastify.prisma, companyId, body);

      return reply.code(201).send(serializeTemplate(template));
    },
  );

  /**
   * PATCH /companies/:companyId/service-templates/:tid
   * Updates a service template. Soft-delete by setting isActive: false.
   */
  fastify.patch<{ Params: TemplateParams; Body: UpdateServiceTemplateBody }>(
    '/companies/:companyId/service-templates/:tid',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: { params: templateParamsSchema, body: patchBodySchema, response: { 200: serviceTemplateSchema } },
    },
    async (request) => {
      const { companyId, tid } = request.params;
      const body = request.body;

      const updated = await updateServiceTemplate(fastify.prisma, companyId, tid, body);
      return serializeTemplate(updated);
    },
  );

  /**
   * DELETE /companies/:companyId/service-templates/:tid
   * Soft-deletes a service template (sets isActive: false).
   */
  fastify.delete<{ Params: TemplateParams }>(
    '/companies/:companyId/service-templates/:tid',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
      schema: { params: templateParamsSchema, response: { 204: { type: 'null' } } },
    },
    async (request, reply) => {
      const { companyId, tid } = request.params;

      await deactivateServiceTemplate(fastify.prisma, companyId, tid);
      return reply.code(204).send();
    },
  );
};
