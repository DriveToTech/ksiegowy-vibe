import type { PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import { exclusiveJobNames, runJobExclusively } from './exclusive-job-run.js';

const createDatabase = (locked: boolean) => {
  const queryRaw = vi.fn().mockResolvedValue([{ locked }]);
  const transaction = vi.fn(async (callback: (client: unknown) => Promise<void>) => callback({ $queryRaw: queryRaw }));
  return { database: Builder<PrismaClient>().$transaction(transaction as never).build(), transaction };
};

const createLogger = () => Builder<FastifyBaseLogger>().info(vi.fn()).error(vi.fn()).build();

describe('runJobExclusively()', () => {
  it('runs the job inside the lock transaction when the lock is obtained', async () => {
    const { database, transaction } = createDatabase(true);
    const logger = createLogger();
    const job = vi.fn().mockResolvedValue(undefined);

    await runJobExclusively(database, logger, exclusiveJobNames.dailyBackup, job);

    expect(job).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 21_600_000, maxWait: 10_000 });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('skips the job and logs when another replica holds the lock', async () => {
    const { database } = createDatabase(false);
    const logger = createLogger();
    const job = vi.fn().mockResolvedValue(undefined);

    await runJobExclusively(database, logger, exclusiveJobNames.dailyBackup, job);

    expect(job).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith({ operation: 'cron:daily-backup' }, 'Cron job skipped: another replica holds the lock');
  });

  it('logs the job failure with the job name and does not throw', async () => {
    const { database } = createDatabase(true);
    const logger = createLogger();

    await runJobExclusively(database, logger, exclusiveJobNames.advisorRetention, () => Promise.reject(new Error('delete failed')));

    expect(logger.error).toHaveBeenCalledWith({ operation: 'cron:advisor-retention', message: 'delete failed' }, 'Cron job failed');
  });

  it('logs a lock failure with the job name and does not run the job', async () => {
    const transaction = vi.fn().mockRejectedValue(new Error('connection refused'));
    const database = Builder<PrismaClient>().$transaction(transaction as never).build();
    const logger = createLogger();
    const job = vi.fn();

    await runJobExclusively(database, logger, exclusiveJobNames.householdGoalAutomation, job);

    expect(job).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith({ operation: 'cron:household-goal-automation', message: 'connection refused' }, 'Cron job lock failed');
  });
});
