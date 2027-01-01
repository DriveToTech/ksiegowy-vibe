import type { InvoiceKsefStatus, KsefEnvironment, Prisma, PrismaClient } from '@prisma/client';
import { buildInvoiceDetailInclude, buildInvoiceKsefStateInclude } from './invoice-detail-query.js';
import { assertInvoiceEnvironmentAccess } from './invoice-environment-access.js';

export interface InvoiceListFilters {
  status?: 'DRAFT' | 'ISSUED' | 'CANCELLED';
  ksefStatus?: 'not_submitted' | 'pending' | 'accepted' | 'rejected';
  search?: string;
  issueMonth?: string;
  page?: number;
  limit?: number;
}

const buildKsefStatusWhere = (
  environment: KsefEnvironment,
  status: InvoiceListFilters['ksefStatus'],
): Prisma.InvoiceWhereInput => {
  if (!status) return {};
  if (status === 'not_submitted') {
    return {
      OR: [
        { ksefStates: { none: { environment } } },
        { ksefStates: { some: { environment, status: 'NOT_SENT' as const } } },
      ],
    };
  }

  const databaseStatuses: Record<Exclude<NonNullable<InvoiceListFilters['ksefStatus']>, 'not_submitted'>, InvoiceKsefStatus[]> = {
    pending: ['SUBMITTED', 'QUEUED', 'OFFLINE_QUEUED'],
    accepted: ['ACCEPTED'],
    rejected: ['REJECTED'],
  } as const;

  return {
    ksefStates: {
      some: {
        environment,
        status: { in: databaseStatuses[status] },
      },
    },
  };
};

export class InvoiceQueryService {
  public constructor(private readonly prisma: PrismaClient) {}

  /** One page of invoices, newest first, with the count and gross sum of the whole filtered set. */
  public async listInvoices({ companyId, environment, filters }: {
    companyId: string;
    environment: KsefEnvironment;
    filters: InvoiceListFilters;
  }) {
    const { status, ksefStatus, issueMonth, page = 1, limit = 20 } = filters;
    const search = filters.search?.trim();

    // AND-composed: buildKsefStatusWhere may return a top-level OR that a spread search OR would overwrite.
    const conditions: Prisma.InvoiceWhereInput[] = [buildKsefStatusWhere(environment, ksefStatus)];

    if (search) {
      const searchDigits = search.replace(/\D/g, '');
      // Prisma does not escape LIKE wildcards in contains (verified: '%_' is sent as '%%_%'), so '%' would match every row.
      const searchPattern = search.replace(/[\\%_]/g, '\\$&');
      conditions.push({
        OR: [
          { invoiceNumber: { contains: searchPattern, mode: 'insensitive' } },
          { contractor: { name: { contains: searchPattern, mode: 'insensitive' } } },
          ...(searchDigits ? [{ contractor: { nip: { startsWith: searchDigits } } }] : []),
          { ksefStates: { some: { environment, ksefReference: { contains: searchPattern } } } },
        ],
      });
    }

    if (issueMonth) {
      const [year, month] = issueMonth.split('-').map(Number) as [number, number];
      conditions.push({ issueDate: { gte: new Date(Date.UTC(year, month - 1, 1)), lt: new Date(Date.UTC(year, month, 1)) } });
    }

    const where: Prisma.InvoiceWhereInput = {
      companyId,
      environment,
      ...(status ? { status } : {}),
      AND: conditions,
    };

    // ponytail: the sum assumes one currency (UI issues PLN only, corrections inherit); group by currency if multi-currency invoicing ships.
    const [total, totalGrossAggregate, invoices] = await Promise.all([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.aggregate({ where, _sum: { totalGross: true } }),
      this.prisma.invoice.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          companyId: true,
          environment: true,
          contractorId: true,
          invoiceNumber: true,
          status: true,
          invoiceType: true,
          issueDate: true,
          totalNet: true,
          totalVat: true,
          totalGross: true,
          currency: true,
          ksefStates: buildInvoiceKsefStateInclude(environment),
          issuedAt: true,
          createdAt: true,
          updatedAt: true,
          contractor: { select: { id: true, name: true, nip: true } }
        }
      })
    ]);

    return {
      invoices,
      total,
      page,
      limit,
      totalGross: totalGrossAggregate._sum.totalGross?.toFixed(2) ?? '0.00'
    };
  }

  public async getInvoice({ companyId, invoiceId, environment }: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
  }) {
    return assertInvoiceEnvironmentAccess(
      await this.prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: buildInvoiceDetailInclude(environment)
      }),
      companyId,
      environment,
    );
  }
}
