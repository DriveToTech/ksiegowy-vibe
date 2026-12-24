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

import { createKsefClient } from '@ksiegowy/ksef-client';
import { decrypt, encrypt } from '@ksiegowy/shared-utils';
import { IssuedInvoiceXmlUnavailableError } from './invoice-ksef-submission.service.js';
import {
  getOrCreateKsefSession,
  initKsefSession,
  KsefSubmissionConflictError,
  pollKsefSubmissionStatus,
  retryOfflineQueue,
  submitInvoiceToKsef,
  upsertInvoiceKsefState,
  loadCompanyKsefAuthConfiguration,
} from './ksef.service.js';

describe('initKsefSession()', () => {
  beforeEach(() => {
    initAuthSession.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      refreshTokenValidUntil: '2026-05-01T10:00:00.000Z',
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    delete process.env.KSEF_AUTH_TOKEN;
  });

  it('uses the selected environment credential instead of the legacy company token', async () => {
    const ksefSessionUpsert = vi.fn(async () => ({}));
    const companyFindUnique = vi.fn(async () => ({
      nip: '8990001122',
      ksefEnv: 'TEST',
      ksefTokenEnc: 'legacy-token-enc',
      ksefTokenIv: 'legacy-token-iv',
      ksefCredentials: [{ tokenEnc: 'production-token-enc', tokenIv: 'production-token-iv' }],
    }));

    const prisma = {
      company: {
        findUnique: companyFindUnique,
      },
      ksefSession: {
        upsert: ksefSessionUpsert,
      },
    } as unknown as PrismaClient;

    const accessToken = await initKsefSession(
      prisma,
      'company-1',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      'PRODUCTION',
    );

    expect(accessToken).toBe('access-token');
    expect(vi.mocked(createKsefClient)).toHaveBeenCalledWith({ environment: 'production' });
    expect(initAuthSession).toHaveBeenCalledWith({
      ksefToken: 'decrypted:production-token-enc',
      nip: '8990001122',
    });
    expect(ksefSessionUpsert).toHaveBeenCalledWith({
      where: {
        companyId_environment: {
          companyId: 'company-1',
          environment: 'PRODUCTION',
        },
      },
      create: {
        companyId: 'company-1',
        environment: 'PRODUCTION',
        tokenEnc: 'encrypted:refresh-token',
        tokenIv: 'generated-iv',
        expiresAt: new Date('2026-05-01T10:00:00.000Z'),
        lastUsedAt: expect.any(Date),
      },
      update: {
        tokenEnc: 'encrypted:refresh-token',
        tokenIv: 'generated-iv',
        expiresAt: new Date('2026-05-01T10:00:00.000Z'),
        lastUsedAt: expect.any(Date),
      },
    });
    expect(vi.mocked(decrypt)).toHaveBeenCalledWith(
      'production-token-enc',
      'production-token-iv',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    );
    expect(vi.mocked(encrypt)).toHaveBeenCalledWith(
      'refresh-token',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    );
  });

  it('limits legacy fallback to the matching default environment', async () => {
    const companyFindUnique = vi.fn(async () => ({
      nip: '8990001122',
      ksefEnv: 'TEST',
      ksefTokenEnc: 'legacy-token-enc',
      ksefTokenIv: 'legacy-token-iv',
      ksefCredentials: [],
    }));

    const prisma = {
      company: {
        findUnique: companyFindUnique,
      },
      ksefSession: {
        upsert: vi.fn(async () => ({})),
      },
    } as unknown as PrismaClient;

    await expect(
      initKsefSession(
        prisma,
        'company-1',
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        'PRODUCTION',
      ),
    ).rejects.toThrow('Company company-1 has no KSeF token configured for PRODUCTION');
  });
});

