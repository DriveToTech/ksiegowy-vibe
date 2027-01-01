import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvoiceDocumentService } from './invoice-document.service.js';

const { readFile } = vi.hoisted(() => ({ readFile: vi.fn() }));

vi.mock('./storage/local-fs.js', () => ({ readFile }));

describe('InvoiceDocumentService', () => {
  afterEach(() => vi.resetAllMocks());

  describe('readDocument()', () => {
    it('rethrows an untyped storage failure unchanged', async () => {
      const failure = new Error('integrity');
      readFile.mockRejectedValue(failure);
      const prisma = Builder<PrismaClient>()
        .invoice({ findUnique: vi.fn().mockResolvedValue({ companyId: 'company-1', environment: 'TEST' }) } as never)
        .fileRecord({ findFirst: vi.fn().mockResolvedValue({ id: 'file-1' }) } as never)
        .build();

      const result = new InvoiceDocumentService(prisma)
        .readDocument({ companyId: 'company-1', invoiceId: 'invoice-1', environment: 'TEST', extension: 'pdf' });

      await expect(result).rejects.toBe(failure);
    });
  });
});
