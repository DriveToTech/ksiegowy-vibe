import type { KsefEnvironment } from '@prisma/client';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';

/** An invoice of another company or KSeF environment is indistinguishable from a missing one. */
export const assertInvoiceEnvironmentAccess = <T extends { companyId: string; environment: KsefEnvironment }>(
  invoice: T | null,
  companyId: string,
  selectedEnvironment: KsefEnvironment,
): T => {
  if (!invoice || invoice.companyId !== companyId || invoice.environment !== selectedEnvironment) {
    throw new InvoiceDomainError('INVOICE_NOT_FOUND', 'Invoice not found', { isCodeHidden: true });
  }

  return invoice;
};