describe('getOrCreateKsefSession()', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('refreshes the session token using the company and environment compound key', async () => {
    refreshAuthSession.mockResolvedValue('refreshed-access-token');

    const ksefSessionFindUnique = vi.fn(async () => ({
      expiresAt: new Date('2099-01-01T10:00:00.000Z'),
      tokenEnc: 'stored-refresh-token-enc',
      tokenIv: 'stored-refresh-token-iv',
    }));
    const ksefSessionUpdate = vi.fn(async () => ({}));

    const prisma = {
      ksefSession: {
        findUnique: ksefSessionFindUnique,
        update: ksefSessionUpdate,
      },
    } as unknown as PrismaClient;

    const accessToken = await getOrCreateKsefSession(
      prisma,
      'company-1',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      'PRODUCTION',
    );

    expect(accessToken).toBe('refreshed-access-token');
    expect(ksefSessionFindUnique).toHaveBeenCalledWith({
      where: {
        companyId_environment: {
          companyId: 'company-1',
          environment: 'PRODUCTION',
        },
      },
    });
    expect(ksefSessionUpdate).toHaveBeenCalledWith({
      where: {
        companyId_environment: {
          companyId: 'company-1',
          environment: 'PRODUCTION',
        },
      },
      data: { lastUsedAt: expect.any(Date) },
    });
    expect(vi.mocked(createKsefClient)).toHaveBeenCalledWith({ environment: 'production' });
    expect(refreshAuthSession).toHaveBeenCalledWith('decrypted:stored-refresh-token-enc');
  });

  it('triggers initKsefSession when TEST session exists but PRODUCTION does not', async () => {
    initAuthSession.mockResolvedValue({
      accessToken: 'new-production-access-token',
      refreshToken: 'new-production-refresh-token',
      refreshTokenValidUntil: '2026-05-01T10:00:00.000Z',
    });

    const ksefSessionFindUnique = vi.fn(async () => null);
    const ksefSessionUpsert = vi.fn(async () => ({}));
    const companyFindUnique = vi.fn(async () => ({
      nip: '8990001122',
      ksefEnv: 'PRODUCTION',
      ksefTokenEnc: 'production-legacy-enc',
      ksefTokenIv: 'production-legacy-iv',
      ksefCredentials: [{ tokenEnc: 'production-cred-enc', tokenIv: 'production-cred-iv' }],
    }));

    const prisma = {
      ksefSession: {
        findUnique: ksefSessionFindUnique,
        upsert: ksefSessionUpsert,
      },
      company: {
        findUnique: companyFindUnique,
      },
    } as unknown as PrismaClient;

    const accessToken = await getOrCreateKsefSession(
      prisma,
      'company-1',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      'PRODUCTION',
    );

    expect(accessToken).toBe('new-production-access-token');
    expect(ksefSessionFindUnique).toHaveBeenCalledWith({
      where: {
        companyId_environment: {
          companyId: 'company-1',
          environment: 'PRODUCTION',
        },
      },
    });
    expect(initAuthSession).toHaveBeenCalled();
  });

  it('uses its own session when both TEST and PRODUCTION sessions exist', async () => {
    refreshAuthSession.mockResolvedValue('test-refreshed-token');

    const ksefSessionFindUnique = vi.fn(async () => ({
      expiresAt: new Date('2099-01-01T10:00:00.000Z'),
      tokenEnc: 'test-session-enc',
      tokenIv: 'test-session-iv',
    }));
    const ksefSessionUpdate = vi.fn(async () => ({}));

    const prisma = {
      ksefSession: {
        findUnique: ksefSessionFindUnique,
        update: ksefSessionUpdate,
      },
    } as unknown as PrismaClient;

    const accessToken = await getOrCreateKsefSession(
      prisma,
      'company-1',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      'TEST',
    );

    expect(accessToken).toBe('test-refreshed-token');
    expect(ksefSessionFindUnique).toHaveBeenCalledWith({
      where: {
        companyId_environment: {
          companyId: 'company-1',
          environment: 'TEST',
        },
      },
    });
    expect(vi.mocked(createKsefClient)).toHaveBeenCalledWith({ environment: 'test' });
  });
});

