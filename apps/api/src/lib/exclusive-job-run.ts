import type { PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import type { HouseholdDatabase } from '@ksiegowy/household-service';

/**
 * Every in-process cron job has one name; the name is the advisory lock key
 * (hashed by PostgreSQL), so two replicas never run the same job at once.
 * Locks are per database: jobs that run on the household database must lock
 * through the household client, the others through the main client.
 */
export const exclusiveJobNames = {
  dailyBackup: 'cron:daily-backup',
  ksefOfflineQueueRetry: 'cron:ksef-offline-queue-retry',
  advisorRetention: 'cron:advisor-retention',
  householdStatementImportRetention: 'cron:household-statement-import-retention',
  householdCommitmentGeneration: 'cron:household-commitment-generation',
  householdRenewalReminderSweep: 'cron:household-renewal-reminder-sweep',
  householdGoalAutomation: 'cron:household-goal-automation',
} as const;

export type ExclusiveJobName = (typeof exclusiveJobNames)[keyof typeof exclusiveJobNames];

// Prisma transaction timeout. Known ceiling: after it expires the lock transaction is rolled back and the lock lapses,
// but the job body is NOT aborted, so another replica may start the same job while the first one still runs.
const maximumJobRunMilliseconds = 6 * 60 * 60 * 1000;

/**
 * Runs the job only if no other replica runs the same job right now.
 *
 * The lock is a transaction-level advisory lock (pg_try_advisory_xact_lock) held by an
 * interactive transaction that stays open while the job runs on its own connections.
 * A session-level lock is unsafe with Prisma's connection pool: lock and unlock may run
 * on different connections, so the lock could leak until the process restarts. The
 * transaction-level lock is released by PostgreSQL on commit, rollback or connection loss.
 *
 * A replica that does not obtain the lock skips the run (no queueing, no retry).
 * If no pool connection is free within maxWait, the run is skipped and logged as an error (no retry until the next tick).
 * Never throws: job and lock failures are logged with the job name.
 */
export async function runJobExclusively(
  database: PrismaClient | HouseholdDatabase,
  logger: FastifyBaseLogger,
  jobName: ExclusiveJobName,
  job: () => Promise<void>
): Promise<void> {
  await (database as PrismaClient)
    .$transaction(
      async (transaction) => {
        const [lockResult] = await transaction.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(hashtext(${jobName})) AS locked
        `;
        if (!lockResult?.locked) {
          logger.debug({ operation: jobName }, 'Cron job skipped: another replica holds the lock');
          return;
        }
        await Promise.resolve()
          .then(job)
          .catch((error: unknown) => {
            logger.error({ err: error, operation: jobName }, 'Cron job failed');
          });
      },
      { timeout: maximumJobRunMilliseconds, maxWait: 10_000 }
    )
    .catch((error: unknown) => {
      // Prisma code P2028: the lock transaction expired or closed while the job was still running.
      const lockLapsed = (error as { code?: string }).code === 'P2028';
      logger.error(
        { err: error, operation: jobName },
        lockLapsed ? 'Cron job outlived its lock transaction; the lock lapsed' : 'Cron job lock failed or no connection was available'
      );
    });
}
