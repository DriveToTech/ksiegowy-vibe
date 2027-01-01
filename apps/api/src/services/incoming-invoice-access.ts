import type { KsefEnvironment } from '@prisma/client';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';

/** An incoming invoice of another company or KSeF environment is indistinguishable from a missing one. */
export const assertIncomingInvoiceEnvironmentAccess = <T extends { companyId: string; environment: KsefEnvironment }>(
  invoice: T | null,
  companyId: string,
  selectedEnvironment: KsefEnvironment,
): T => {
  if (!invoice || invoice.companyId !== companyId || invoice.environment !== selectedEnvironment) {
    throw new InvoiceDomainError('INCOMING_INVOICE_NOT_FOUND', 'Incoming invoice not found', { isCodeHidden: true });
  }

  return invoice;
};

export const incomingInvoiceDetailInclude = {
  contractor: { select: { id: true, name: true, nip: true } },
  fileRecords: { select: { id: true, type: true, mimeType: true, sizeBytes: true, createdAt: true } },
} as const;
