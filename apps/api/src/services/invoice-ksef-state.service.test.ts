import type { PrismaClient } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { upsertInvoiceKsefState } from './invoice-ksef-state.service.js';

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