describe('pollKsefSubmissionStatus()', () => {
  it('restores accepted invoice state from submission history before polling a newer pending attempt', async () => {
    const ksefSubmissionFindUnique = vi.fn(async () => ({
      id: 'submission-pending-2',
      environment: 'TEST',
      companyId: 'company-1',
      invoiceId: 'invoice-1',
      referenceNumber: '20260415-EE-16E5AD7000-00F836FC7C-45',
      sessionReferenceNumber: '20260415-SO-16E5A6B000-B28515B915-67',
      invoice: {
        id: 'invoice-1',
        companyId: 'company-1',
        environment: 'TEST',
        ksefStatus: 'SUBMITTED',
        ksefReference: '8982160168-20260411-5144C4800000-D5',
        ksefAcceptedAt: new Date('2026-04-11T09:33:32.400Z')
      }
    }));
    const ksefSubmissionFindFirst = vi.fn(async () => ({
      ksefReference: '8982160168-20260411-5144C4800000-D5',
      acceptedAt: new Date('2026-04-11T09:33:32.400Z')
    }));
    const invoiceKsefStateUpsert = vi.fn(async () => ({}));

    const prisma = {
      ksefSubmission: {
        findUnique: ksefSubmissionFindUnique,
        findFirst: ksefSubmissionFindFirst
      },
      invoiceKsefState: {
        upsert: invoiceKsefStateUpsert
      }
    } as unknown as PrismaClient;

    const result = await pollKsefSubmissionStatus(
      prisma,
      'submission-pending-2',
      'company-1',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    );

    expect(result).toEqual({
      status: 'accepted',
      ksefReferenceNumber: '8982160168-20260411-5144C4800000-D5'
    });
    expect(ksefSubmissionFindFirst).toHaveBeenCalledWith({
      where: {
        companyId: 'company-1',
        invoiceId: 'invoice-1',
        environment: 'TEST',
        status: 'ACCEPTED',
        ksefReference: { not: null }
      },
      orderBy: [{ acceptedAt: 'desc' }, { attemptNumber: 'desc' }],
      select: {
        ksefReference: true,
        acceptedAt: true
      }
    });
    expect(invoiceKsefStateUpsert).toHaveBeenCalledWith({
      where: {
        invoiceId_environment: {
          invoiceId: 'invoice-1',
          environment: 'TEST',
        }
      },
      create: {
        invoiceId: 'invoice-1',
        environment: 'TEST',
        status: 'ACCEPTED',
        ksefReference: '8982160168-20260411-5144C4800000-D5',
        acceptedAt: new Date('2026-04-11T09:33:32.400Z')
      },
      update: {
        status: 'ACCEPTED',
        ksefReference: '8982160168-20260411-5144C4800000-D5',
        acceptedAt: new Date('2026-04-11T09:33:32.400Z')
      }
    });
  });
});

