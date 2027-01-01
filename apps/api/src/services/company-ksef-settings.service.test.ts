import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { CompanyKsefSettingsService } from './company-ksef-settings.service.js';

describe('CompanyKsefSettingsService', () => {
  describe('getSettings()', () => {
    it('throws 404 for a missing company', async () => {
      const service = new CompanyKsefSettingsService({
        company: { findUnique: vi.fn(async () => null) },
        companyKsefCredential: { findMany: vi.fn(async () => []) },
      } as unknown as PrismaClient);

      await expect(service.getSettings('company-1')).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('saveToken()', () => {
    it('aborts the transaction before dropping the session of a missing company', async () => {
      const deleteMany = vi.fn();
      const transactionClient = {
        companyKsefCredential: { upsert: vi.fn() },
        company: { findUnique: vi.fn(async () => null) },
        ksefSession: { deleteMany },
      };
      const service = new CompanyKsefSettingsService({
        $transaction: async (work: (client: typeof transactionClient) => Promise<void>) => work(transactionClient),
      } as unknown as PrismaClient);

      await expect(service.saveToken({ companyId: 'company-1', environment: 'TEST', ksefToken: 'token', encryptionKey: '0'.repeat(64) }))
        .rejects.toMatchObject({ statusCode: 404 });
      expect(deleteMany).not.toHaveBeenCalled();
    });
  });
});
