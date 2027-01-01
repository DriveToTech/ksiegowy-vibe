import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import { isValidNip } from '@ksiegowy/shared-utils';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { assertIncomingInvoiceEnvironmentAccess, incomingInvoiceDetailInclude } from './incoming-invoice-access.js';

const CONFIRMABLE_STATUSES = new Set(['UPLOADED', 'OCR_DONE', 'OCR_FAILED']);

export interface IncomingInvoiceConfirmation {
  contractorId?: string;
  invoiceNumber?: string;
  issueDate?: string;
  saleDate?: string;
  totalNet?: string;
  totalVat?: string;
  totalGross?: string;
  currency?: string;
  notes?: string;
}

export class IncomingInvoiceReviewService {
  public constructor(private readonly prisma: PrismaClient) {}

  /** Confirms a reviewed invoice. The contractor is the supplied one, the current one or the one matching the seller NIP. */
  public async confirmInvoice({ companyId, invoiceId, environment, confirmation }: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
    confirmation: IncomingInvoiceConfirmation;
  }) {
    const invoice = assertIncomingInvoiceEnvironmentAccess(
      await this.prisma.incomingInvoice.findUnique({ where: { id: invoiceId } }),
      companyId,
      environment,
    );

    if (!CONFIRMABLE_STATUSES.has(invoice.status)) {
      throw new InvoiceDomainError('INCOMING_INVOICE_NOT_CONFIRMABLE', `Cannot confirm invoice in status: ${invoice.status}`, { isCodeHidden: true });
    }

    let contractorId = confirmation.contractorId ?? invoice.contractorId;
    if (confirmation.contractorId) {
      const contractor = await this.prisma.contractor.findUnique({
        where: { id: confirmation.contractorId },
        select: { companyId: true },
      });

      if (!contractor || contractor.companyId !== companyId) {
        throw new InvoiceDomainError('CONTRACTOR_NOT_FOUND', 'Contractor not found', { isCodeHidden: true });
      }
    }

    if (!contractorId) {
      const nip = invoice.sellerNip;
      if (nip && isValidNip(nip)) {
        const matched = await this.prisma.contractor.findUnique({
          where: { companyId_nip: { companyId, nip } },
          select: { id: true },
        });
        if (matched) contractorId = matched.id;
      }
    }

    return this.prisma.incomingInvoice.update({
      where: { id: invoiceId },
      data: {
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        contractorId: contractorId ?? null,
        ...(confirmation.invoiceNumber !== undefined && { invoiceNumber: confirmation.invoiceNumber }),
        ...(confirmation.issueDate !== undefined && { issueDate: new Date(confirmation.issueDate) }),
        ...(confirmation.saleDate !== undefined && { saleDate: new Date(confirmation.saleDate) }),
        ...(confirmation.totalNet !== undefined && { totalNet: confirmation.totalNet }),
        ...(confirmation.totalVat !== undefined && { totalVat: confirmation.totalVat }),
        ...(confirmation.totalGross !== undefined && { totalGross: confirmation.totalGross }),
        ...(confirmation.currency !== undefined && { currency: confirmation.currency }),
        ...(confirmation.notes !== undefined && { notes: confirmation.notes }),
      },
      include: incomingInvoiceDetailInclude,
    });
  }

  public async rejectInvoice({ companyId, invoiceId, environment }: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
  }): Promise<void> {
    const invoice = assertIncomingInvoiceEnvironmentAccess(
      await this.prisma.incomingInvoice.findUnique({ where: { id: invoiceId }, select: { companyId: true, environment: true, status: true } }),
      companyId,
      environment,
    );

    if (invoice.status === 'CONFIRMED') {
      throw new InvoiceDomainError('INCOMING_INVOICE_ALREADY_CONFIRMED', 'Cannot reject an already confirmed invoice', { isCodeHidden: true });
    }

    await this.prisma.incomingInvoice.update({
      where: { id: invoiceId },
      data: { status: 'REJECTED' },
    });
  }
}
