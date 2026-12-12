export type InvoiceStatus =
  | 'DRAFT'
  | 'ISSUING'
  | 'ISSUED'
  | 'CANCELLED';

export type CompanyKsefEnvironment = 'TEST' | 'PRODUCTION';

export type KsefStatus = 'not_submitted' | 'pending' | 'accepted' | 'rejected';

export type InvoiceCorrectionMode = 'CANCELLATION' | 'FORMAL';

export type PaymentMethod = 'BANK_TRANSFER' | 'CASH' | 'CARD' | 'OTHER';

export type VatRate = '23' | '8' | '5' | '0' | 'zw' | 'np' | 'oo';

export interface Company {
  id: string;
  name: string;
  nip: string;
  addressLine1: string;
  addressLine2: string | null;
  email: string | null;
  phone: string | null;
  bankName: string | null;
  bankAccount: string | null;
  vatStatus: string;
  ksefEnv: CompanyKsefEnvironment;
  invoiceNumberPattern: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface CompanyLookupResult {
  name: string;
  nip: string;
  addressLine1: string;
  addressLine2: string | null;
  vatStatus: 'ACTIVE' | 'EXEMPT' | 'NO_VAT';
  checkedAt: string;
  requestId: string | null;
}

export interface Contractor {
  id: string;
  companyId: string;
  name: string;
  nip: string | null;
  pesel: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  countryCode: string;
  email: string | null;
  phone: string | null;
  bankAccount: string | null;
  notes: string | null;
  isActive: boolean;
  turnover: string;
  turnoverYear: number;
  createdAt: string;
  updatedAt: string;
}

export interface ContractorSummaryDocument {
  id: string;
  invoiceNumber: string | null;
  invoiceType: 'VAT' | 'KOR' | 'ZAL' | 'ROZ' | 'UPR';
  issueDate: string;
  totalGross: string;
}

export interface ContractorSummary {
  contractorId: string;
  year: number;
  turnover: string;
  paidThisYear: string;
  outstanding: string;
  recentDocuments: ContractorSummaryDocument[];
}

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

export interface CreateCompanyBody {
  name: string;
  nip: string;
  addressLine1: string;
  addressLine2?: string;
  email?: string;
  phone?: string;
  bankName?: string;
  bankAccount?: string;
  vatStatus?: 'ACTIVE' | 'EXEMPT' | 'NO_VAT';
  ksefEnv?: CompanyKsefEnvironment;
}

export interface CompanyKsefCredentialStatus {
  environment: CompanyKsefEnvironment;
  hasToken: boolean;
}

export interface CompanyKsefSettings {
  defaultEnvironment: CompanyKsefEnvironment;
  credentials: CompanyKsefCredentialStatus[];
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

export interface ServiceTemplate {
  id: string;
  companyId: string;
  name: string;
  unit: string;
  vatRate: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ContractorServiceRate {
  id: string;
  contractorId: string;
  serviceTemplateId: string;
  unitNetPrice: string;
  currency: string;
  createdAt: string;
  updatedAt: string;
  serviceTemplate: {
    id: string;
    name: string;
    unit: string;
    vatRate: string;
    description: string | null;
  };
}

export interface BackupRunStatus {
  provider: string;
  status: string;
  filesCount: number;
  bytesTotal: string;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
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

export type MemberRole = 'ADMIN' | 'ACCOUNTANT' | 'VIEWER';

export interface Member {
  userId: string;
  role: MemberRole;
  createdAt: string;
  user: { id: string; email: string; name: string | null; avatarUrl: string | null };
}

export interface Invite {
  id: string;
  email: string;
  role: MemberRole;
  expiresAt: string;
  createdAt: string;
}

// ── Household (personal mode) ────────────────────────────────────────────────
// Shapes mirror services/household's Phase 1 API responses, per the personal-mode
// implementation plan's Domain Model section. Backend routes are being built in
// parallel — confirm these against the actual /households/* responses once live.

export type HouseholdRole = 'OWNER' | 'MEMBER';

export interface HouseholdSummary {
  id: string;
  role: HouseholdRole;
  name: string;
}

export type HouseholdAccountType = 'CURRENT' | 'SAVINGS' | 'CREDIT_CARD' | 'CASH';
export type HouseholdAccountVisibility = 'SHARED' | 'PRIVATE';

export interface HouseholdAccount {
  id: string;
  householdId: string;
  name: string;
  type: HouseholdAccountType;
  accountNumberMask: string | null;
  visibility: HouseholdAccountVisibility;
  ownerUserId: string | null;
  openingBalance: string;
  balance: string;
  creditLimit: string | null;
  statementDay: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface HouseholdCategory {
  id: string;
  householdId: string;
  name: string;
  parentCategoryId: string | null;
}

export type HouseholdTransactionCategorizationSource = 'MANUAL' | 'RULE' | 'IMPORT';

export interface HouseholdTransaction {
  id: string;
  householdId: string;
  accountId: string;
  categoryId: string | null;
  payee: string;
  payerUserId: string | null;
  bankDescription: string | null;
  amount: string;
  date: string;
  tag: string | null;
  note: string | null;
  isRecurring: boolean;
  commitmentId: string | null;
  goalMovementId: string | null;
  categorizationSource: HouseholdTransactionCategorizationSource;
  importBatchId: string | null;
  transferGroupId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type HouseholdGoalKind = 'ONE_OFF' | 'ONGOING' | 'NO_CEILING';
export type HouseholdGoalStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
export type HouseholdGoalMovementSource = 'MANUAL' | 'AUTOMATION' | 'ROUND_UP';
export type HouseholdGoalAutomationRuleType = 'FIXED_ON_DAY' | 'PERCENT_OF_INCOME_OVER_THRESHOLD' | 'ROUND_UP';

export interface HouseholdGoalAutomationRule {
  id: string;
  householdId: string;
  goalId: string;
  ruleType: HouseholdGoalAutomationRuleType;
  automationIdentity: string;
  fundingAccountId: string;
  triggerAccountId: string | null;
  createdByUserId: string;
  startsOn: string;
  isActive: boolean;
  fixedAmount: string | null;
  dayOfMonth: number | null;
  percentage: string | null;
  incomeThreshold: string | null;
  roundUpToAmount: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HouseholdGoal {
  id: string;
  householdId: string;
  accountId: string;
  name: string;
  description: string | null;
  kind: HouseholdGoalKind;
  status: HouseholdGoalStatus;
  targetAmount: string | null;
  currentAmount: string;
  targetDate: string | null;
  monthlyAmount: string | null;
  accountBalance: string;
  activeRules: HouseholdGoalAutomationRule[];
  createdAt: string;
  updatedAt: string;
}

export interface HouseholdGoalMovement {
  id: string;
  householdId: string;
  goalId: string;
  amount: string;
  source: HouseholdGoalMovementSource;
  effectiveDate: string;
  note: string | null;
  createdByUserId: string | null;
  automationRuleId: string | null;
  sourceTransactionId: string | null;
  transferGroupId: string;
  idempotencyKey: string;
  calculationWindowStart: string | null;
  calculationWindowEnd: string | null;
  balanceAfter: string;
  createdAt: string;
}

export interface HouseholdGoalDetail {
  goal: HouseholdGoal;
  movements: HouseholdGoalMovement[];
  totals: { added: string; withdrawn: string };
}

export interface HouseholdGoalOverviewItem {
  goal: HouseholdGoal;
  monthlyDemand: string;
  allocation: string;
  shortfall: string;
  forecastDate: string | null;
  forecastBasis: 'FIXED_RULES_ONLY' | 'NONE';
  hasVariableRules: boolean;
}

export interface HouseholdGoalsOverview {
  goals: HouseholdGoalOverviewItem[];
  averageMonthlySurplus: string;
  availableForGoals: string;
  scheduledMonthlyDemand: string;
  fixedAutomationMonthlyDemand: string;
  forecastBasis: 'FIXED_RULES_ONLY' | 'NONE';
  hasVariableRules: boolean;
  lookbackMonths: string[];
}

export interface CreateHouseholdGoalBody {
  accountId: string;
  name: string;
  description?: string;
  kind: HouseholdGoalKind;
  targetAmount?: string;
  targetDate?: string;
  monthlyAmount?: string;
}

export interface UpdateHouseholdGoalBody {
  accountId?: string;
  name?: string;
  description?: string | null;
  kind?: HouseholdGoalKind;
  targetAmount?: string | null;
  targetDate?: string | null;
  monthlyAmount?: string | null;
  status?: HouseholdGoalStatus;
}

export interface CreateHouseholdGoalMovementBody {
  accountId: string;
  direction: 'ADD' | 'WITHDRAW';
  amount: string;
  effectiveDate: string;
  operationId: string;
  note?: string;
}

export interface HouseholdGoalMovementResult {
  movement: HouseholdGoalMovement;
  sourceTransaction: HouseholdTransaction;
  goalTransaction: HouseholdTransaction;
  replayed: boolean;
}

export interface CreateHouseholdGoalAutomationRuleBody {
  ruleType: HouseholdGoalAutomationRuleType;
  automationIdentity?: string;
  fundingAccountId: string;
  triggerAccountId?: string;
  startsOn: string;
  isActive?: boolean;
  fixedAmount?: string;
  dayOfMonth?: number;
  percentage?: string;
  incomeThreshold?: string;
  roundUpToAmount?: string;
}

export interface UpdateHouseholdGoalAutomationRuleBody {
  fundingAccountId?: string;
  triggerAccountId?: string | null;
  startsOn?: string;
  isActive?: boolean;
  fixedAmount?: string | null;
  dayOfMonth?: number | null;
  percentage?: string | null;
  incomeThreshold?: string | null;
  roundUpToAmount?: string | null;
}

export interface CreateHouseholdTransactionBody {
  accountId: string;
  categoryId?: string;
  payee: string;
  payerUserId?: string;
  amount: string;
  date: string;
  tag?: string;
  note?: string;
  isRecurring?: boolean;
}

export interface UpdateHouseholdTransactionBody {
  payee: string;
  categoryId: string | null;
  tag: string | null;
  note: string | null;
  date: string;
}

export interface CreateHouseholdTransferBody {
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  date: string;
  payee?: string;
  note?: string;
}

export type CommitmentType = 'INSURANCE' | 'LOAN' | 'SUBSCRIPTION' | 'UTILITY' | 'OTHER';
export type CommitmentBillingFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
export type CommitmentStatus = 'ACTIVE' | 'PAUSED' | 'CANCELLED';

export interface CommitmentCoverBreakdownEntry {
  label: string;
  amount: string;
}

export interface Commitment {
  id: string;
  householdId: string;
  accountId: string;
  type: CommitmentType;
  name: string;
  amount: string;
  billingFrequency: CommitmentBillingFrequency;
  nextDueDate: string;
  status: CommitmentStatus;
  provider: string | null;
  policyNumber: string | null;
  insuredObject: string | null;
  sumInsured: string | null;
  coverBreakdown: CommitmentCoverBreakdownEntry[] | null;
  principal: string | null;
  outstandingBalance: string | null;
  interestRate: string | null;
  termMonths: number | null;
  isAutomatic: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCommitmentBody {
  accountId: string;
  type: CommitmentType;
  name: string;
  amount: string;
  billingFrequency: CommitmentBillingFrequency;
  nextDueDate: string;
  provider?: string;
  policyNumber?: string;
  insuredObject?: string;
  sumInsured?: string;
  principal?: string;
  outstandingBalance?: string;
  interestRate?: string;
  termMonths?: number;
  isAutomatic?: boolean;
}

export interface UpdateCommitmentBody {
  name?: string;
  amount?: string;
  billingFrequency?: CommitmentBillingFrequency;
  nextDueDate?: string;
  status?: CommitmentStatus;
  outstandingBalance?: string;
  isAutomatic?: boolean;
}

export interface BudgetEnvelope {
  id: string;
  householdId: string;
  categoryId: string;
  categoryName: string;
  monthlyLimit: string;
  spent: string;
  remaining: string;
  createdAt: string;
  updatedAt: string;
}

export interface HouseholdDashboard {
  safeToSpend: string;
  moneyIn: string;
  moneyOut: string;
  netWorth: string;
  netWorthChangePercent: string;
  savingsRatePercent: string;
  savingsAmountThisMonth: string;
  accounts: HouseholdAccount[];
  envelopes: BudgetEnvelope[];
  upcomingCommitments: Array<{ id: string; name: string; type: string; amount: string; nextDueDate: string; daysUntilDue: number }>;
  monthlyInOut: Array<{ month: string; income: string; expense: string }>;
}

export type HouseholdInvestmentWrapper = 'TAXABLE' | 'IKE' | 'IKZE';
export type HouseholdInvestmentVisibility = 'SHARED' | 'PRIVATE';
export type HouseholdInvestmentTransactionType = 'BUY' | 'SELL' | 'VALUATION_UPDATE' | 'CONTRIBUTION';

export interface HouseholdInvestmentPosition {
  id: string;
  householdId: string;
  ownerUserId: string;
  wrapper: HouseholdInvestmentWrapper;
  visibility: HouseholdInvestmentVisibility;
  instrument: string;
  units: string;
  costBasis: string;
  currentValue: string | null;
  targetAllocationPercent: string | null;
  lastValuedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HouseholdInvestmentPortfolioPosition {
  position: HouseholdInvestmentPosition;
  currentAllocationPercent: string | null;
  driftPercent: string | null;
}

export interface HouseholdInvestmentPortfolio {
  positions: HouseholdInvestmentPortfolioPosition[];
  totalCurrentValue: string;
  valuedCurrentValue: string;
  missingValuationCount: number;
  dataQuality: 'COMPLETE' | 'PARTIAL';
  targetAllocation: {
    status: 'COMPLETE' | 'INCOMPLETE' | 'NONE';
    totalPercent: string;
  };
}

export interface HouseholdInvestmentTransaction {
  id: string;
  householdId: string;
  positionId: string;
  type: HouseholdInvestmentTransactionType;
  units: string | null;
  amount: string;
  date: string;
  operationId: string;
  voidedAt: string | null;
  voidedByUserId: string | null;
  createdAt: string;
}

export interface HouseholdInvestmentTransactionResult {
  transaction: HouseholdInvestmentTransaction;
  position: HouseholdInvestmentPosition;
  replayed: boolean;
}

export interface HouseholdInvestmentValueHistoryPoint {
  transactionId: string;
  positionId: string;
  instrument: string;
  wrapper: HouseholdInvestmentWrapper;
  date: string;
  value: string;
}

export interface HouseholdInvestmentValueHistory {
  data: HouseholdInvestmentValueHistoryPoint[];
  from: string | null;
  to: string | null;
  missingValuationPositionIds: string[];
}

export interface HouseholdInvestmentContributionRecord {
  transaction: HouseholdInvestmentTransaction;
  positionId: string;
  instrument: string;
  wrapper: HouseholdInvestmentWrapper;
}

export interface HouseholdInvestmentContributions {
  data: HouseholdInvestmentContributionRecord[];
  totalContribution: string;
  ikzeContribution: string;
  year: number | null;
  annualLimit: string | null;
  annualLimitSource: string | null;
  annualLimitConfirmation: 'USER_CONFIRMED' | null;
  ikzeHeadroom: string | null;
}

export interface CreateHouseholdInvestmentPositionBody {
  wrapper: HouseholdInvestmentWrapper;
  instrument: string;
  visibility?: HouseholdInvestmentVisibility;
  targetAllocationPercent?: string | null;
}

export interface UpdateHouseholdInvestmentPositionBody {
  wrapper?: HouseholdInvestmentWrapper;
  instrument?: string;
  visibility?: HouseholdInvestmentVisibility;
  targetAllocationPercent?: string | null;
  archive?: boolean;
}

export interface CreateHouseholdInvestmentTransactionBody {
  type: HouseholdInvestmentTransactionType;
  units?: string;
  amount: string;
  date: string;
  operationId: string;
}

export type HouseholdReportExportFormat = 'csv' | 'pdf';

export interface HouseholdReportSummary {
  from: string;
  to: string;
  cashFlow: {
    income: string;
    spending: string;
    surplus: string;
    categories: Array<{
      categoryId: string | null;
      categoryName: string;
      income: string;
      spending: string;
    }>;
  };
  categoryComparison: {
    basis: 'EQUIVALENT_PRIOR_YEAR';
    from: string;
    to: string;
    categories: Array<{
      categoryName: string;
      currentIncome: string;
      priorIncome: string;
      incomeDelta: string;
      currentSpending: string;
      priorSpending: string;
      spendingDelta: string;
    }>;
  };
  netWorth: {
    total: string;
    accounts: Array<{
      accountId: string;
      name: string;
      value: string;
      openingBalanceBoundary: string;
      completeness: 'COMPLETE' | 'PARTIAL';
    }>;
    investments: Array<{
      positionId: string;
      instrument: string;
      wrapper: string;
      value: string | null;
      valuationDate: string | null;
      completeness: 'COMPLETE' | 'PARTIAL';
    }>;
    components: { accounts: string; investments: string };
  };
  dataQuality: {
    status: 'COMPLETE' | 'PARTIAL';
    visibleOnly: boolean;
    missingInvestmentValuationCount: number;
    accountOpeningBalanceBoundary: string | null;
    notes: string[];
  };
}

export interface HouseholdTaxReturnEvidence {
  kind: 'IKZE_CONTRIBUTION';
  positionId: string;
  instrument: string;
  date: string;
  amount: string;
}

export interface HouseholdTaxReturnReport {
  from: string;
  to: string;
  ikzeContributions: HouseholdTaxReturnEvidence[];
  totalIkzeContributions: string;
  calculations: { annualLimit: null; ikzeHeadroom: null; taxLiability: null };
  informationalOnly: true;
  notice: string;
}

export interface HouseholdMember {
  userId: string;
  role: HouseholdRole;
  displayName: string | null;
  userEmail: string;
}

export type StatementImportStatus =
  | 'INVALID'
  | 'ALREADY_IN_LEDGER'
  | 'MATCHES_COMMITMENT'
  | 'RULE'
  | 'NEW'
  | 'NEEDS_CATEGORY';

export type StatementColumnField = 'date' | 'amount' | 'payee' | 'description' | 'currency';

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

export interface StatementPreviewRow {
  index: number;
  date: string;
  amount: string;
  payee: string;
  bankDescription: string | null;
  status: StatementImportStatus;
  suggestedCategoryId: string | null;
  matchedCommitmentName: string | null;
  matchedCategoryId: string | null;
}

export interface StatementPreview {
  importId: string;
  currency: string;
  accountBalance: string;
  reconciliation: { openingBalance: string; closingBalance: string } | null;
  rows: StatementPreviewRow[];
}

export interface StatementPreviewHeaders {
  headers: string[];
  suggestedMapping: Partial<Record<StatementColumnField, number>>;
}

export interface StatementImportReceipt {
  importBatchId: string;
  createdCount: number;
  accountBalance: string;
  /** The fields below are absent from the replay of a receipt confirmed before the redesign. */
  linkedCount?: number;
  skippedCount?: number;
  uncategorizedCount?: number;
  periodStart?: string;
  periodEnd?: string;
}

export interface RecentStatementImport {
  importId: string;
  accountId: string;
  confirmedAt: string;
  periodStart: string;
  periodEnd: string;
  rowCount: number;
  createdCount: number;
  linkedCount: number;
  uncategorizedCount: number;
}

export interface ConfirmStatementImportBody {
  importId: string;
  selection: number[];
  assignments?: Array<{ index: number; categoryId: string | null }>;
}
