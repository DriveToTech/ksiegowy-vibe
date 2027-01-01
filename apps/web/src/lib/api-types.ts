import type { z } from 'zod';
import type { AuthMeResponse } from '@ksiegowy/types/auth';
import type { CompanyKsefEnvironment } from '@ksiegowy/types/company';
import type { householdGoalMovementResultSchema } from '@ksiegowy/types/household-goal';
import type { householdTransactionSchema } from '@ksiegowy/types/household-ledger';

export type InvoiceStatus =
  | 'DRAFT'
  | 'ISSUING'
  | 'ISSUED'
  | 'CANCELLED';

export type KsefStatus = 'not_submitted' | 'pending' | 'accepted' | 'rejected';

export type InvoiceCorrectionMode = 'CANCELLATION' | 'FORMAL';

export type PaymentMethod = 'BANK_TRANSFER' | 'CASH' | 'CARD' | 'OTHER';

export type VatRate = '23' | '8' | '5' | '0' | 'zw' | 'np' | 'oo';

export type { AuthUser } from '@ksiegowy/types/auth';
export type {
  Company,
  CompanyKsefCredentialStatus,
  CompanyKsefEnvironment,
  CompanyKsefSettings,
  CompanyLookupResult,
  CreateCompanyBody,
} from '@ksiegowy/types/company';
export type {
  Contractor,
  ContractorSummary,
  ContractorSummaryDocument,
  ContractorWithTurnover,
} from '@ksiegowy/types/contractor';
export type { ContractorServiceRate, ServiceTemplate } from '@ksiegowy/types/service-template';
export type { Invite, Member, MemberRole } from '@ksiegowy/types/member';

export interface InvoiceLine {
  id: string;
  position: number;
  name: string;
  unit: string | null;
  quantity: string;
  unitNetPrice: string;
  vatRate: VatRate;
  netValue: string;
  vatValue: string;
  grossValue: string;
}

export interface VatBreakdownEntry {
  id: string;
  vatRate: string;
  netAmount: string;
  vatAmount: string;
}

export interface InvoiceSummary {
  id: string;
  companyId: string;
  environment: CompanyKsefEnvironment;
  contractorId: string | null;
  invoiceNumber: string | null;
  status: InvoiceStatus;
  invoiceType: string;
  issueDate: string;
  totalNet: string;
  totalVat: string;
  totalGross: string;
  currency: string;
  ksefStatus: KsefStatus;
  issuedAt: string | null;
  createdAt: string;
  updatedAt: string;
  contractor?: { id: string; name: string; nip: string | null } | null;
}

export interface InvoiceListResponse {
  data: InvoiceSummary[];
  total: number;
  totalGross: string;
  page: number;
  limit: number;
}

export interface DashboardSummary {
  environment: CompanyKsefEnvironment;
  totalInvoices: number;
  contractorCount: number;
  ksefCounts: {
    accepted: number;
    pending: number;
    rejected: number;
    notSubmitted: number;
  };
  salesByMonth: Array<{
    year: number;
    month: number;
    gross: string;
    vat: string;
    invoiceCount: number;
  }>;
  currentMonth: {
    gross: string;
    vat: string;
    invoiceCount: number;
  };
  attention: {
    rejected: number;
    notSubmitted: number;
    incoming: number;
  };
  recentInvoices: InvoiceSummary[];
}

export interface InvoiceDetail {
  id: string;
  companyId: string;
  environment: CompanyKsefEnvironment;
  contractorId: string | null;
  invoiceNumber: string | null;
  status: InvoiceStatus;
  invoiceType: string;
  issueDate: string;
  saleDate: string | null;
  placeOfIssue: string;
  sellerName: string | null;
  sellerNip: string | null;
  buyerName: string | null;
  buyerNip: string | null;
  totalNet: string;
  totalVat: string;
  totalGross: string;
  paymentReceived: string;
  paymentMethod: PaymentMethod;
  paymentDueDate: string | null;
  currency: string;
  notes: string | null;
  correctedInvoiceNumber: string | null;
  correctionMode: InvoiceCorrectionMode | null;
  correctionReason: string | null;
  correctionImpactType: string | null;
  correctedInvoice: { id: string; invoiceNumber: string | null; issueDate: string; ksefReference: string | null } | null;
  ksefStatus: KsefStatus;
  ksefReference: string | null;
  issuedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lines: InvoiceLine[];
  vatBreakdown: VatBreakdownEntry[];
}

export interface CreateDraftBody {
  contractorId?: string;
  issueDate: string;
  saleDate?: string;
  paymentDueDate?: string;
  paymentMethod?: PaymentMethod;
  currency?: string;
  notes?: string;
  lines: Array<{
    position?: number;
    name: string;
    unit?: string;
    quantity: string;
    unitNetPrice: string;
    vatRate: VatRate;
  }>;
}

