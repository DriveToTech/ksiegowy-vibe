import cron from 'node-cron';
import type { PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import type { HouseholdDatabase } from '@ksiegowy/household-service';
import { deleteExpiredStatementImports, generateDueCommitmentTransactions, runGoalAutomations, runRenewalReminderSweep } from '@ksiegowy/household-service';
import { ICloudBackupProvider } from '../services/backup/icloud.js';
import { advisorGrantRetentionDays, advisorModelPreviewUsageRetentionDays } from '../services/advisor/advisor-contract.js';
import { retryOfflineQueue } from '../services/ksef-offline-queue.service.js';
import { exclusiveJobNames, runJobExclusively } from './exclusive-job-run.js';

/**
 * Schedules platform-managed iCloud backup and KSeF retry checks.
 * Each run is recorded in the BackupRun table.
 */
export function scheduleDailyBackup(
  prisma: PrismaClient,
  logger: FastifyBaseLogger,
  storageBase: string
): void {
  cron.schedule('0 2 * * *', () => {
    void runJobExclusively(prisma, logger, exclusiveJobNames.dailyBackup, () => runBackup(prisma, logger, storageBase));
  });

  logger.info('Daily backup cron scheduled at 02:00 AM');

  const encryptionKey = process.env['ENCRYPTION_KEY'] ?? '';
  cron.schedule('0 * * * *', () => {
    void runJobExclusively(prisma, logger, exclusiveJobNames.ksefOfflineQueueRetry, () => retryOfflineQueue(prisma, encryptionKey, logger));
  });

  logger.info('KSeF offline queue retry cron scheduled (hourly)');
  // Retention runs even when the advisor is disabled so stored history and grants are still purged.
  cron.schedule('15 * * * *', () => {
    void runJobExclusively(prisma, logger, exclusiveJobNames.advisorRetention, async () => {
      // Revoked and expired grants are kept for a bounded period so the interface can explain their state.
      const retentionStart = new Date(Date.now() - advisorGrantRetentionDays * 86_400_000);
      const usageRetentionDay = new Date(Date.now() - advisorModelPreviewUsageRetentionDays * 86_400_000).toISOString().slice(0, 10);
      await Promise.all([
        prisma.advisorConversation.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
        prisma.advisorConnectorGrant.deleteMany({ where: { OR: [{ revokedAt: { lte: retentionStart } }, { revokedAt: null, expiresAt: { lte: retentionStart } }] } }),
        prisma.advisorModelPreviewUsage.deleteMany({ where: { day: { lt: usageRetentionDay } } }),
      ]);
    });
  });
}

/**
 * Schedules the daily household jobs: idempotent recurring-transaction
 * generation from ACTIVE commitments, the renewal-reminder sweep that
 * feeds the dashboard's "upcoming" query, statement-import retention and goal
 * automations. All call directly into @ksiegowy/household-service — cron lives
 * in apps/api, but never contains household business logic itself. Locks are
 * taken on the household database, because advisory locks are per database.
 */
export function scheduleDailyHouseholdJobs(householdDatabase: HouseholdDatabase, logger: FastifyBaseLogger): void {
  cron.schedule('*/15 * * * *', () => {
    void runJobExclusively(householdDatabase, logger, exclusiveJobNames.householdStatementImportRetention, async () => {
      await deleteExpiredStatementImports(householdDatabase);
    });
  });

  cron.schedule('0 3 * * *', () => {
    void runJobExclusively(householdDatabase, logger, exclusiveJobNames.householdCommitmentGeneration, async () => {
      const result = await generateDueCommitmentTransactions(householdDatabase);
      logger.info(result, 'Household commitment generation cron completed');
    });
  });

  logger.info('Household commitment generation cron scheduled at 03:00 AM');

  cron.schedule('30 3 * * *', () => {
    void runJobExclusively(householdDatabase, logger, exclusiveJobNames.householdRenewalReminderSweep, async () => {
      const result = await runRenewalReminderSweep(householdDatabase);
      logger.info(result, 'Household renewal reminder sweep completed');
    });
  });

  logger.info('Household renewal reminder sweep cron scheduled at 03:30 AM');

  cron.schedule('0 4 * * *', () => {
    void runJobExclusively(householdDatabase, logger, exclusiveJobNames.householdGoalAutomation, async () => {
      const result = await runGoalAutomations(householdDatabase);
      logger.info(result, 'Household goal automation cron completed');
    });
  }, { timezone: 'Europe/Warsaw' });

  logger.info('Household goal automation cron scheduled at 04:00 Europe/Warsaw');
}

async function runBackup(
  prisma: PrismaClient,
  logger: FastifyBaseLogger,
  storageBase: string
): Promise<void> {
  const providers = [new ICloudBackupProvider()].filter((provider) => provider.isEnabled());

  if (providers.length === 0) {
    logger.info('No backup providers enabled — skipping daily backup');
    return;
  }

  logger.info({ providers: providers.map((p) => p.name) }, 'Starting daily backup');

  for (const provider of providers) {
    const startedAt = new Date();
    const result = await provider.run(prisma, storageBase).catch((err: unknown) => ({
      provider: provider.name,
      filesCount: 0,
      bytesTotal: 0,
      error: err instanceof Error ? err.message : String(err),
    }));

    await prisma.backupRun.create({
      data: {
        provider: result.provider,
        triggerSource: 'platform_schedule',
        status: result.error ? 'error' : 'success',
        filesCount: result.filesCount,
        bytesTotal: result.bytesTotal,
        errorMessage: result.error ?? null,
        startedAt,
        finishedAt: new Date(),
      },
    });

    if (result.error) {
      logger.error({ provider: result.provider, err: result.error }, 'Backup provider failed');
    } else {
      logger.info({ provider: result.provider, filesCount: result.filesCount, bytesTotal: result.bytesTotal }, 'Backup completed');
    }
  }
}
