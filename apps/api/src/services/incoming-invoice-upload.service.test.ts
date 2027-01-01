import type { PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { IncomingInvoiceUploadService } from './incoming-invoice-upload.service.js';

vi.mock('./storage/local-fs.js', () => ({ saveFile: vi.fn(async () => { throw new Error('disk full'); }) }));
vi.mock('./ocr/process.js', () => ({ startOcrPipeline: vi.fn() }));

describe('IncomingInvoiceUploadService', () => {
  describe('uploadInvoice()', () => {
    it('rethrows the storage error even when removing the invoice fails', async () => {
      const remove = vi.fn(async () => { throw new Error('database down'); });
      const prisma = { incomingInvoice: { create: vi.fn(async () => ({ id: 'incoming-1' })), delete: remove } };
      const service = new IncomingInvoiceUploadService(prisma as unknown as PrismaClient, {} as unknown as FastifyBaseLogger, './storage');

      await expect(service.uploadInvoice({ companyId: 'company-1', environment: 'TEST', mimeType: 'image/png', data: Buffer.from('scan') }))
        .rejects.toThrow('disk full');
      expect(remove).toHaveBeenCalledWith({ where: { id: 'incoming-1' } });
    });
  });
});
