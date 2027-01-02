import type { ZodType } from 'zod';
import type { KsefIncomingSyncBody } from '@ksiegowy/types/incoming-invoice';
import type { KsefStatusResponse } from '@ksiegowy/types/ksef-submission';
import type { CreateCorrectionBody, RecordPaymentBody, SendInvoiceEmailResponse } from '@ksiegowy/types/outgoing-invoice';
import type { UpdateCompanyBody } from '@ksiegowy/types/company';
import type { CreateContractorBody, UpdateContractorBody } from '@ksiegowy/types/contractor';
import type { CreateHouseholdBody, Household } from '@ksiegowy/types/household';
import type { CreateHouseholdAccountBody } from '@ksiegowy/types/household-ledger';
import type { CreatedInvite, CreateInviteBody } from '@ksiegowy/types/member';
import type {
  CreateContractorServiceRateBody,
  CreateServiceTemplateBody,
  UpdateContractorServiceRateBody,
  UpdateServiceTemplateBody,
} from '@ksiegowy/types/service-template';
import { API_BASE } from './api-base';
import { householdGoalErrorMessage } from './household-goal-errors';
import { householdInvestmentErrorMessage, householdReportErrorMessage } from './household-financial-errors';
import { buildHouseholdReportExportQuery } from './household-report-period';
import { householdTransactionErrorMessage } from './household-transaction-errors';
import {
  KSEF_ENVIRONMENT_HEADER_NAME,
  type KsefEnvironment,
} from './ksef-environment';
import type { Commitment, CreateCommitmentBody, UpdateCommitmentBody } from '@ksiegowy/types/household-commitment';
import type {
  CompanyBackupRunResult,
  CompanyBackupScheduleMode,
  CompanyBackupSettings,
} from '@ksiegowy/types/company-backup';
import type { Company, CompanyLookupResult, CreateCompanyBody } from '@ksiegowy/types/company';
import type {
  ConfirmStatementImportBody,
  StatementImportReceipt,
  StatementPreview,
  StatementPreviewHeaders,
} from '@ksiegowy/types/household-statement-import';
import type { Contractor, ContractorSummary } from '@ksiegowy/types/contractor';
import type { ContractorServiceRate, ServiceTemplate } from '@ksiegowy/types/service-template';
import type { CreateDraftBody, InvoiceDetail } from '@ksiegowy/types/outgoing-invoice';
import type {
  CreateHouseholdTransactionBody,
  CreateHouseholdTransferBody,
  HouseholdAccount,
  HouseholdTransaction,
  HouseholdTransfer,
  UpdateHouseholdTransactionBody,
} from '@ksiegowy/types/household-ledger';
import type {
  CreateHouseholdGoalAutomationRuleBody,
  CreateHouseholdGoalBody,
  CreateHouseholdGoalMovementBody,
  HouseholdGoal,
  HouseholdGoalAutomationRule,
  HouseholdGoalDetail,
  HouseholdGoalMovementResult,
  UpdateHouseholdGoalAutomationRuleBody,
  UpdateHouseholdGoalBody,
} from '@ksiegowy/types/household-goal';
import type {
  HouseholdInvestmentPosition,
  HouseholdInvestmentTransactionResult,
  CreateHouseholdInvestmentPositionBody,
  CreateHouseholdInvestmentTransactionBody,
  UpdateHouseholdInvestmentPositionBody,
} from '@ksiegowy/types/household-investment';
import type { KsefIncomingSyncResult } from '@ksiegowy/types/incoming-invoice';
import type { KsefSubmitResponse } from '@ksiegowy/types/ksef-submission';
import type { Member, MemberRole } from '@ksiegowy/types/member';

export const RESPONSE_CONTRACT_VIOLATION = 'RESPONSE_CONTRACT_VIOLATION';

export class ApiClientError extends Error {
  statusCode: number;
  code?: string;
  // Production builds strip class, code and message from server errors before they
  // reach a client error boundary. Next.js keeps a preset digest, so that is the marker.
  digest?: string;

  constructor(message: string, statusCode: number, code?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.code = code;
    if (code === RESPONSE_CONTRACT_VIOLATION) this.digest = code;
  }
}

// A contract violation is never handled locally: call this first in a `catch` that renders its own error state.
export function rethrowContractViolation(error: unknown): void {
  if (error instanceof ApiClientError && error.code === RESPONSE_CONTRACT_VIOLATION) throw error;
}

