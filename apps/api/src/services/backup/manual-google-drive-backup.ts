import type { PrismaClient } from '@prisma/client';
import { GDriveBackupProvider } from './gdrive.js';

/** Runs one company backup on demand and records the run, successful or not. */
export const runManualGoogleDriveBackup = async (
  prisma: PrismaClient,
  { companyId, encryptionKey, storageBasePath }: { companyId: string; encryptionKey: string; storageBasePath: string }
) => {
  const provider = new GDriveBackupProvider(encryptionKey);
  const startedAt = new Date();

  const result = await provider.run(prisma, storageBasePath, companyId).catch((error: unknown) => ({
    provider: 'gdrive',
    filesCount: 0,
    bytesTotal: 0,
    error: error instanceof Error ? error.message : String(error)
  }));

  await prisma.backupRun.create({
    data: {
      provider: 'gdrive',
      companyId,
      triggerSource: 'manual_admin',
      status: result.error ? 'error' : 'success',
      filesCount: result.filesCount,
      bytesTotal: result.bytesTotal,
      errorMessage: result.error ?? null,
      startedAt,
      finishedAt: new Date()
    }
  });

  return result;
};