export interface KsefSubmitResponse {
  referenceNumber: string;
  submissionId: string;
  ksefReference?: string;
}

export type IncomingInvoiceStatus =
  | 'UPLOADED'
  | 'OCR_PROCESSING'
  | 'OCR_DONE'
  | 'OCR_FAILED'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'KSEF_SYNCED';

export interface KsefIncomingSyncResult {
  syncId: string;
  created: number;
  linked: number;
  skipped: number;
}

export interface IncomingInvoiceSummary {
  id: string;
  companyId: string;
  environment: CompanyKsefEnvironment;
  contractorId: string | null;
  status: IncomingInvoiceStatus;
  sellerName: string | null;
  sellerNip: string | null;
  invoiceNumber: string | null;
  issueDate: string | null;
  totalGross: string | null;
  currency: string | null;
  ocrError: string | null;
  ksefReference: string | null;
  ksefEnvironment: CompanyKsefEnvironment | null;
  createdAt: string;
  updatedAt: string;
  contractor: { id: string; name: string; nip: string | null } | null;
}

export interface IncomingInvoiceDetail extends Omit<IncomingInvoiceSummary, 'totalGross'> {
  sellerAddress: string | null;
  buyerName: string | null;
  buyerNip: string | null;
  saleDate: string | null;
  totalNet: string | null;
  totalVat: string | null;
  totalGross: string | null;
  paymentMethod: string | null;
  dueDate: string | null;
  bankAccount: string | null;
  notes: string | null;
  ocrConfidence: number | null;
  ocrModel: string | null;
  ksefReference: string | null;
  confirmedAt: string | null;
  fileRecords: Array<{
    id: string;
    type: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
  }>;
}

export type CompanyBackupScheduleMode = 'MANUAL' | 'DAILY' | 'WEEKLY';

export interface CompanyGoogleDriveBackupConnection {
  isConnected: boolean;
  requiresReauthorization: boolean;
  expiresAt: string | null;
  lastBackupAt: string | null;
}

export interface CompanyGoogleDriveBackupPolicy {
  provider: 'GOOGLE_DRIVE';
  automaticOnInvoiceIssued: boolean;
  scheduleMode: CompanyBackupScheduleMode;
  scheduleHour: number | null;
  scheduleMinute: number | null;
  scheduleDayOfWeek: number | null;
  scheduleTimezone: string;
  updatedAt: string;
}

export type PlatformPostgresqlBackupFreshnessStatus = 'FRESH' | 'STALE' | 'MISSING' | 'INCOMPLETE';

export type CompanyBackupOverallStatus = 'HEALTHY' | 'DEGRADED' | 'CRITICAL' | 'UNKNOWN';

export type CompanyBackupSeverity = 'INFO' | 'WARNING' | 'ERROR' | 'UNKNOWN';

export type PlatformPostgresqlBackupStatus = 'FRESH' | 'STALE' | 'MISSING' | 'INCOMPLETE' | 'UNAVAILABLE';

export type PlatformPostgresqlBackupReasonCode =
  | 'OK'
  | 'ARTIFACT_TOO_OLD'
  | 'ARTIFACT_NOT_FOUND'
  | 'ARTIFACT_SET_INCOMPLETE'
  | 'SOURCE_UNAVAILABLE';

export interface PlatformPostgresqlBackupFreshness {
  status: PlatformPostgresqlBackupFreshnessStatus;
  latestArtifactTimestamp: string | null;
  latestArtifactCreatedAt: string | null;
  latestArtifactAgeHours: number | null;
  maxAllowedAgeHours: number;
  checkedAt: string;
}

export interface CompanyBackupSettings {
  companyId: string;
  provider: 'GOOGLE_DRIVE';
  googleDrive: CompanyGoogleDriveBackupConnection;
  policy: CompanyGoogleDriveBackupPolicy;
  platformPostgresqlBackupFreshness: PlatformPostgresqlBackupFreshness;
}

export interface CompanyBackupRunResult {
  backupRunId: string;
  filesCount: number;
  bytesTotal: number;
  startedAt: string;
  finishedAt: string;
  triggerSource: string;
}

export type GoogleDriveConnectionStatus = 'CONNECTED' | 'DISCONNECTED' | 'REAUTHORIZATION_REQUIRED';

export type BackupErrorCode = 'REAUTHORIZATION_REQUIRED';