// The one fallback for a failed read: `.catch(fallbackUnlessContractViolation(null))`.
// A contract violation is never replaced by a fallback; it reaches the error boundary.
export function fallbackUnlessContractViolation<T>(fallback: T): (error: unknown) => T {
  return (error) => {
    rethrowContractViolation(error);
    return fallback;
  };
}

// Hard response-contract check: a payload that no longer matches its shared DTO
// fails loudly instead of leaking undefined fields into the UI. Only issue paths
// and messages are reported, never the payload itself.
export function parseResponseContract<T>(schema: ZodType<T>, payload: unknown, path: string, statusCode: number): T {
  const result = schema.safeParse(payload);
  if (result.success) return result.data;

  const issues = result.error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
  throw new ApiClientError(`Response of ${path} violates its contract: ${issues}`, statusCode, RESPONSE_CONTRACT_VIOLATION);
}

interface ApiClientErrorResponseBody {
  message?: unknown;
  code?: unknown;
}

export type {
  BackupErrorCode,
  CompanyBackupRunResult,
  CompanyBackupScheduleMode,
  CompanyBackupSettings,
} from '@ksiegowy/types/company-backup';
export type {
  BudgetEnvelope,
  CreateHouseholdTransactionBody,
  CreateHouseholdTransferBody,
  HouseholdAccount,
  HouseholdAccountType,
  HouseholdAccountVisibility,
  HouseholdCategory,
  HouseholdDashboard,
  HouseholdTransaction,
  HouseholdTransactionCategorizationSource,
  UpdateHouseholdTransactionBody,
} from '@ksiegowy/types/household-ledger';
export type {
  Commitment,
  CommitmentBillingFrequency,
  CommitmentCoverBreakdownEntry,
  CommitmentStatus,
  CommitmentType,
  CreateCommitmentBody,
  UpdateCommitmentBody,
} from '@ksiegowy/types/household-commitment';
export type { Company, CompanyKsefEnvironment, CompanyKsefSettings, CreateCompanyBody } from '@ksiegowy/types/company';
export type { Contractor, ContractorSummary } from '@ksiegowy/types/contractor';
export type { ContractorServiceRate, ServiceTemplate } from '@ksiegowy/types/service-template';
export type {
  CreateDraftBody,
  InvoiceDetail,
  InvoiceStatus,
  KsefStatus,
  PaymentMethod,
} from '@ksiegowy/types/outgoing-invoice';
export type { HouseholdMember, HouseholdRole } from '@ksiegowy/types/household';
export type { HouseholdSummary } from '@ksiegowy/types/auth';
export type {
  IncomingInvoiceDetail,
  IncomingInvoiceStatus,
  IncomingInvoiceSummary,
  KsefIncomingSyncResult,
} from '@ksiegowy/types/incoming-invoice';
export type { Invite, Member, MemberRole } from '@ksiegowy/types/member';
export type {
  StatementImportReceipt,
  StatementPreview,
  StatementPreviewHeaders,
} from '@ksiegowy/types/household-statement-import';
export type { VatRate } from '@ksiegowy/types/invoice';

export async function clientFetch<T>(path: string, options?: RequestInit, schema?: ZodType<T>): Promise<T> {
  // A FormData body needs the browser to add its own multipart Content-Type with the boundary.
  const hasJsonBody = options?.body !== undefined && !(options.body instanceof FormData);
  const requestHeaders = options?.headers as Record<string, string> | undefined;
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...options,
    headers: {
      ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
      ...requestHeaders,
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let message = body;
    let code: string | undefined;

    try {
      const parsed = JSON.parse(body) as ApiClientErrorResponseBody;
      if (typeof parsed.message === 'string' && parsed.message.length > 0) {
        message = parsed.message;
      }
      if (typeof parsed.code === 'string' && parsed.code.length > 0) {
        code = parsed.code;
      }
    } catch {
      // not JSON — use raw body
    }

    if (path.includes('/goals')) {
      throw new ApiClientError(householdGoalErrorMessage(response.status, code), response.status, code);
    }

    if (path.startsWith('/households/') && path.includes('/investments')) {
      throw new ApiClientError(householdInvestmentErrorMessage(response.status, code), response.status, code);
    }

    if (path.includes('/households/') && path.includes('/transactions')) {
      throw new ApiClientError(householdTransactionErrorMessage(response.status, code), response.status, code);
    }

    if (path.startsWith('/households/') && path.includes('/reports')) {
      throw new ApiClientError(householdReportErrorMessage(response.status, code), response.status, code);
    }

    throw new ApiClientError(message || `Request failed with status ${response.status}`, response.status, code);
  }

  if (response.status === 204) return undefined as T;

  if (!schema) return response.json() as Promise<T>;

  // A non-JSON body parses as null, so it is reported as a contract violation too.
  return parseResponseContract(schema, await response.json().catch(() => null), path, response.status);
}

