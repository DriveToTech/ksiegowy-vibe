import { Badge } from '../atoms/Badge';
import type { CompanyKsefEnvironment } from '@ksiegowy/types/company';
import type { HouseholdGoalStatus } from '@ksiegowy/types/household-goal';
import type { InvoiceStatus, KsefStatus } from '@ksiegowy/types/outgoing-invoice';
import type { IncomingInvoiceStatus } from '@ksiegowy/types/incoming-invoice';
import type { StatementImportStatus } from '@ksiegowy/types/household-statement-import';
import { t } from '../../lib/translations';

const invoiceStatusMap: Record<InvoiceStatus, { label: string; tone: 'draft' | 'primary' | 'success' | 'warning' | 'danger' }> = {
  DRAFT: { label: 'Szkic', tone: 'draft' },
  ISSUING: { label: 'Wystawianie', tone: 'warning' },
  ISSUED: { label: 'Wystawiona', tone: 'primary' },
  CANCELLED: { label: 'Anulowana', tone: 'draft' },
};

const ksefStatusMap: Record<KsefStatus, { label: string; tone: 'draft' | 'primary' | 'success' | 'warning' | 'danger' }> = {
  not_submitted: { label: 'Nie wysłano', tone: 'draft' },
  pending: { label: 'Oczekuje', tone: 'warning' },
  accepted: { label: 'Przyjęta', tone: 'success' },
  rejected: { label: 'Odrzucona', tone: 'danger' },
};

const incomingStatusMap: Record<IncomingInvoiceStatus, { label: string; tone: 'draft' | 'primary' | 'success' | 'warning' | 'danger' }> = {
  UPLOADED: { label: 'Przesłano', tone: 'draft' },
  OCR_PROCESSING: { label: 'OCR w toku', tone: 'warning' },
  OCR_DONE: { label: 'OCR gotowy', tone: 'primary' },
  OCR_FAILED: { label: 'Błąd OCR', tone: 'danger' },
  CONFIRMED: { label: 'Potwierdzona', tone: 'success' },
  REJECTED: { label: 'Odrzucona', tone: 'danger' },
  KSEF_SYNCED: { label: 'Z KSeF', tone: 'primary' },
};

const environmentToneMap: Record<CompanyKsefEnvironment, 'warning' | 'danger'> = {
  TEST: 'warning',
  PRODUCTION: 'danger',
};

const goalStatusMap: Record<HouseholdGoalStatus, { label: string; tone: 'draft' | 'primary' | 'success' | 'warning' }> = {
  ACTIVE: { label: 'Aktywny', tone: 'success' },
  PAUSED: { label: 'Wstrzymany', tone: 'warning' },
  COMPLETED: { label: 'Ukończony', tone: 'primary' },
  ARCHIVED: { label: 'Archiwalny', tone: 'draft' },
};

const statementRowStatusTones: Record<StatementImportStatus, 'draft' | 'primary' | 'success' | 'danger'> = {
  NEW: 'primary',
  NEEDS_CATEGORY: 'primary',
  RULE: 'success',
  MATCHES_COMMITMENT: 'primary',
  ALREADY_IN_LEDGER: 'draft',
  INVALID: 'danger',
};

export function StatementRowStatusChip({ status }: { status: StatementImportStatus }) {
  return <Badge tone={statementRowStatusTones[status]} variant="tag">{t.household.ledger.statementImport.rowStatus[status]}</Badge>;
}

export function InvoiceStatusChip({ status }: { status: InvoiceStatus }) {
  const config = invoiceStatusMap[status] ?? invoiceStatusMap.DRAFT;
  return <Badge tone={config.tone}>{config.label}</Badge>;
}

export function KsefStatusChip({ status }: { status: KsefStatus }) {
  const config = ksefStatusMap[status] ?? ksefStatusMap.not_submitted;
  return <Badge tone={config.tone}>{config.label}</Badge>;
}

export function IncomingStatusChip({ status }: { status: IncomingInvoiceStatus }) {
  const config = incomingStatusMap[status] ?? incomingStatusMap.UPLOADED;
  return <Badge tone={config.tone}>{config.label}</Badge>;
}

export function InvoiceEnvironmentChip({ environment }: { environment: CompanyKsefEnvironment }) {
  return <Badge tone={environmentToneMap[environment]}>{environment === 'PRODUCTION' ? 'PRODUKCJA' : 'TEST'}</Badge>;
}

export function GoalStatusChip({ status }: { status: HouseholdGoalStatus }) {
  const config = goalStatusMap[status];
  return <Badge tone={config.tone} aria-label={`Status celu: ${config.label}`}>{config.label}</Badge>;
}
