import type { PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { createHouseholdDatabase, type HouseholdDatabase } from '@ksiegowy/household-service';
import { Builder } from 'builder-pattern';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createIntegrationDatabase } from '../services/integration/company-fixture.js';
import { exclusiveJobNames, runJobExclusively } from './exclusive-job-run.js';

const householdDatabaseUrl = process.env.HOUSEHOLD_INTEGRATION_DATABASE_URL;
if (!householdDatabaseUrl || !new URL(householdDatabaseUrl).pathname.endsWith('_test')) {
  throw new Error('HOUSEHOLD_INTEGRATION_DATABASE_URL must point to a database whose name ends with "_test" (see README "Integration tests").');
}

const createLogger = () => Builder<FastifyBaseLogger>().info(vi.fn()).error(vi.fn()).build();

describe('runJobExclusively()', () => {
  let mainDatabase: PrismaClient;
  let householdDatabase: HouseholdDatabase;

  beforeAll(() => {
    mainDatabase = createIntegrationDatabase();
    householdDatabase = createHouseholdDatabase(householdDatabaseUrl as string);
  });

  afterAll(async () => {
    await mainDatabase.$disconnect();
    await householdDatabase.$disconnect();
  });

  describe.each([
    { databaseName: 'main database', jobName: exclusiveJobNames.dailyBackup, getDatabase: () => mainDatabase },
    { databaseName: 'household database', jobName: exclusiveJobNames.householdCommitmentGeneration, getDatabase: () => householdDatabase },
  ])('on the $databaseName', ({ jobName, getDatabase }) => {
    it('executes the job once when two runners start concurrently, and again after release', async () => {
      const database = getDatabase();
      const logger = createLogger();
      let executions = 0;
      let releaseJob: () => void = () => undefined;
      const jobMayFinish = new Promise<void>((resolve) => {
        releaseJob = resolve;
      });
      const job = async (): Promise<void> => {
        executions += 1;
        await jobMayFinish;
      };

      const firstRun = runJobExclusively(database, logger, jobName, job);
      // Let the first runner take the lock and start the job before the second one tries.
      await vi.waitFor(() => expect(executions).toBe(1));
      const secondRun = runJobExclusively(database, logger, jobName, job);
      await secondRun;

      expect(executions).toBe(1);
      expect(logger.info).toHaveBeenCalledWith({ operation: jobName }, 'Cron job skipped: another replica holds the lock');

      releaseJob();
      await firstRun;
      await runJobExclusively(database, logger, jobName, job);

      expect(executions).toBe(2);
    });
  });

  it('releases the lock when the job fails', async () => {
    const logger = createLogger();
    const jobName = exclusiveJobNames.advisorRetention;
    const succeedingJob = vi.fn().mockResolvedValue(undefined);

    await runJobExclusively(mainDatabase, logger, jobName, () => Promise.reject(new Error('boom')));
    await runJobExclusively(mainDatabase, logger, jobName, succeedingJob);

    expect(logger.error).toHaveBeenCalledWith({ operation: jobName, message: 'boom' }, 'Cron job failed');
    expect(succeedingJob).toHaveBeenCalledTimes(1);
  });

  it('lets different jobs run at the same time', async () => {
    const logger = createLogger();
    const names = Object.values(exclusiveJobNames);
    const keys = await mainDatabase.$queryRaw<Array<{ key: number }>>`SELECT hashtext(name) AS key FROM unnest(${names}::text[]) AS name`;

    expect(new Set(keys.map((row) => row.key)).size).toBe(names.length);

    const executed: string[] = [];
    let releaseJobs: () => void = () => undefined;
    const jobsMayFinish = new Promise<void>((resolve) => {
      releaseJobs = resolve;
    });
    const runs = names.map((name) =>
      runJobExclusively(mainDatabase, logger, name, async () => {
        executed.push(name);
        await jobsMayFinish;
      })
    );
    await vi.waitFor(() => expect(executed.length).toBe(names.length));
    releaseJobs();
    await Promise.all(runs);

    expect(executed.sort()).toEqual([...names].sort());
  });
});