function getKsefEnvironmentHeaders(environment: KsefEnvironment): Record<string, string> {
  return {
    [KSEF_ENVIRONMENT_HEADER_NAME]: environment,
  };
}

// '/' rather than a hardcoded protected route: the home page resolves the
// mode-aware landing path via landingPathForSession() once a session exists.
export async function refreshBrowserSession(nextPath = '/'): Promise<void> {
  window.location.assign(`/api/session/refresh?next=${encodeURIComponent(nextPath)}`);
}

export async function createCompany(body: CreateCompanyBody): Promise<Company> {
  return clientFetch<Company>('/companies', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function lookupCompanyByNip(nip: string): Promise<CompanyLookupResult> {
  const params = new URLSearchParams({ nip });
  return clientFetch<CompanyLookupResult>(`/companies/lookup?${params.toString()}`);
}

export async function updateCompanyKsefSettings(
  companyId: string,
  body: { ksefToken: string; ksefEnv: 'TEST' | 'PRODUCTION' },
): Promise<void> {
  await clientFetch<void>(`/companies/${companyId}/ksef-settings`, {
    method: 'PATCH',
    headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: body.ksefEnv },
    body: JSON.stringify(body),
  });
}

export async function updateCompanyKsefCredential(
  companyId: string,
  environment: 'TEST' | 'PRODUCTION',
  ksefToken: string,
): Promise<void> {
  await clientFetch<void>(`/companies/${companyId}/ksef-credentials/${environment}`, {
    method: 'PUT',
    headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: environment },
    body: JSON.stringify({ ksefToken }),
  });
}

export async function updateCompanyKsefDefaultEnvironment(
  companyId: string,
  defaultEnvironment: 'TEST' | 'PRODUCTION',
): Promise<void> {
  await clientFetch<void>(`/companies/${companyId}/ksef-default-environment`, {
    method: 'PATCH',
    headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: defaultEnvironment },
    body: JSON.stringify({ defaultEnvironment }),
  });
}