describe('pollKsefSubmissionStatus() status mapping', () => {
  const buildPrisma = (): { prisma: PrismaClient; transaction: ReturnType<typeof vi.fn> } => {
    const transaction = vi.fn(async () => undefined);
    const prisma = {
      ksefSubmission: {
        findUnique: vi.fn(async () => ({
          id: 'submission-1',
          environment: 'TEST',
          companyId: 'company-1',
          invoiceId: 'invoice-1',
          referenceNumber: 'invoice-reference',
          sessionReferenceNumber: 'session-reference',
          invoice: { id: 'invoice-1', companyId: 'company-1', environment: 'TEST', ksefStatus: 'SUBMITTED', ksefReference: null, ksefAcceptedAt: null }
        })),
        findFirst: vi.fn(async () => null)
      },
      ksefSession: {
        findUnique: vi.fn(async () => ({ expiresAt: new Date('2099-01-01T10:00:00.000Z'), tokenEnc: 'enc', tokenIv: 'iv' })),
        update: vi.fn(async () => ({}))
      },
      $transaction: transaction
    } as unknown as PrismaClient;
    return { prisma, transaction };
  };
  const encryptionKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  afterEach(() => {
    vi.clearAllMocks();
  });

  it.each([405, 500, 550])('keeps the submission pending for recoverable KSeF code %i', async (statusCode) => {
    refreshAuthSession.mockResolvedValue('access-token');
    pollInvoiceStatus.mockResolvedValue({ statusCode });
    const { prisma, transaction } = buildPrisma();

    const result = await pollKsefSubmissionStatus(prisma, 'submission-1', 'company-1', encryptionKey);

    expect(result).toEqual({ status: 'pending' });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('marks the submission rejected for a terminal rejection code', async () => {
    refreshAuthSession.mockResolvedValue('access-token');
    pollInvoiceStatus.mockResolvedValue({ statusCode: 450 });
    const { prisma, transaction } = buildPrisma();

    const result = await pollKsefSubmissionStatus(prisma, 'submission-1', 'company-1', encryptionKey);

    expect(result).toEqual({ status: 'rejected' });
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});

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

describe('retryOfflineQueue()', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('records a blocked stored XML once on the queued submission and does not call KSeF', async () => {
    const ksefSubmissionUpdate = vi.fn(async () => ({}));
    const prisma = Builder<PrismaClient>()
      .ksefSubmission({
        findMany: vi.fn(async () => []),
        update: ksefSubmissionUpdate,
      } as never)
      .invoiceKsefState({
        findMany: vi.fn(async () => [
          {
            environment: 'TEST',
            lastSubmission: { id: 'submission-1', status: 'ERROR', externalMutationStarted: false, errorMessage: 'KSeF unavailable' },
            invoice: { id: 'invoice-1', companyId: 'company-1' },
          },
        ]),
      } as never)
      .fileRecord({ findFirst: vi.fn(async () => null) } as never)
      .build();
    const logger = { info: vi.fn(), error: vi.fn() };

    await retryOfflineQueue(prisma, 'encryption-key', logger);

    expect(ksefSubmissionUpdate).toHaveBeenCalledWith({
      where: { id: 'submission-1' },
      data: { errorMessage: 'Stored XML unavailable: no checksummed XML record exists' },
    });
    expect(logger.error).toHaveBeenCalledWith(
      { invoiceId: 'invoice-1', reason: 'no checksummed XML record exists', cause: undefined },
      'KSeF offline retry: stored XML is unavailable; invoice stays queued until the artifact is restored',
    );
    expect(submitInvoice).not.toHaveBeenCalled();
  });

  it('does not log or write again when the same block was already recorded', async () => {
    const ksefSubmissionUpdate = vi.fn(async () => ({}));
    const prisma = Builder<PrismaClient>()
      .ksefSubmission({ findMany: vi.fn(async () => []), update: ksefSubmissionUpdate } as never)
      .invoiceKsefState({
        findMany: vi.fn(async () => [
          {
            environment: 'TEST',
            lastSubmission: {
              id: 'submission-1',
              status: 'ERROR',
              externalMutationStarted: false,
              errorMessage: 'Stored XML unavailable: no checksummed XML record exists',
            },
            invoice: { id: 'invoice-1', companyId: 'company-1' },
          },
        ]),
      } as never)
      .fileRecord({ findFirst: vi.fn(async () => null) } as never)
      .build();
    const logger = { info: vi.fn(), error: vi.fn() };

    await retryOfflineQueue(prisma, 'encryption-key', logger);

    expect(ksefSubmissionUpdate).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe('upsertInvoiceKsefState()', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('uses the invoiceId_environment compound unique key for upsert', async () => {
    const invoiceKsefStateUpsert = vi.fn(async () => ({}));
    const prisma = {
      invoiceKsefState: { upsert: invoiceKsefStateUpsert },
    } as unknown as PrismaClient;

    await upsertInvoiceKsefState(prisma, {
      invoiceId: 'invoice-1',
      environment: 'PRODUCTION',
      status: 'SUBMITTED',
      submittedAt: new Date('2026-04-15T10:00:00.000Z'),
      lastSubmissionId: 'submission-1',
    });

    expect(invoiceKsefStateUpsert).toHaveBeenCalledWith({
      where: {
        invoiceId_environment: {
          invoiceId: 'invoice-1',
          environment: 'PRODUCTION',
        },
      },
      create: {
        invoiceId: 'invoice-1',
        environment: 'PRODUCTION',
        status: 'SUBMITTED',
        ksefReference: null,
        submittedAt: new Date('2026-04-15T10:00:00.000Z'),
        lastSubmissionId: 'submission-1',
      },
      update: {
        status: 'SUBMITTED',
        ksefReference: null,
        submittedAt: new Date('2026-04-15T10:00:00.000Z'),
        lastSubmissionId: 'submission-1',
      },
    });
  });

  it('rejects ACCEPTED state without a KSeF reference', async () => {
    const invoiceKsefStateUpsert = vi.fn(async () => ({}));
    const prisma = { invoiceKsefState: { upsert: invoiceKsefStateUpsert } } as unknown as PrismaClient;

    await expect(upsertInvoiceKsefState(prisma, {
      invoiceId: 'invoice-1',
      environment: 'TEST',
      status: 'ACCEPTED',
      ksefReference: null,
    })).rejects.toThrow('KSeF ACCEPTED state requires a non-empty ksefReference');

    expect(invoiceKsefStateUpsert).not.toHaveBeenCalled();
  });

  it('allows TEST and PRODUCTION states to coexist independently for the same invoice', async () => {
    const invoiceKsefStateUpsert = vi.fn(async () => ({}));
    const prisma = {
      invoiceKsefState: { upsert: invoiceKsefStateUpsert },
    } as unknown as PrismaClient;

    await upsertInvoiceKsefState(prisma, {
      invoiceId: 'invoice-1',
      environment: 'TEST',
      status: 'ACCEPTED',
      ksefReference: 'TEST-REF-001',
      acceptedAt: new Date('2026-04-10T10:00:00.000Z'),
    });

    await upsertInvoiceKsefState(prisma, {
      invoiceId: 'invoice-1',
      environment: 'PRODUCTION',
      status: 'NOT_SENT',
    });

    expect(invoiceKsefStateUpsert).toHaveBeenCalledTimes(2);
    expect(invoiceKsefStateUpsert).toHaveBeenNthCalledWith(1, {
      where: {
        invoiceId_environment: { invoiceId: 'invoice-1', environment: 'TEST' },
      },
      create: expect.objectContaining({ environment: 'TEST', status: 'ACCEPTED', ksefReference: 'TEST-REF-001' }),
      update: expect.objectContaining({ status: 'ACCEPTED', ksefReference: 'TEST-REF-001' }),
    });
    expect(invoiceKsefStateUpsert).toHaveBeenNthCalledWith(2, {
      where: {
        invoiceId_environment: { invoiceId: 'invoice-1', environment: 'PRODUCTION' },
      },
      create: expect.objectContaining({ environment: 'PRODUCTION', status: 'NOT_SENT' }),
      update: expect.objectContaining({ status: 'NOT_SENT' }),
    });
  });
});

describe('loadCompanyKsefAuthConfiguration()', () => {
  afterEach(() => {
    vi.clearAllMocks();
    delete process.env.KSEF_AUTH_TOKEN;
  });

  it('returns the per-environment credential token when available', async () => {
    const companyFindUnique = vi.fn(async () => ({
      nip: '8990001122',
      ksefEnv: 'TEST',
      ksefTokenEnc: 'legacy-enc',
      ksefTokenIv: 'legacy-iv',
      ksefCredentials: [{ tokenEnc: 'production-cred-enc', tokenIv: 'production-cred-iv' }],
    }));

    const prisma = {
      company: { findUnique: companyFindUnique },
    } as unknown as PrismaClient;

    const result = await loadCompanyKsefAuthConfiguration(
      prisma,
      'company-1',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      'PRODUCTION',
    );

    expect(result).toEqual({
      nip: '8990001122',
      selectedEnvironment: 'PRODUCTION',
      ksefToken: 'decrypted:production-cred-enc',
    });
  });

  it('throws when no token is configured for the selected environment', async () => {
    const companyFindUnique = vi.fn(async () => ({
      nip: '8990001122',
      ksefEnv: 'TEST',
      ksefTokenEnc: null,
      ksefTokenIv: null,
      ksefCredentials: [],
    }));

    const prisma = {
      company: { findUnique: companyFindUnique },
    } as unknown as PrismaClient;

    await expect(
      loadCompanyKsefAuthConfiguration(
        prisma,
        'company-1',
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        'PRODUCTION',
      ),
    ).rejects.toThrow('Company company-1 has no KSeF token configured for PRODUCTION');
  });

  it('falls back to legacy token only when company.ksefEnv matches selectedEnvironment', async () => {
    const companyFindUnique = vi.fn(async () => ({
      nip: '8990001122',
      ksefEnv: 'PRODUCTION',
      ksefTokenEnc: 'legacy-enc',
      ksefTokenIv: 'legacy-iv',
      ksefCredentials: [],
    }));

    const prisma = {
      company: { findUnique: companyFindUnique },
    } as unknown as PrismaClient;

    const result = await loadCompanyKsefAuthConfiguration(
      prisma,
      'company-1',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      'PRODUCTION',
    );

    expect(result.ksefToken).toBe('decrypted:legacy-enc');
  });

  it('does not fall back to legacy token when company.ksefEnv does not match selectedEnvironment', async () => {
    const companyFindUnique = vi.fn(async () => ({
      nip: '8990001122',
      ksefEnv: 'TEST',
      ksefTokenEnc: 'legacy-enc',
      ksefTokenIv: 'legacy-iv',
      ksefCredentials: [],
    }));

    const prisma = {
      company: { findUnique: companyFindUnique },
    } as unknown as PrismaClient;

    await expect(
      loadCompanyKsefAuthConfiguration(
        prisma,
        'company-1',
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        'PRODUCTION',
      ),
    ).rejects.toThrow('Company company-1 has no KSeF token configured for PRODUCTION');
  });

  it('falls back to KSEF_AUTH_TOKEN env var only for TEST environment', async () => {
    process.env.KSEF_AUTH_TOKEN = 'env-test-token';

    const companyFindUnique = vi.fn(async () => ({
      nip: '8990001122',
      ksefEnv: 'PRODUCTION',
      ksefTokenEnc: null,
      ksefTokenIv: null,
      ksefCredentials: [],
    }));

    const prisma = {
      company: { findUnique: companyFindUnique },
    } as unknown as PrismaClient;

    const result = await loadCompanyKsefAuthConfiguration(
      prisma,
      'company-1',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      'TEST',
    );

    expect(result.ksefToken).toBe('env-test-token');
  });

  it('does not fall back to KSEF_AUTH_TOKEN env var for PRODUCTION environment', async () => {
    process.env.KSEF_AUTH_TOKEN = 'env-test-token';

    const companyFindUnique = vi.fn(async () => ({
      nip: '8990001122',
      ksefEnv: 'TEST',
      ksefTokenEnc: null,
      ksefTokenIv: null,
      ksefCredentials: [],
    }));

    const prisma = {
      company: { findUnique: companyFindUnique },
    } as unknown as PrismaClient;

    await expect(
      loadCompanyKsefAuthConfiguration(
        prisma,
        'company-1',
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        'PRODUCTION',
      ),
    ).rejects.toThrow('Company company-1 has no KSeF token configured for PRODUCTION');
  });

  it('throws when company is not found', async () => {
    const companyFindUnique = vi.fn(async () => null);

    const prisma = {
      company: { findUnique: companyFindUnique },
    } as unknown as PrismaClient;

    await expect(
      loadCompanyKsefAuthConfiguration(
        prisma,
        'company-missing',
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        'TEST',
      ),
    ).rejects.toThrow('Company company-missing not found');
  });
});
