import { Prisma, type KsefEnvironment, type PrismaClient } from '@prisma/client';
import type { AdvisorInsight } from '@ksiegowy/types';
import { z } from 'zod';
import { issuedInvoiceFinancialScope } from '../invoice-financial-scope.js';
import { AdvisorError } from './advisor-contract.js';

const version = 1;
export const advisorInsightViewSchema = z.enum(['dashboard', 'invoices', 'incoming', 'contractors']);
const insightKeys = z.enum(['rejected-invoice', 'not-submitted-invoice', 'incoming-review']);
const incomingStatuses = ['UPLOADED', 'OCR_PROCESSING', 'OCR_DONE', 'OCR_FAILED'] as const;

interface InsightOwner { membershipId: string; companyId: string; environment: KsefEnvironment }

export async function findAdvisorInsight(database: PrismaClient, owner: InsightOwner,
  view: z.infer<typeof advisorInsightViewSchema>, contractorId: string | undefined): Promise<AdvisorInsight | null> {
  const { membershipId, companyId, environment } = owner;
  const dismissed = await database.advisorInsightDismissal.findMany({
    where: { membershipId, environment, version }, select: { insightKey: true },
  });
  const hidden = new Set(dismissed.map((entry) => entry.insightKey));
  const invoiceWhere = { companyId, environment, status: 'ISSUED' as const };
  const invoiceEvidence = (invoice: { id: string; invoiceNumber: string | null }) =>
    [{ kind: 'outgoing' as const, id: invoice.id, title: invoice.invoiceNumber ?? invoice.id }];
  const candidate = (key: AdvisorInsight['key'], title: string, description: string,
    evidence: AdvisorInsight['evidence']): AdvisorInsight => ({ key, version, title, description, evidence });

  if (view === 'dashboard' || view === 'invoices') {
    if (!hidden.has('rejected-invoice')) {
      const invoice = await database.invoice.findFirst({
        where: { ...invoiceWhere, ksefStates: { some: { environment, status: 'REJECTED' } } },
        orderBy: [{ issueDate: 'desc' }, { id: 'asc' }], select: { id: true, invoiceNumber: true },
      });
      if (invoice) return candidate('rejected-invoice', 'Odrzucona faktura KSeF',
        'Sprawdź przyczynę odrzucenia na dokumencie. Doradca nie zmienia ani nie wysyła faktur.', invoiceEvidence(invoice));
    }
    if (!hidden.has('not-submitted-invoice')) {
      const invoice = await database.invoice.findFirst({
        where: { AND: [invoiceWhere, { OR: [
          { ksefStates: { none: { environment } } },
          { ksefStates: { some: { environment, status: 'NOT_SENT' } } },
        ] }] }, orderBy: [{ issueDate: 'desc' }, { id: 'asc' }], select: { id: true, invoiceNumber: true },
      });
      if (invoice) return candidate('not-submitted-invoice', 'Faktura bez wysyłki do KSeF',
        'Sprawdź stan wysyłki na dokumencie; doradca nie wysyła faktur.', invoiceEvidence(invoice));
    }
  }
  if ((view === 'dashboard' || view === 'incoming') && !hidden.has('incoming-review')) {
    const document = await database.incomingInvoice.findFirst({
      where: { companyId, environment, status: { in: [...incomingStatuses] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: { id: true, invoiceNumber: true },
    });
    if (document) return candidate('incoming-review', 'Dokument do sprawdzenia',
      'Sprawdź dane dokumentu przed potwierdzeniem. Doradca nie księguje dokumentów.',
      [{ kind: 'incoming', id: document.id, title: document.invoiceNumber ?? document.id }]);
  }
  if (view === 'contractors' && contractorId && !hidden.has(`contractor-balance:${contractorId}`)) {
    const contractor = await database.contractor.findFirst({ where: { id: contractorId, companyId }, select: { id: true, name: true } });
    if (!contractor) throw new AdvisorError(404, 'CONTRACTOR_NOT_FOUND', 'Contractor is unavailable in this company');
    const balanceWhere = { ...issuedInvoiceFinancialScope(companyId, environment), contractorId: contractor.id };
    const zero = new Prisma.Decimal(0);
    const groups = await database.invoice.groupBy({ by: ['currency'],
      where: balanceWhere, _sum: { totalGross: true, paymentReceived: true } });
    if (groups.some((group) => (group._sum.totalGross ?? zero).greaterThan(group._sum.paymentReceived ?? zero))) {
      const invoice = await database.invoice.findFirst({ where: balanceWhere,
        orderBy: [{ issueDate: 'desc' }, { id: 'asc' }], select: { id: true, invoiceNumber: true } });
      if (invoice) return candidate(`contractor-balance:${contractor.id}`, 'Saldo kontrahenta do sprawdzenia',
        `Wystawione faktury dla ${contractor.name} mają saldo do wyjaśnienia. Wpłaty są wartościami narastającymi, nie historią transakcji.`, invoiceEvidence(invoice));
    }
  }
  return null;
}

export async function dismissAdvisorInsight(database: PrismaClient, owner: InsightOwner, key: string) {
  const { membershipId, companyId, environment } = owner;
  if (key.startsWith('contractor-balance:')) {
    const contractorId = key.slice('contractor-balance:'.length);
    if (!contractorId || contractorId.length > 100 || !await database.contractor.findFirst({ where: { id: contractorId, companyId }, select: { id: true } })) {
      throw new AdvisorError(404, 'CONTRACTOR_NOT_FOUND', 'Contractor is unavailable in this company');
    }
  } else insightKeys.parse(key);
  await database.advisorInsightDismissal.upsert({
    where: { membershipId_environment_insightKey_version: { membershipId, environment, insightKey: key, version } },
    create: { membershipId, environment, insightKey: key, version }, update: {},
  });
}