export async function updateCompany(
  companyId: string,
  body: UpdateCompanyBody,
): Promise<Company> {
  return clientFetch<Company>(`/companies/${companyId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function createDraft(
  companyId: string,
  body: CreateDraftBody,
  environment: KsefEnvironment,
): Promise<InvoiceDetail> {
  return clientFetch<InvoiceDetail>(`/companies/${companyId}/invoices`, {
    method: 'POST',
    headers: getKsefEnvironmentHeaders(environment),
    body: JSON.stringify(body),
  });
}

export async function updateDraft(
  companyId: string,
  invoiceId: string,
  body: CreateDraftBody,
  environment: KsefEnvironment,
): Promise<InvoiceDetail> {
  return clientFetch<InvoiceDetail>(`/companies/${companyId}/invoices/${invoiceId}`, {
    method: 'PUT',
    headers: getKsefEnvironmentHeaders(environment),
    body: JSON.stringify(body),
  });
}

export async function issueInvoice(
  companyId: string,
  invoiceId: string,
  environment: KsefEnvironment,
): Promise<InvoiceDetail> {
  return clientFetch<InvoiceDetail>(
    `/companies/${companyId}/invoices/${invoiceId}/issue`,
    { method: 'POST', headers: getKsefEnvironmentHeaders(environment) },
  );
}

export async function submitKsef(
  companyId: string,
  invoiceId: string,
  environment: KsefEnvironment,
): Promise<KsefSubmitResponse> {
  return clientFetch<KsefSubmitResponse>(
    `/companies/${companyId}/invoices/${invoiceId}/submit-ksef`,
    { method: 'POST', headers: getKsefEnvironmentHeaders(environment) },
  );
}

export async function sendInvoiceEmail(
  companyId: string,
  invoiceId: string,
  environment: KsefEnvironment,
): Promise<SendInvoiceEmailResponse> {
  return clientFetch<SendInvoiceEmailResponse>(
    `/companies/${companyId}/invoices/${invoiceId}/send-email`,
    { method: 'POST', headers: getKsefEnvironmentHeaders(environment) },
  );
}

export async function createCorrection(
  companyId: string,
  invoiceId: string,
  environment: KsefEnvironment,
  body?: CreateCorrectionBody,
): Promise<InvoiceDetail> {
  return clientFetch<InvoiceDetail>(
    `/companies/${companyId}/invoices/${invoiceId}/correct`,
    {
      method: 'POST',
      headers: getKsefEnvironmentHeaders(environment),
      body: body ? JSON.stringify(body) : undefined,
    },
  );
}

export async function revertToDraft(
  companyId: string,
  invoiceId: string,
  environment: KsefEnvironment,
): Promise<InvoiceDetail> {
  return clientFetch<InvoiceDetail>(
    `/companies/${companyId}/invoices/${invoiceId}/revert-to-draft`,
    { method: 'POST', headers: getKsefEnvironmentHeaders(environment) },
  );
}

export async function recordPayment(
  companyId: string,
  invoiceId: string,
  amount: string,
  environment: KsefEnvironment,
  receivedAt?: string,
): Promise<InvoiceDetail> {
  return clientFetch<InvoiceDetail>(
    `/companies/${companyId}/invoices/${invoiceId}/payment`,
    {
      method: 'POST',
      headers: getKsefEnvironmentHeaders(environment),
      body: JSON.stringify({ amount, ...(receivedAt ? { receivedAt } : {}) } satisfies RecordPaymentBody)
    },
  );
}

export function pdfUrl(companyId: string, invoiceId: string, environment: KsefEnvironment): string {
  return `${API_BASE}/companies/${companyId}/invoices/${invoiceId}/pdf?environment=${environment}`;
}

export async function createInvite(
  companyId: string,
  body: CreateInviteBody,
): Promise<CreatedInvite> {
  return clientFetch(`/companies/${companyId}/invites`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateMemberRole(
  companyId: string,
  userId: string,
  role: MemberRole,
): Promise<Member> {
  return clientFetch(`/companies/${companyId}/members/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export async function removeMember(companyId: string, userId: string): Promise<void> {
  await clientFetch(`/companies/${companyId}/members/${userId}`, { method: 'DELETE' });
}

export async function updateCompanyBackupPolicy(
  companyId: string,
  body: {
    automaticOnInvoiceIssued?: boolean;
    scheduleMode?: CompanyBackupScheduleMode;
    scheduleHour?: number | null;
    scheduleMinute?: number | null;
    scheduleDayOfWeek?: number | null;
    scheduleTimezone?: string;
  },
): Promise<CompanyBackupSettings> {
  return clientFetch<CompanyBackupSettings>(`/companies/${companyId}/backup-policy`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function runCompanyBackupPolicy(companyId: string): Promise<CompanyBackupRunResult> {
  return clientFetch<CompanyBackupRunResult>(`/companies/${companyId}/backup-policy/run`, {
    method: 'POST',
  });
}

// ── Service templates ────────────────────────────────────────────────────────

export async function createServiceTemplate(
  companyId: string,
  body: CreateServiceTemplateBody,
): Promise<ServiceTemplate> {
  return clientFetch<ServiceTemplate>(`/companies/${companyId}/service-templates`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateServiceTemplate(
  companyId: string,
  templateId: string,
  body: UpdateServiceTemplateBody,
): Promise<ServiceTemplate> {
  return clientFetch<ServiceTemplate>(`/companies/${companyId}/service-templates/${templateId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function deleteServiceTemplate(companyId: string, templateId: string): Promise<void> {
  await clientFetch(`/companies/${companyId}/service-templates/${templateId}`, { method: 'DELETE' });
}

// ── Contractor service rates ──────────────────────────────────────────────────

export async function upsertContractorServiceRate(
  companyId: string,
  contractorId: string,
  body: CreateContractorServiceRateBody,
): Promise<ContractorServiceRate> {
  return clientFetch<ContractorServiceRate>(`/companies/${companyId}/contractors/${contractorId}/service-rates`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateContractorServiceRate(
  companyId: string,
  contractorId: string,
  rateId: string,
  body: UpdateContractorServiceRateBody,
): Promise<ContractorServiceRate> {
  return clientFetch<ContractorServiceRate>(`/companies/${companyId}/contractors/${contractorId}/service-rates/${rateId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function deleteContractorServiceRate(
  companyId: string,
  contractorId: string,
  rateId: string,
): Promise<void> {
  await clientFetch(`/companies/${companyId}/contractors/${contractorId}/service-rates/${rateId}`, { method: 'DELETE' });
}

export async function createContractor(
  companyId: string,
  body: CreateContractorBody,
): Promise<Contractor> {
  return clientFetch(`/companies/${companyId}/contractors`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function checkKsefStatus(
  companyId: string,
  invoiceId: string,
  environment: KsefEnvironment,
): Promise<KsefStatusResponse> {
  return clientFetch<KsefStatusResponse>(
    `/companies/${companyId}/invoices/${invoiceId}/ksef-status`,
    { headers: getKsefEnvironmentHeaders(environment) },
  );
}

export async function syncIncomingFromKsef(
  companyId: string,
  dateFrom: string,
  dateTo: string,
  environment: KsefEnvironment,
): Promise<KsefIncomingSyncResult> {
  return clientFetch<KsefIncomingSyncResult>(
    `/companies/${companyId}/incoming/ksef-sync`,
    {
      method: 'POST',
      headers: getKsefEnvironmentHeaders(environment),
      body: JSON.stringify({ dateFrom, dateTo } satisfies KsefIncomingSyncBody),
    },
  );
}

export async function getContractorSummary(
  companyId: string,
  contractorId: string,
  environment: KsefEnvironment,
  year?: number,
): Promise<ContractorSummary> {
  const params = year ? `?${new URLSearchParams({ year: String(year) }).toString()}` : '';
  return clientFetch<ContractorSummary>(`/companies/${companyId}/contractors/${contractorId}/summary${params}`, {
    headers: getKsefEnvironmentHeaders(environment),
  });
}

// ─── Household (personal mode) mutations ────────────────────────────────────
// Routes live under apps/api/src/routes/household/* — see lib/api.ts for the
// matching note on the read-side helpers.

export async function createHousehold(body: CreateHouseholdBody): Promise<Household> {
  return clientFetch<Household>('/households', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function createHouseholdAccount(
  householdId: string,
  body: CreateHouseholdAccountBody,
): Promise<HouseholdAccount> {
  return clientFetch<HouseholdAccount>(`/households/${householdId}/accounts`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function previewHouseholdStatement(
  householdId: string,
  formData: FormData,
  signal: AbortSignal,
): Promise<StatementPreview | StatementPreviewHeaders> {
  return clientFetch<StatementPreview | StatementPreviewHeaders>(`/households/${householdId}/statement-imports/preview`, {
    method: 'POST',
    body: formData,
    signal,
  });
}

export async function confirmHouseholdStatement(
  householdId: string,
  body: ConfirmStatementImportBody,
): Promise<StatementImportReceipt> {
  return clientFetch<StatementImportReceipt>(`/households/${householdId}/statement-imports/confirm`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function createHouseholdTransaction(
  householdId: string,
  body: CreateHouseholdTransactionBody,
): Promise<HouseholdTransaction> {
  return clientFetch<HouseholdTransaction>(`/households/${householdId}/transactions`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateHouseholdTransaction(
  householdId: string,
  transactionId: string,
  body: UpdateHouseholdTransactionBody,
): Promise<HouseholdTransaction> {
  return clientFetch<HouseholdTransaction>(`/households/${householdId}/transactions/${transactionId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function deleteHouseholdTransaction(householdId: string, transactionId: string): Promise<void> {
  await clientFetch(`/households/${householdId}/transactions/${transactionId}`, { method: 'DELETE' });
}

/**
 * Matches POST /households/:id/transfers' actual body (see
 * transactions.routes.ts's createTransferBodySchema) — returns the two
 * linked transaction rows the backend creates (source leg, destination leg).
 */
export async function createHouseholdTransfer(
  householdId: string,
  body: CreateHouseholdTransferBody,
): Promise<HouseholdTransfer> {
  return clientFetch<HouseholdTransfer>(`/households/${householdId}/transfers`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function createCommitment(householdId: string, body: CreateCommitmentBody): Promise<Commitment> {
  return clientFetch<Commitment>(`/households/${householdId}/commitments`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateCommitment(
  householdId: string,
  commitmentId: string,
  body: UpdateCommitmentBody,
): Promise<Commitment> {
  return clientFetch<Commitment>(`/households/${householdId}/commitments/${commitmentId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function createHouseholdGoal(householdId: string, body: CreateHouseholdGoalBody): Promise<HouseholdGoal> {
  return clientFetch<HouseholdGoal>(`/households/${householdId}/goals`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateHouseholdGoal(
  householdId: string,
  goalId: string,
  body: UpdateHouseholdGoalBody,
): Promise<HouseholdGoalDetail> {
  return clientFetch<HouseholdGoalDetail>(`/households/${householdId}/goals/${goalId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function createHouseholdGoalMovement(
  householdId: string,
  goalId: string,
  body: CreateHouseholdGoalMovementBody,
): Promise<HouseholdGoalMovementResult<HouseholdTransaction>> {
  return clientFetch<HouseholdGoalMovementResult<HouseholdTransaction>>(`/households/${householdId}/goals/${goalId}/transfers`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function createHouseholdGoalAutomationRule(
  householdId: string,
  goalId: string,
  body: CreateHouseholdGoalAutomationRuleBody,
): Promise<HouseholdGoalAutomationRule> {
  return clientFetch<HouseholdGoalAutomationRule>(`/households/${householdId}/goals/${goalId}/automation-rules`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateHouseholdGoalAutomationRule(
  householdId: string,
  goalId: string,
  ruleId: string,
  body: UpdateHouseholdGoalAutomationRuleBody,
): Promise<HouseholdGoalAutomationRule> {
  return clientFetch<HouseholdGoalAutomationRule>(`/households/${householdId}/goals/${goalId}/automation-rules/${ruleId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function createHouseholdInvestmentPosition(
  householdId: string,
  body: CreateHouseholdInvestmentPositionBody,
): Promise<HouseholdInvestmentPosition> {
  return clientFetch<HouseholdInvestmentPosition>(`/households/${householdId}/investments`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateHouseholdInvestmentPosition(
  householdId: string,
  positionId: string,
  body: UpdateHouseholdInvestmentPositionBody,
): Promise<HouseholdInvestmentPosition> {
  return clientFetch<HouseholdInvestmentPosition>(`/households/${householdId}/investments/${positionId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function createHouseholdInvestmentTransaction(
  householdId: string,
  positionId: string,
  body: CreateHouseholdInvestmentTransactionBody,
): Promise<HouseholdInvestmentTransactionResult> {
  return clientFetch<HouseholdInvestmentTransactionResult>(`/households/${householdId}/investments/${positionId}/transactions`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function voidHouseholdInvestmentTransaction(
  householdId: string,
  positionId: string,
  transactionId: string,
): Promise<HouseholdInvestmentTransactionResult> {
  return clientFetch<HouseholdInvestmentTransactionResult>(`/households/${householdId}/investments/${positionId}/transactions/${transactionId}/void`, {
    method: 'POST',
  });
}

export function buildHouseholdReportExportPath(
  householdId: string,
  from: string,
  to: string,
  format: 'csv' | 'pdf',
): string {
  return `/households/${encodeURIComponent(householdId)}/reports/export?${buildHouseholdReportExportQuery(from, to, format)}`;
}

export async function downloadHouseholdReport(
  householdId: string,
  from: string,
  to: string,
  format: 'csv' | 'pdf',
): Promise<Blob> {
  const path = buildHouseholdReportExportPath(householdId, from, to, format);
  const response = await fetch(`${API_BASE}${path}`, { credentials: 'include' });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let code: string | undefined;
    try {
      const parsed: unknown = JSON.parse(body);
      if (typeof parsed === 'object' && parsed !== null && 'code' in parsed && typeof parsed.code === 'string') code = parsed.code;
    } catch {
      // Export errors are intentionally mapped to safe messages below.
    }
    throw new ApiClientError(householdReportErrorMessage(response.status, code), response.status, code);
  }
  return response.blob();
}

export async function deleteHouseholdGoalAutomationRule(householdId: string, goalId: string, ruleId: string): Promise<void> {
  await clientFetch<void>(`/households/${householdId}/goals/${goalId}/automation-rules/${ruleId}`, { method: 'DELETE' });
}

export async function updateContractor(
  companyId: string,
  contractorId: string,
  body: UpdateContractorBody,
): Promise<Contractor> {
  return clientFetch(`/companies/${companyId}/contractors/${contractorId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}
