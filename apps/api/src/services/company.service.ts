import type { PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import type { CreateCompanyBody, UpdateCompanyBody } from '@ksiegowy/types';
import { CompanyDomainError } from '../lib/company-domain-error.js';

export class CompanyService {
  public constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: FastifyBaseLogger,
  ) {}

  /** Companies the user is a member of, by name. */
  public async listCompanies(userId: string) {
    return this.prisma.company.findMany({
      where: { memberships: { some: { userId } } },
      orderBy: { name: 'asc' }
    });
  }

  public async getCompany(companyId: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId }
    });

    if (!company) {
      throw new CompanyDomainError(404, 'Company not found');
    }

    return company;
  }

  /** Creates the company and adds the user as ADMIN. */
  public async createCompany(userId: string, body: CreateCompanyBody) {
    const existing = await this.prisma.company.findUnique({ where: { nip: body.nip } });
    if (existing) {
      throw new CompanyDomainError(409, `Company with NIP ${body.nip} already exists`);
    }

    const company = await this.prisma.company.create({
      data: {
        name: body.name,
        nip: body.nip,
        addressLine1: body.addressLine1,
        addressLine2: body.addressLine2 ?? null,
        email: body.email ?? null,
        phone: body.phone ?? null,
        bankName: body.bankName ?? null,
        bankAccount: body.bankAccount ?? null,
        vatStatus: body.vatStatus ?? 'ACTIVE',
        ksefEnv: body.ksefEnv ?? 'TEST',
        memberships: {
          create: { userId, role: 'ADMIN' }
        }
      }
    });

    this.logger.info({ companyId: company.id, userId }, 'Company created');

    return company;
  }

  /** NIP and vatStatus are not patchable; those require manual database changes. */
  public async updateCompany(companyId: string, body: UpdateCompanyBody) {
    // Build only-defined update payload — undefined fields must not overwrite DB values
    const data: Record<string, string | null | undefined> = {};

    if (body.name !== undefined) data.name = body.name;
    if (body.addressLine1 !== undefined) data.addressLine1 = body.addressLine1;
    if ('addressLine2' in body) data.addressLine2 = body.addressLine2 ?? null;
    if ('email' in body) data.email = body.email ?? null;
    if ('phone' in body) data.phone = body.phone ?? null;
    if ('bankName' in body) data.bankName = body.bankName ?? null;
    if ('bankAccount' in body) data.bankAccount = body.bankAccount ?? null;
    if ('invoiceNumberPattern' in body) {
      if (body.invoiceNumberPattern !== null && !body.invoiceNumberPattern!.includes('{SEQ}')) {
        throw new CompanyDomainError(400, 'Invoice number pattern must include the {SEQ} token');
      }
      data.invoiceNumberPattern = body.invoiceNumberPattern ?? null;
    }

    if (Object.keys(data).length === 0) {
      throw new CompanyDomainError(400, 'No updatable fields provided');
    }

    return this.prisma.company.update({
      where: { id: companyId },
      data
    });
  }
}
