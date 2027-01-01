import type { PrismaClient } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

import { pollKsefSubmissionStatus } from './ksef-submission-status.service.js';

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
