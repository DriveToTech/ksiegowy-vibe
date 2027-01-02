import type { KsefEnvironment, PrismaClient } from '@prisma/client';

/** Issued invoices of one environment with their VAT breakdown; `from` and `to` are whole months (YYYY-MM). */
export const listVatRegisterRows = async (
  prisma: PrismaClient,
  { companyId, environment, from, to }: { companyId: string; environment: KsefEnvironment; from: string | undefined; to: string | undefined }
) => {
  const dateFilter: { gte?: Date; lte?: Date } = {};
  if (from) {
    const [year, month] = from.split('-').map(Number);
    dateFilter.gte = new Date(Date.UTC(year!, month! - 1, 1));
  }
  if (to) {
    const [year, month] = to.split('-').map(Number);
    // Last day of the to-month
    dateFilter.lte = new Date(Date.UTC(year!, month!, 0, 23, 59, 59, 999));
  }

  const invoices = await prisma.invoice.findMany({
    where: {
      companyId,
      environment,
      status: 'ISSUED',
      ...(Object.keys(dateFilter).length > 0 ? { issueDate: dateFilter } : {})
    },
    orderBy: { issueDate: 'asc' },
    include: {
      vatBreakdown: true,
      ksefStates: {
        where: { environment },
        select: { ksefReference: true }
      }
    }
  });

  return invoices.map((invoice) => ({
    invoiceNumber: invoice.invoiceNumber ?? '',
    issueDate: invoice.issueDate.toISOString().slice(0, 10),
    buyerName: invoice.buyerName ?? '',
    buyerNip: invoice.buyerNip ?? '',
    totalNet: invoice.totalNet.toString(),
    totalVat: invoice.totalVat.toString(),
    totalGross: invoice.totalGross.toString(),
    ksefReference: invoice.ksefStates[0]?.ksefReference ?? '',
    vatBreakdown: invoice.vatBreakdown.map((breakdown) => ({
      vatRate: breakdown.vatRate,
      netAmount: breakdown.netAmount.toString(),
      vatAmount: breakdown.vatAmount.toString()
    }))
  }));
};
