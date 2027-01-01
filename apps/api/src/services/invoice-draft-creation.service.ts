import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import { calculateInvoiceTotals } from '@ksiegowy/fa3-xml';
import type { InvoiceLineInput, VatRate } from '@ksiegowy/types';

export interface CreateInvoiceDraftInput {
  companyId: string;
  environment: KsefEnvironment;
  contractorId?: string;
  issueDate: string;         // YYYY-MM-DD
  saleDate?: string;
  paymentDueDate?: string;
  paymentMethod?: 'BANK_TRANSFER' | 'CASH' | 'CARD' | 'OTHER';
  currency?: string;
  notes?: string;
  lines: DraftLineInput[];
}

export interface DraftLineInput {
  position: number;
  name: string;
  unit?: string;
  quantity: string;
  unitNetPrice: string;
  vatRate: VatRate;
}

const include = { lines: true, vatBreakdown: true } as const;
type InvoiceWithRelations = Awaited<ReturnType<PrismaClient['invoice']['create']>> & {
  lines: Awaited<ReturnType<PrismaClient['invoiceLine']['findMany']>>;
  vatBreakdown: Awaited<ReturnType<PrismaClient['invoiceVatBreakdown']['findMany']>>;
};

export const createInvoiceDraft = async (
  prisma: PrismaClient,
  input: CreateInvoiceDraftInput
): Promise<InvoiceWithRelations> => {
  const issueDate = new Date(input.issueDate);

  const lines: InvoiceLineInput[] = input.lines.map((l) => ({
    description: l.name,
    quantity: l.quantity,
    unit: l.unit ?? 'szt',
    unitNetPrice: l.unitNetPrice,
    vatRate: l.vatRate
  }));

  const calculated = calculateInvoiceTotals({
    invoiceNumber: 'DRAFT',
    issueDate: input.issueDate,
    currency: 'PLN',
    seller: { name: '', nip: '', addressLine1: '' },
    buyer: { name: '', nip: '', addressLine1: '' },
    lines,
    totalNet: '0',
    totalVat: '0',
    totalGross: '0'
  });

  return prisma.invoice.create({
    data: {
      companyId: input.companyId,
      environment: input.environment,
      contractorId: input.contractorId ?? null,
      issueDate,
      saleDate: input.saleDate ? new Date(input.saleDate) : null,
      paymentDueDate: input.paymentDueDate ? new Date(input.paymentDueDate) : null,
      paymentMethod: input.paymentMethod ?? 'BANK_TRANSFER',
      currency: input.currency ?? 'PLN',
      notes: input.notes ?? null,
      totalNet: calculated.totals.net,
      totalVat: calculated.totals.vat,
      totalGross: calculated.totals.gross,
      lines: {
        create: input.lines.map((l, i) => {
          const calc = calculated.lines[i]!;
          return {
            position: l.position,
            name: l.name,
            unit: l.unit ?? 'szt',
            quantity: calc.quantity,
            unitNetPrice: calc.unitNetPrice,
            vatRate: l.vatRate,
            netValue: calc.net,
            vatValue: calc.vat,
            grossValue: calc.gross
          };
        })
      },
      vatBreakdown: {
        create: calculated.breakdown.map((b) => ({
          vatRate: b.vatRate,
          netAmount: b.net,
          vatAmount: b.vat
        }))
      }
    },
    include
  }) as Promise<InvoiceWithRelations>;
};
