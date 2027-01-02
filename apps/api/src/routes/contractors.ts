import type { FastifyPluginAsync } from 'fastify';
import { isValidNip } from '@ksiegowy/shared-utils';
import type {
  Contractor,
  ContractorSummaryQuery,
  ContractorWithTurnover,
  CreateContractorBody,
  ListContractorsQuery,
  UpdateContractorBody,
} from '@ksiegowy/types';
import {
  KSEF_ENVIRONMENT_HEADER_SCHEMA,
  requireExplicitKsefEnvironment,
} from '../lib/ksef-environment.js';
import { buildContractorSummary, sumTurnoverByContractor } from '../services/contractor-financials.service.js';
import { createContractor, getCompanyContractor, listContractors, updateContractor } from '../services/contractor.service.js';

// ── JSON Schema definitions ─────────────────────────────────────────────────

const contractorSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    companyId: { type: 'string' },
    name: { type: 'string' },
    nip: { type: ['string', 'null'] },
    pesel: { type: ['string', 'null'] },
    addressLine1: { type: ['string', 'null'] },
    addressLine2: { type: ['string', 'null'] },
    countryCode: { type: 'string' },
    email: { type: ['string', 'null'] },
    phone: { type: ['string', 'null'] },
    bankAccount: { type: ['string', 'null'] },
    notes: { type: ['string', 'null'] },
    isActive: { type: 'boolean' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' }
  },
  required: [
    'id', 'companyId', 'name', 'nip', 'pesel',
    'addressLine1', 'addressLine2', 'countryCode',
    'email', 'phone', 'bankAccount', 'notes',
    'isActive', 'createdAt', 'updatedAt'
  ]
} as const;

const contractorWithTurnoverSchema = {
  ...contractorSchema,
  properties: {
    ...contractorSchema.properties,
    turnover: { type: 'string' },
    turnoverYear: { type: 'integer' }
  },
  required: [...contractorSchema.required, 'turnover', 'turnoverYear']
} as const;

export const companyIdParamsSchema = {
  type: 'object',
  properties: {
    companyId: { type: 'string', minLength: 1 }
  },
  required: ['companyId']
} as const;

export const contractorParamsSchema = {
  type: 'object',
  properties: {
    companyId: { type: 'string', minLength: 1 },
    id: { type: 'string', minLength: 1 }
  },
  required: ['companyId', 'id']
} as const;

const listContractorsQuerystringSchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['active', 'inactive', 'all'], default: 'active' },
    year: { type: 'integer' }
  }
} as const;

const contractorSummaryQuerystringSchema = {
  type: 'object',
  properties: {
    year: { type: 'integer' }
  }
} as const;

const contractorSummarySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    contractorId: { type: 'string' },
    year: { type: 'integer' },
    turnover: { type: 'string' },
    paidThisYear: { type: 'string' },
    outstanding: { type: 'string' },
    recentDocuments: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          invoiceNumber: { type: ['string', 'null'] },
          invoiceType: { type: 'string', enum: ['VAT', 'KOR', 'ZAL', 'ROZ', 'UPR'] },
          issueDate: { type: 'string' },
          totalGross: { type: 'string' }
        },
        required: ['id', 'invoiceNumber', 'invoiceType', 'issueDate', 'totalGross']
      }
    }
  },
  required: ['contractorId', 'year', 'turnover', 'paidThisYear', 'outstanding', 'recentDocuments']
} as const;

const createContractorBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: {
    name: { type: 'string', minLength: 1 },
    nip: { type: 'string' },
    pesel: { type: 'string' },
    addressLine1: { type: 'string' },
    addressLine2: { type: 'string' },
    countryCode: { type: 'string', default: 'PL' },
    email: { type: 'string', format: 'email' },
    phone: { type: 'string' },
    bankAccount: { type: 'string' },
    notes: { type: 'string' }
  }
} as const;

const patchContractorBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1 },
    nip: { type: 'string' },
    pesel: { type: 'string' },
    addressLine1: { type: 'string' },
    addressLine2: { type: 'string' },
    countryCode: { type: 'string' },
    email: { type: 'string', format: 'email' },
    phone: { type: 'string' },
    bankAccount: { type: 'string' },
    notes: { type: 'string' },
    isActive: { type: 'boolean' }
  }
} as const;

// ── Types ────────────────────────────────────────────────────────────────────

export interface CompanyIdParams {
  companyId: string;
}

