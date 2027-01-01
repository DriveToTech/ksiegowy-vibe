import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { calculateInvoiceTotals } from '@ksiegowy/fa3-xml';
import type { InvoiceLineInput, VatRate } from '@ksiegowy/types';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { buildInvoiceDetailInclude, resolveInvoiceKsefState } from './invoice-detail-query.js';
import { assertInvoiceEnvironmentAccess } from './invoice-environment-access.js';
import { createInvoiceDraft, type CreateInvoiceDraftInput, type DraftLineInput } from './invoice-draft-creation.service.js';

export interface InvoiceDraftContent {
  contractorId?: string;
  issueDate: string;
  saleDate?: string;
  paymentDueDate?: string;
  paymentMethod?: 'BANK_TRANSFER' | 'CASH' | 'CARD' | 'OTHER';
  currency?: string;
  notes?: string;
  lines: Array<{
    position: number;
    name: string;
    unit?: string;
    quantity: string;
    unitNetPrice: string;
    vatRate: string;
  }>;
}

export class InvoiceDraftService {
  public constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: FastifyBaseLogger,
  ) {}

  public async createDraft({ companyId, environment, content }: {
    companyId: string;
    environment: KsefEnvironment;
    content: InvoiceDraftContent;
  }) {
    await this.assertContractorOfCompany(content.contractorId, companyId);

    const input: CreateInvoiceDraftInput = {
      companyId,
      environment,
      ...(content.contractorId !== undefined ? { contractorId: content.contractorId } : {}),
      issueDate: content.issueDate,
      ...(content.saleDate !== undefined ? { saleDate: content.saleDate } : {}),
      ...(content.paymentDueDate !== undefined ? { paymentDueDate: content.paymentDueDate } : {}),
      ...(content.paymentMethod !== undefined ? { paymentMethod: content.paymentMethod } : {}),
      ...(content.currency !== undefined ? { currency: content.currency } : {}),
      ...(content.notes !== undefined ? { notes: content.notes } : {}),
      lines: content.lines.map((line) => ({
        position: line.position,
        name: line.name,
        ...(line.unit !== undefined ? { unit: line.unit } : {}),
        quantity: line.quantity,
        unitNetPrice: line.unitNetPrice,
        vatRate: line.vatRate as VatRate
      } satisfies DraftLineInput))
    };

    const invoice = await createInvoiceDraft(this.prisma, input);

    const createdInvoice = await this.prisma.invoice.findUnique({
      where: { id: invoice.id },
      include: buildInvoiceDetailInclude(environment)
    });

    if (!createdInvoice) {
      throw new InvoiceDomainError('INVOICE_NOT_FOUND', 'Invoice not found after creation', { isCodeHidden: true });
    }

    return createdInvoice;
  }

  /** Recalculates totals and replaces all lines and the VAT breakdown of a DRAFT invoice. */
  public async updateDraft({ companyId, invoiceId, environment, content }: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
    content: InvoiceDraftContent;
  }) {
    await this.assertContractorOfCompany(content.contractorId, companyId);

    const existing = assertInvoiceEnvironmentAccess(
      await this.prisma.invoice.findUnique({ where: { id: invoiceId } }),
      companyId,
      environment,
    );
    const assertEditable = (status: string): void => {
      if (status !== 'DRAFT') {
        throw new InvoiceDomainError('INVOICE_NOT_DRAFT', `Only DRAFT invoices can be edited (current status: ${status})`, { isCodeHidden: true });
      }
    };
    assertEditable(existing.status);

    if (
      existing.invoiceType !== 'KOR' &&
      content.lines.some((line) => line.unitNetPrice.startsWith('-'))
    ) {
      throw new InvoiceDomainError('DRAFT_NEGATIVE_UNIT_PRICE', 'Negative unitNetPrice is only supported for KOR drafts', { isCodeHidden: true });
    }

    const lines: InvoiceLineInput[] = content.lines.map((line) => ({
      description: line.name,
      quantity: line.quantity,
      unit: line.unit ?? 'szt',
      unitNetPrice: line.unitNetPrice,
      vatRate: line.vatRate as VatRate
    }));

    const calculated = calculateInvoiceTotals({
      invoiceNumber: 'DRAFT',
      issueDate: content.issueDate,
      currency: 'PLN',
      seller: { name: '', nip: '', addressLine1: '' },
      buyer: { name: '', nip: '', addressLine1: '' },
      lines,
      totalNet: '0',
      totalVat: '0',
      totalGross: '0'
    });

    const updated = await this.prisma.$transaction(async (transactionClient) => {
      const lockedInvoice = await transactionClient.$queryRaw<Array<{ status: string }>>`
        SELECT status
        FROM "Invoice"
        WHERE id = ${invoiceId}
          AND "companyId" = ${companyId}
          AND environment = ${environment}::"KsefEnvironment"
        FOR UPDATE
      `;

      if (lockedInvoice.length === 0) throw new InvoiceDomainError('INVOICE_NOT_FOUND', 'Invoice not found', { isCodeHidden: true });
      assertEditable(lockedInvoice[0]!.status);

      await transactionClient.invoiceLine.deleteMany({ where: { invoiceId } });
      await transactionClient.invoiceVatBreakdown.deleteMany({ where: { invoiceId } });

      return transactionClient.invoice.update({
        where: { id: invoiceId },
        data: {
          contractorId: content.contractorId ?? null,
          issueDate: new Date(content.issueDate),
          saleDate: content.saleDate ? new Date(content.saleDate) : null,
          paymentDueDate: content.paymentDueDate ? new Date(content.paymentDueDate) : null,
          paymentMethod: content.paymentMethod ?? 'BANK_TRANSFER',
          currency: content.currency ?? 'PLN',
          notes: content.notes ?? null,
          totalNet: calculated.totals.net,
          totalVat: calculated.totals.vat,
          totalGross: calculated.totals.gross,
          lines: {
            create: content.lines.map((line, index) => {
              const calculatedLine = calculated.lines[index]!;
              return {
                position: line.position ?? index + 1,
                name: line.name,
                unit: line.unit ?? 'szt',
                quantity: calculatedLine.quantity,
                unitNetPrice: calculatedLine.unitNetPrice,
                vatRate: line.vatRate,
                netValue: calculatedLine.net,
                vatValue: calculatedLine.vat,
                grossValue: calculatedLine.gross
              };
            })
          },
          vatBreakdown: {
            create: calculated.breakdown.map((vatSummary) => ({
              vatRate: vatSummary.vatRate,
              netAmount: vatSummary.net,
              vatAmount: vatSummary.vat
            }))
          }
        },
        include: {
          ...buildInvoiceDetailInclude(environment)
        }
      });
    });

    this.logger.info({ invoiceId, companyId }, 'Draft invoice updated');

    return updated;
  }

  /** Reverts an ISSUED invoice that was not sent to KSeF back to DRAFT for editing. */
  public async revertToDraft({ companyId, invoiceId, environment }: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
  }) {
    const invoice = assertInvoiceEnvironmentAccess(
      await this.prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: buildInvoiceDetailInclude(environment)
      }),
      companyId,
      environment,
    );

    const invoiceKsefState = resolveInvoiceKsefState(invoice);

    if (invoice.status !== 'ISSUED' || invoiceKsefState.status !== 'NOT_SENT') {
      throw new InvoiceDomainError(
        'INVOICE_NOT_REVERTIBLE',
        'Only ISSUED invoices that have not been sent to KSeF can be reverted to draft',
        { isCodeHidden: true },
      );
    }

    // Delete generated files so they are regenerated on re-issue
    await this.prisma.fileRecord.deleteMany({ where: { invoiceId } });

    const reverted = await this.prisma.invoice.update({
      where: { id: invoiceId },
      data: {
        status: 'DRAFT',
        invoiceNumber: null,
        issuedAt: null,
        sellerName: null,
        sellerNip: null,
        sellerAddress1: null,
        sellerAddress2: null,
        sellerEmail: null,
        sellerPhone: null,
        sellerBank: null,
        sellerAccount: null,
        buyerName: null,
        buyerNip: null,
        buyerAddress1: null,
        buyerAddress2: null
      },
      include: {
        ...buildInvoiceDetailInclude(environment)
      }
    });

    this.logger.info({ invoiceId, companyId }, 'Invoice reverted to draft');

    return reverted;
  }

  private async assertContractorOfCompany(contractorId: string | undefined, companyId: string): Promise<void> {
    if (contractorId === undefined) return;

    const contractor = await this.prisma.contractor.findUnique({
      where: { id: contractorId },
      select: { companyId: true },
    });

    if (!contractor || contractor.companyId !== companyId) {
      throw new InvoiceDomainError('CONTRACTOR_NOT_FOUND', 'Contractor not found', { isCodeHidden: true });
    }
  }
}
