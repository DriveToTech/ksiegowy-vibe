// Contracts for the /companies/:id/backup endpoints (Google Drive and platform PostgreSQL backups).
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