export interface ContractorParams {
  companyId: string;
  id: string;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const serializeContractor = (contractor: {
  id: string;
  companyId: string;
  name: string;
  nip: string | null;
  pesel: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  countryCode: string;
  email: string | null;
  phone: string | null;
  bankAccount: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): Contractor => ({
  id: contractor.id,
  companyId: contractor.companyId,
  name: contractor.name,
  nip: contractor.nip,
  pesel: contractor.pesel,
  addressLine1: contractor.addressLine1,
  addressLine2: contractor.addressLine2,
  countryCode: contractor.countryCode,
  email: contractor.email,
  phone: contractor.phone,
  bankAccount: contractor.bankAccount,
  notes: contractor.notes,
  isActive: contractor.isActive,
  createdAt: contractor.createdAt.toISOString(),
  updatedAt: contractor.updatedAt.toISOString()
});

// ── Plugin ───────────────────────────────────────────────────────────────────

export const contractorsRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  /**
   * GET /companies/:companyId/contractors
   * Lists contractors for the company (active by default), with each
   * contractor's year-to-date gross turnover attached.
   */
  fastify.get<{ Params: CompanyIdParams; Querystring: ListContractorsQuery }>('/companies/:companyId/contractors', {
    onRequest: [fastify.authenticate],
    preHandler: [fastify.requireCompanyRole('VIEWER')],
    schema: {
      params: companyIdParamsSchema,
      headers: KSEF_ENVIRONMENT_HEADER_SCHEMA,
      querystring: listContractorsQuerystringSchema,
      response: {
        200: {
          type: 'array',
          items: contractorWithTurnoverSchema
        }
      }
    }
  }, async (request) => {
    const { companyId } = request.params;
    const { status = 'active', year = new Date().getUTCFullYear() } = request.query;

    const environment = requireExplicitKsefEnvironment(request);
    const [contractors, turnoverByContractor] = await Promise.all([
      listContractors(fastify.prisma, companyId, status),
      sumTurnoverByContractor(fastify.prisma, { companyId, environment, year })
    ]);

    return contractors.map((contractor): ContractorWithTurnover => ({
      ...serializeContractor(contractor),
      turnover: (turnoverByContractor.get(contractor.id)?.toFixed(2)) ?? '0.00',
      turnoverYear: year
    }));
  });

  /**
   * POST /companies/:companyId/contractors
   * Creates a new contractor. Validates NIP if provided.
   */
  fastify.post<{ Params: CompanyIdParams; Body: CreateContractorBody }>('/companies/:companyId/contractors', {
    onRequest: [fastify.authenticate],
    preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
    schema: {
      params: companyIdParamsSchema,
      body: createContractorBodySchema,
      response: {
        201: contractorSchema
      }
    }
  }, async (request, reply) => {
    const { companyId } = request.params;
    const body = request.body;

    if (body.nip !== undefined && body.nip.length > 0 && !isValidNip(body.nip)) {
      throw fastify.httpErrors.badRequest(`Invalid NIP: ${body.nip}`);
    }

    const contractor = await createContractor(fastify.prisma, companyId, body);

    return reply.code(201).send(serializeContractor(contractor));
  });

  /**
   * GET /companies/:companyId/contractors/:id
   * Returns a single contractor (active or inactive).
   */
  fastify.get<{ Params: ContractorParams }>('/companies/:companyId/contractors/:id', {
    onRequest: [fastify.authenticate],
    preHandler: [fastify.requireCompanyRole('VIEWER')],
    schema: {
      params: contractorParamsSchema,
      response: {
        200: contractorSchema
      }
    }
  }, async (request) => {
    const { companyId, id } = request.params;

    return serializeContractor(await getCompanyContractor(fastify.prisma, companyId, id));
  });

  /**
   * PATCH /companies/:companyId/contractors/:id
   * Updates contractor fields. Validates NIP if supplied.
   */
  fastify.patch<{ Params: ContractorParams; Body: UpdateContractorBody }>('/companies/:companyId/contractors/:id', {
    onRequest: [fastify.authenticate],
    preHandler: [fastify.requireCompanyRole('ACCOUNTANT')],
    schema: {
      params: contractorParamsSchema,
      body: patchContractorBodySchema,
      response: {
        200: contractorSchema
      }
    }
  }, async (request) => {
    const { companyId, id } = request.params;
    const body = request.body;

    if (body.nip !== undefined && body.nip.length > 0 && !isValidNip(body.nip)) {
      throw fastify.httpErrors.badRequest(`Invalid NIP: ${body.nip}`);
    }

    const updated = await updateContractor(fastify.prisma, companyId, id, body);

    return serializeContractor(updated);
  });

  /**
   * GET /companies/:companyId/contractors/:id/summary
   * Returns year-scoped turnover/paid, all-time outstanding balance, and the
   * most recent documents for a single contractor.
   */
  fastify.get<{ Params: ContractorParams; Querystring: ContractorSummaryQuery }>(
    '/companies/:companyId/contractors/:id/summary',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: {
        params: contractorParamsSchema,
        headers: KSEF_ENVIRONMENT_HEADER_SCHEMA,
        querystring: contractorSummaryQuerystringSchema,
        response: { 200: contractorSummarySchema }
      }
    },
    async (request) => {
      const { companyId, id } = request.params;
      const { year = new Date().getUTCFullYear() } = request.query;

      await getCompanyContractor(fastify.prisma, companyId, id);

      const environment = requireExplicitKsefEnvironment(request);

      return buildContractorSummary(fastify.prisma, { companyId, contractorId: id, environment, year });
    }
  );
};
