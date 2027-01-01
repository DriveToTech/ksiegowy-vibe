import type { FastifyPluginAsync } from 'fastify';
import type { Company, CreateCompanyBody, UpdateCompanyBody } from '@ksiegowy/types';
import type { AccessTokenPayload } from '../../lib/auth-config.js';
import { CompanyService } from '../../services/company.service.js';
import { companyParamsSchema, type CompanyParams } from './company-params.js';

const companySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    nip: { type: 'string' },
    addressLine1: { type: 'string' },
    addressLine2: { type: ['string', 'null'] },
    email: { type: ['string', 'null'] },
    phone: { type: ['string', 'null'] },
    bankName: { type: ['string', 'null'] },
    bankAccount: { type: ['string', 'null'] },
    vatStatus: { type: 'string', enum: ['ACTIVE', 'EXEMPT', 'NO_VAT'] },
    ksefEnv: { type: 'string', enum: ['TEST', 'PRODUCTION'] },
    invoiceNumberPattern: { type: ['string', 'null'] },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' }
  },
  required: [
    'id', 'name', 'nip', 'addressLine1', 'addressLine2',
    'email', 'phone', 'bankName', 'bankAccount',
    'vatStatus', 'ksefEnv', 'invoiceNumberPattern', 'createdAt', 'updatedAt'
  ]
} as const;

const patchCompanyBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1 },
    addressLine1: { type: 'string', minLength: 1 },
    addressLine2: { type: 'string' },
    email: { type: 'string', format: 'email' },
    phone: { type: 'string' },
    bankName: { type: 'string' },
    bankAccount: { type: 'string' },
    invoiceNumberPattern: { type: ['string', 'null'], minLength: 1, maxLength: 100 }
  }
} as const;

const createCompanyBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'nip', 'addressLine1'],
  properties: {
    name: { type: 'string', minLength: 1 },
    nip: { type: 'string', minLength: 10, maxLength: 10, pattern: '^[0-9]{10}$' },
    addressLine1: { type: 'string', minLength: 1 },
    addressLine2: { type: 'string' },
    email: { type: 'string', format: 'email' },
    phone: { type: 'string' },
    bankName: { type: 'string' },
    bankAccount: { type: 'string' },
    vatStatus: { type: 'string', enum: ['ACTIVE', 'EXEMPT', 'NO_VAT'] },
    ksefEnv: { type: 'string', enum: ['TEST', 'PRODUCTION'] }
  }
} as const;

const serializeCompany = (company: {
  id: string;
  name: string;
  nip: string;
  addressLine1: string;
  addressLine2: string | null;
  email: string | null;
  phone: string | null;
  bankName: string | null;
  bankAccount: string | null;
  vatStatus: Company['vatStatus'];
  ksefEnv: Company['ksefEnv'];
  invoiceNumberPattern: string | null;
  createdAt: Date;
  updatedAt: Date;
}): Company => ({
  id: company.id,
  name: company.name,
  nip: company.nip,
  addressLine1: company.addressLine1,
  addressLine2: company.addressLine2,
  email: company.email,
  phone: company.phone,
  bankName: company.bankName,
  bankAccount: company.bankAccount,
  vatStatus: company.vatStatus,
  ksefEnv: company.ksefEnv,
  invoiceNumberPattern: company.invoiceNumberPattern,
  createdAt: company.createdAt.toISOString(),
  updatedAt: company.updatedAt.toISOString()
});

export const companyProfileRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const companyService = new CompanyService(fastify.prisma, fastify.log);

  /**
   * GET /companies
   * Lists all companies the authenticated user is a member of.
   */
  fastify.get('/companies', {
    onRequest: [fastify.authenticate],
    schema: {
      response: {
        200: {
          type: 'array',
          items: companySchema
        }
      }
    }
  }, async (request) => {
    const user = request.user as AccessTokenPayload;

    const companies = await companyService.listCompanies(user.sub);

    return companies.map(serializeCompany);
  });

  /**
   * GET /companies/:id
   * Returns a single company the user is a member of.
   */
  fastify.get<{ Params: CompanyParams }>('/companies/:id', {
    onRequest: [fastify.authenticate],
    preHandler: [fastify.requireCompanyRole('VIEWER', 'id')],
    schema: {
      params: companyParamsSchema,
      response: {
        200: companySchema
      }
    }
  }, async (request) => {
    const { id } = request.params;

    return serializeCompany(await companyService.getCompany(id));
  });

  /**
   * PATCH /companies/:id
   * Updates mutable company fields. Requires ADMIN or ACCOUNTANT role.
   * NIP and vatStatus are not patchable — those require manual DB changes.
   */
  fastify.patch<{ Params: CompanyParams; Body: UpdateCompanyBody }>('/companies/:id', {
    onRequest: [fastify.authenticate],
    preHandler: [fastify.requireCompanyRole('ACCOUNTANT', 'id')],
    schema: {
      params: companyParamsSchema,
      body: patchCompanyBodySchema,
      response: {
        200: companySchema
      }
    }
  }, async (request) => {
    const { id } = request.params;

    return serializeCompany(await companyService.updateCompany(id, request.body));
  });

  /**
   * POST /companies
   * Creates a new company and adds the authenticated user as ADMIN.
   */
  fastify.post<{ Body: CreateCompanyBody }>('/companies', {
    onRequest: [fastify.authenticate],
    schema: {
      body: createCompanyBodySchema,
      response: {
        201: companySchema
      }
    }
  }, async (request, reply) => {
    const user = request.user as AccessTokenPayload;

    const company = await companyService.createCompany(user.sub, request.body);

    return reply.code(201).send(serializeCompany(company));
  });
};