export interface CompanyBackupStatusReadModel {
  companyId: string;
  evaluatedAt: string;
  overallStatus: CompanyBackupOverallStatus;
  platformPostgresql: {
    status: PlatformPostgresqlBackupStatus;
    severity: CompanyBackupSeverity;
    isPlatformManaged: true;
    summary: string;
    latestArtifactTimestamp: string | null;
    latestArtifactCreatedAt: string | null;
    latestArtifactAgeHours: number | null;
    maxAllowedAgeHours: number;
    checkedAt: string;
    reasonCode: PlatformPostgresqlBackupReasonCode;
  };
  companyGoogleDrive: {
    connectionStatus: GoogleDriveConnectionStatus;
    lastBackupAt: string | null;
    isPolicyAutomationEnabled: boolean;
    summary: string;
  };
}

// ── Household (personal mode) ────────────────────────────────────────────────
// DTOs are shared with the API, see packages/types/src/household*.ts.

export type { HouseholdMember, HouseholdRole } from '@ksiegowy/types/household';
/** A household of the signed-in user, as GET /auth/me lists it. */
export type HouseholdSummary = AuthMeResponse['households'][number];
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
  HouseholdTransactionList,
  HouseholdTransfer,
  UpdateHouseholdTransactionBody,
} from '@ksiegowy/types/household-ledger';
export type {
  Commitment,
  CommitmentAmortizationScheduleEntry,
  CommitmentBillingFrequency,
  CommitmentCoverBreakdownEntry,
  CommitmentStatus,
  CommitmentType,
  CreateCommitmentBody,
  UpdateCommitmentBody,
} from '@ksiegowy/types/household-commitment';
export type {
  CreateHouseholdGoalAutomationRuleBody,
  CreateHouseholdGoalBody,
  CreateHouseholdGoalMovementBody,
  HouseholdGoal,
  HouseholdGoalAutomationRule,
  HouseholdGoalAutomationRuleType,
  HouseholdGoalDetail,
  HouseholdGoalKind,
  HouseholdGoalMovement,
  HouseholdGoalMovementPage,
  HouseholdGoalMovementSource,
  HouseholdGoalOverviewItem,
  HouseholdGoalsOverview,
  HouseholdGoalStatus,
  UpdateHouseholdGoalAutomationRuleBody,
  UpdateHouseholdGoalBody,
} from '@ksiegowy/types/household-goal';
export type HouseholdGoalMovementResult = z.infer<ReturnType<typeof householdGoalMovementResultSchema<typeof householdTransactionSchema>>>;
export type {
  CreateHouseholdInvestmentPositionBody,
  CreateHouseholdInvestmentTransactionBody,
  HouseholdInvestmentContributionRecord,
  HouseholdInvestmentContributions,
  HouseholdInvestmentPortfolio,
  HouseholdInvestmentPortfolioPosition,
  HouseholdInvestmentPosition,
  HouseholdInvestmentTransaction,
  HouseholdInvestmentTransactionResult,
  HouseholdInvestmentTransactionType,
  HouseholdInvestmentValueHistory,
  HouseholdInvestmentValueHistoryPoint,
  HouseholdInvestmentVisibility,
  HouseholdInvestmentWrapper,
  UpdateHouseholdInvestmentPositionBody,
} from '@ksiegowy/types/household-investment';
export type {
  HouseholdReportExportFormat,
  HouseholdReportSummary,
  HouseholdTaxReturnEvidence,
  HouseholdTaxReturnReport,
} from '@ksiegowy/types/household-report';
export type {
  ConfirmStatementImportBody,
  RecentStatementImport,
  StatementColumnField,
  StatementImportReceipt,
  StatementImportStatus,
  StatementPreview,
  StatementPreviewHeaders,
  StatementPreviewRow,
} from '@ksiegowy/types/household-statement-import';

/** Every error code the statement import endpoints can return (spec section 3.5), plus the rate limit. */
export const statementImportErrorCodes = [
  'INVALID_STATEMENT_REQUEST',
  'UNSUPPORTED_STATEMENT_TYPE',
  'INVALID_CSV',
  'INVALID_COLUMN_MAPPING',
  'CURRENCY_MISMATCH',
  'STATEMENT_ROW_COUNT',
  'INVALID_PDF',
  'PDF_ENCRYPTED',
  'PDF_PAGE_LIMIT',
  'PDF_NO_TEXT',
  'PDF_UNSUPPORTED_LAYOUT',
  'PDF_BALANCE_MISMATCH',
  'PDF_PROCESSING_LIMIT',
  'PDF_BUSY',
  'PDF_UNAVAILABLE',
  'FST_REQ_FILE_TOO_LARGE',
  'ACCOUNT_NOT_FOUND',
  'IMPORT_EXPIRED',
  'IMPORT_CONFLICT',
  'IMPORT_TIMEOUT',
  'NEW_DUPLICATES',
  'INVALID_SELECTION',
  'COMMITMENT_MATCH_STALE',
  'CATEGORY_NOT_FOUND',
  'STATEMENT_SESSION_LIMIT',
  'RATE_LIMITED',
] as const;

export type StatementImportErrorCode = (typeof statementImportErrorCodes)[number];
