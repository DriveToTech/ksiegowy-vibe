import type { KsefEnvironment } from '@prisma/client';

export const buildInvoiceKsefStateInclude = (selectedEnvironment: KsefEnvironment) => ({
  where: { environment: selectedEnvironment },
  select: {
    status: true,
    ksefReference: true,
  },
});

export const resolveInvoiceKsefState = (invoice: {
  ksefStates?: Array<{ status: string; ksefReference: string | null }>; 
}): { status: string; ksefReference: string | null } => {
  const invoiceKsefState = invoice.ksefStates?.[0];

  return {
    status: invoiceKsefState?.status ?? 'NOT_SENT',
    ksefReference: invoiceKsefState?.ksefReference ?? null,
  };
};

export const buildInvoiceDetailInclude = (selectedEnvironment: KsefEnvironment) => ({
  lines: { orderBy: { position: 'asc' as const } },
  vatBreakdown: true,
  correctedInvoice: { select: { id: true, invoiceNumber: true, issueDate: true, ksefReference: true, ksefStates: buildInvoiceKsefStateInclude(selectedEnvironment) } },
  ksefStates: buildInvoiceKsefStateInclude(selectedEnvironment),
});
