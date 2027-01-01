import type { IncomingInvoiceStatus, KsefEnvironment, PrismaClient } from '@prisma/client';
import { assertIncomingInvoiceEnvironmentAccess, incomingInvoiceDetailInclude } from './incoming-invoice-access.js';

export class IncomingInvoiceQueryService {
  public constructor(private readonly prisma: PrismaClient) {}

  /** One page of incoming invoices, newest issue date first, with the count of the whole filtered set. */
  public async listInvoices({ companyId, environment, status, page, limit }: {
    companyId: string;
    environment: KsefEnvironment;
    status: string | undefined;
    page: number;
    limit: number;
  }) {
    const where = {
      companyId,
      environment,
      ...(status ? { status: status as IncomingInvoiceStatus } : {}),
    };

    const [total, invoices] = await Promise.all([
      this.prisma.incomingInvoice.count({ where }),
      this.prisma.incomingInvoice.findMany({
        where,
        orderBy: [
          { issueDate: { sort: 'desc', nulls: 'last' } },
          { createdAt: 'desc' },
        ],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, companyId: true, environment: true, contractorId: true, status: true,
          sellerName: true, sellerNip: true, invoiceNumber: true,
          issueDate: true, totalGross: true, currency: true, ocrError: true,
          ksefReference: true, ksefEnvironment: true, createdAt: true, updatedAt: true,
          contractor: { select: { id: true, name: true, nip: true } },
        },
      }),
    ]);

    return { invoices, total };
  }

  public async getInvoice({ companyId, invoiceId, environment }: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
  }) {
    return assertIncomingInvoiceEnvironmentAccess(
      await this.prisma.incomingInvoice.findUnique({
        where: { id: invoiceId },
        include: incomingInvoiceDetailInclude,
      }),
      companyId,
      environment,
    );
  }

  /** Returns null instead of throwing: the status stream has already sent its headers. */
  public async findOcrStatus({ companyId, invoiceId, environment }: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
  }) {
    const invoice = await this.prisma.incomingInvoice.findUnique({
      where: { id: invoiceId },
      select: { status: true, ocrError: true, ocrModel: true, ocrConfidence: true, companyId: true, environment: true },
    });

    if (!invoice || invoice.companyId !== companyId || invoice.environment !== environment) return null;

    return invoice;
  }
}
