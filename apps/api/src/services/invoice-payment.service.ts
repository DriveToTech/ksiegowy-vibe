import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { buildInvoiceDetailInclude } from './invoice-detail-query.js';
import { assertInvoiceEnvironmentAccess } from './invoice-environment-access.js';

export class InvoicePaymentService {
  public constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: FastifyBaseLogger,
  ) {}

  /** Sets the amount received for an ISSUED invoice. */
  public async recordPayment({ companyId, invoiceId, environment, amount }: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
    amount: string;
  }) {
    const invoice = assertInvoiceEnvironmentAccess(
      await this.prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: buildInvoiceDetailInclude(environment)
      }),
      companyId,
      environment,
    );

    if (invoice.status !== 'ISSUED') {
      throw new InvoiceDomainError('INVOICE_NOT_ISSUED', `Cannot record payment for invoice with status ${invoice.status}`, { isCodeHidden: true });
    }

    const updated = await this.prisma.invoice.update({
      where: { id: invoiceId },
      data: { paymentReceived: amount },
      include: buildInvoiceDetailInclude(environment)
    });

    this.logger.info({ invoiceId, companyId, amount }, 'Payment recorded');

    return updated;
  }
}
