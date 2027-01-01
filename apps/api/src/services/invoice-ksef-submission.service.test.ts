import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import crypto from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refreshAuthSession = vi.fn();
const initAuthSession = vi.fn();
const submitInvoice = vi.fn();
const pollInvoiceStatus = vi.fn();

vi.mock('@ksiegowy/ksef-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createKsefClient: vi.fn((input: { environment: 'test' | 'production' }) => ({
    environment: input.environment,
    refreshAuthSession,
    initAuthSession,
    submitInvoice,
    pollInvoiceStatus,
  })),
  invoiceRejectionStatusCodes: new Set([400, 410, 415, 430, 435, 440, 450]),
}));

vi.mock('@ksiegowy/shared-utils', () => ({
  decrypt: vi.fn((value: string) => `decrypted:${value}`),
  encrypt: vi.fn((value: string) => ({ enc: `encrypted:${value}`, iv: 'generated-iv' })),
}));

import { IssuedInvoiceXmlUnavailableError } from './invoice-ksef-submission.service.js';
import { KsefSubmissionConflictError, submitInvoiceToKsef } from './invoice-ksef-submission.service.js';

describe('submitInvoiceToKsef()', () => {
  let storageDirectory: string;

  beforeEach(async () => {
    storageDirectory = await mkdtemp(path.join(tmpdir(), 'ksef-issued-xml-'));
  });

  afterEach(async () => {
    vi.clearAllMocks();
    await rm(storageDirectory, { recursive: true, force: true });
  });

  it('submits the stored issued XML bytes and stores its checksum as requestHash', async () => {
    const issuedXml = '<Faktura><Konto>11 1111 1111 1111 1111 1111 1111</Konto>zażółć gęślą jaźń</Faktura>';
    const xmlPath = path.join(storageDirectory, 'invoice.xml');
    await writeFile(xmlPath, issuedXml);
    const checksum = crypto.createHash('sha256').update(issuedXml).digest('hex');
    const fileRecordFindFirst = vi.fn(async () => ({ path: xmlPath, checksum, sizeBytes: Buffer.byteLength(issuedXml) }));
    const ksefSubmissionCreate = vi.fn(async () => ({ id: 'submission-1', submittedAt: new Date() }));
    const prisma = Builder<PrismaClient>()
      .fileRecord({ findFirst: fileRecordFindFirst } as never)
      .ksefSession({
        findUnique: vi.fn(async () => ({
          tokenEnc: 'token-enc',
          tokenIv: 'token-iv',
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        })),
        update: vi.fn(async () => ({})),
      } as never)
      .ksefSubmission({ update: vi.fn(async () => ({})) } as never)
      .invoice({ update: vi.fn(async () => ({})) } as never)
      .$transaction(vi.fn(async (callback: (transactionClient: unknown) => Promise<unknown>) =>
        callback({
          $queryRaw: vi.fn(async () => [{ id: 'invoice-1', ksef_status: 'NOT_SENT' }]),
          invoiceKsefState: { findUnique: vi.fn(async () => null), upsert: vi.fn(async () => ({})) },
          ksefSubmission: {
            count: vi.fn(async () => 0),
            create: ksefSubmissionCreate,
            update: vi.fn(async () => ({ id: 'submission-1', submittedAt: new Date() })),
          },
        })
      ) as never)
      .build();
    refreshAuthSession.mockResolvedValue('access-token');
    submitInvoice.mockResolvedValue({ invoiceRef: 'invoice-ref', sessionRef: 'session-ref' });

    await submitInvoiceToKsef(prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST');

    expect(fileRecordFindFirst).toHaveBeenCalledWith({
      where: {
        invoiceId: 'invoice-1',
        companyId: 'company-1',
        type: 'outgoing_xml',
        invoice: { environment: 'TEST', status: 'ISSUED' },
      },
      orderBy: { createdAt: 'desc' },
      select: { path: true, checksum: true, sizeBytes: true },
    });
    expect(submitInvoice).toHaveBeenCalledWith({ accessToken: 'access-token', xml: issuedXml });
    expect(Buffer.from(submitInvoice.mock.calls[0]![0].xml, 'utf8').equals(Buffer.from(issuedXml, 'utf8'))).toBe(true);
    expect(ksefSubmissionCreate).toHaveBeenCalledWith({
      data: {
        companyId: 'company-1',
        invoiceId: 'invoice-1',
        environment: 'TEST',
        attemptNumber: 1,
        status: 'PENDING',
        requestHash: checksum,
        externalMutationStarted: false,
        submittedAt: expect.any(Date),
      },
    });
  });

  it('blocks submission before any KSeF call when the stored XML checksum does not match', async () => {
    const xmlPath = path.join(storageDirectory, 'invoice.xml');
    await writeFile(xmlPath, '<Faktura />');
    const transaction = vi.fn();
    const prisma = Builder<PrismaClient>()
      .fileRecord({
        findFirst: vi.fn(async () => ({ path: xmlPath, checksum: 'f'.repeat(64), sizeBytes: Buffer.byteLength('<Faktura />') })),
      } as never)
      .$transaction(transaction as never)
      .build();

    await expect(
      submitInvoiceToKsef(prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
    ).rejects.toThrow('Issued XML of invoice invoice-1 cannot be submitted to KSeF: checksum mismatch');

    expect(transaction).not.toHaveBeenCalled();
    expect(submitInvoice).not.toHaveBeenCalled();
  });

  it('blocks submission when the stored XML size does not match', async () => {
    const xmlPath = path.join(storageDirectory, 'invoice.xml');
    await writeFile(xmlPath, '<Faktura />');
    const prisma = Builder<PrismaClient>()
      .fileRecord({ findFirst: vi.fn(async () => ({ path: xmlPath, checksum: 'a'.repeat(64), sizeBytes: 1 })) } as never)
      .build();

    await expect(
      submitInvoiceToKsef(prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
    ).rejects.toThrow('Issued XML of invoice invoice-1 cannot be submitted to KSeF: size mismatch');
  });

  it('blocks submission without leaking the storage path when the stored file is gone', async () => {
    const xmlPath = path.join(storageDirectory, 'removed.xml');
    const prisma = Builder<PrismaClient>()
      .fileRecord({ findFirst: vi.fn(async () => ({ path: xmlPath, checksum: 'a'.repeat(64), sizeBytes: 11 })) } as never)
      .build();

    const error = await submitInvoiceToKsef(prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(IssuedInvoiceXmlUnavailableError);
    expect((error as Error).message).toBe('Issued XML of invoice invoice-1 cannot be submitted to KSeF: stored file missing');
    expect((error as Error).message).not.toContain(storageDirectory);
    expect(((error as Error).cause as Error).message).toContain('ENOENT');
  });

  it('blocks submission when no stored XML record exists', async () => {
    const prisma = Builder<PrismaClient>()
      .fileRecord({ findFirst: vi.fn(async () => null) } as never)
      .build();

    await expect(
      submitInvoiceToKsef(prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
    ).rejects.toThrow('Issued XML of invoice invoice-1 cannot be submitted to KSeF: no checksummed XML record exists');
  });

  it('rejects a concurrent or already completed submission before contacting KSeF', async () => {
    const issuedXml = '<Faktura />';
    const xmlPath = path.join(storageDirectory, 'invoice.xml');
    await writeFile(xmlPath, issuedXml);
    const prisma = Builder<PrismaClient>()
      .fileRecord({
        findFirst: vi.fn(async () => ({
          path: xmlPath,
          checksum: crypto.createHash('sha256').update(issuedXml).digest('hex'),
          sizeBytes: Buffer.byteLength(issuedXml),
        })),
      } as never)
      .$transaction(vi.fn(async (callback: (transactionClient: unknown) => Promise<unknown>) =>
        callback({
          $queryRaw: vi.fn(async () => [{ id: 'invoice-1' }]),
          invoiceKsefState: {
            findUnique: vi.fn(async () => ({ status: 'SUBMITTED', lastSubmissionId: 'submission-1' })),
          },
          ksefSubmission: { findUnique: vi.fn(async () => ({ status: 'SUBMITTED' })) },
        })
      ) as never)
      .build();

    await expect(
      submitInvoiceToKsef(prisma, 'invoice-1', 'company-1', 'encryption-key', 'TEST')
    ).rejects.toBeInstanceOf(KsefSubmissionConflictError);
  });
});
