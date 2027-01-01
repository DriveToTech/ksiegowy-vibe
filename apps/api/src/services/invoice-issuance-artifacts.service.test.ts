import type { PrismaClient } from '@prisma/client';
import { Builder } from 'builder-pattern';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// PDF rendering needs a Chrome binary; these tests cover the reservation and XML paths.
vi.mock('@ksiegowy/pdf-templates', () => ({ generateInvoicePdf: vi.fn(async () => Buffer.from('pdf')) }));

import { finalizeInvoiceIssuance, issueInvoice } from './invoice-issuance-transaction.service.js';

const draft = (override: Record<string, unknown> = {}) => ({
  id: 'invoice-1',
  companyId: 'company-1',
  environment: 'TEST',
  status: 'DRAFT',
  invoiceType: 'VAT',
  invoiceNumber: null,
  issueDate: new Date('2026-01-10'),
  paymentMethod: 'BANK_TRANSFER',
  lines: [{ name: 'Service', quantity: '1', unitNetPrice: '100.00', vatRate: '23', unit: 'szt' }],
  company: { name: 'Seller', nip: '8990001122', addressLine1: 'Street 1', bankAccount: '11111111111111111111111111', invoiceNumberPattern: 'A/{SEQ}' },
  contractor: { name: 'Buyer', nip: '5260250274', countryCode: 'PL', addressLine1: 'Street 2' },
  ...override,
});

const buildIssuancePrisma = (invoice: ReturnType<typeof draft>) => {
  let reservedInvoice: Record<string, unknown> = invoice;
  const reserve = vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
    reservedInvoice = { ...reservedInvoice, ...data };
    return reservedInvoice;
  });
  const transactionClient = {
    $queryRaw: vi.fn()
      .mockResolvedValueOnce([{ id: 'invoice-1' }])
      .mockResolvedValueOnce([{ invoice_seq: {} }]),
    company: { update: vi.fn(async () => ({})) },
    invoice: { findUnique: vi.fn(async () => invoice), update: reserve },
  };
  const totalsUpdate = vi.fn(async () => reservedInvoice);
  const prisma = Builder<PrismaClient>()
    .$transaction(vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback(transactionClient)) as never)
    .invoice({ update: totalsUpdate } as never)
    .build();

  return { prisma, reserve, totalsUpdate };
};

describe('issueInvoice()', () => {
  it('reserves the number with the seller and buyer snapshot and builds checksummed artifacts', async () => {
    const { prisma, reserve, totalsUpdate } = buildIssuancePrisma(draft());

    const result = await issueInvoice(prisma, 'invoice-1', 'company-1', 'TEST');

    expect(reserve.mock.calls[0]![0]).toMatchObject({ where: { id: 'invoice-1' } });
    expect(reserve.mock.calls[0]![0].data).toEqual({
      invoiceNumber: 'A/1',
      status: 'ISSUING',
      issuingStartedAt: expect.any(Date),
      sellerName: 'Seller',
      sellerNip: '8990001122',
      sellerAddress1: 'Street 1',
      sellerAddress2: null,
      sellerEmail: null,
      sellerPhone: null,
      sellerBank: null,
      sellerAccount: '11111111111111111111111111',
      buyerName: 'Buyer',
      buyerNip: '5260250274',
      buyerAddress1: 'Street 2',
      buyerAddress2: null,
      buyerCountry: 'PL',
    });
    expect(totalsUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'invoice-1' },
      data: { totalNet: '100.00', totalVat: '23.00', totalGross: '123.00' },
    }));
    expect(result.xmlString).toContain('<P_2>A/1</P_2>');
    expect(result.xmlChecksum).toBe(crypto.createHash('sha256').update(result.xmlString).digest('hex'));
    expect(result.pdfChecksum).toBe(crypto.createHash('sha256').update(result.pdfBuffer).digest('hex'));
  });

  it('writes the correction reference of a KOR invoice into the XML and numbers it in the KOR sequence', async () => {
    const { prisma, reserve } = buildIssuancePrisma(draft({
      invoiceType: 'KOR',
      correctedInvoiceId: 'invoice-0',
      correctedKsefRef: '8982160168-20260411-5144C4800000-D5',
      correctionReason: 'Price change',
      correctedInvoice: { companyId: 'company-1', environment: 'TEST', invoiceNumber: 'FV 1/1/2026', issueDate: new Date('2026-01-02') },
    }));

    const result = await issueInvoice(prisma, 'invoice-1', 'company-1', 'TEST');

    expect(reserve.mock.calls[0]![0].data.invoiceNumber).toBe('KOR 1/1/2026');
    expect(result.xmlString).toContain('8982160168-20260411-5144C4800000-D5');
    expect(result.xmlString).toContain('Price change');
    expect(result.xmlString).toContain('FV 1/1/2026');
  });

  it('refuses to build artifacts from an incomplete snapshot', async () => {
    const { prisma } = buildIssuancePrisma(draft({ company: { nip: '8990001122', addressLine1: 'Street 1' } }));

    await expect(issueInvoice(prisma, 'invoice-1', 'company-1', 'TEST')).rejects.toMatchObject({
      code: 'INVOICE_SNAPSHOT_INCOMPLETE',
      message: 'Issued invoice snapshot is missing seller name',
    });
  });
});

describe('finalizeInvoiceIssuance()', () => {
  it.each([
    ['ISSUING', 1],
    ['ISSUED', 0],
  ])('returns the ISSUED invoice from %s when both files verify', async (status, updates) => {
    const storageDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'ksiegowy-finalize-'));
    const files = await Promise.all(['outgoing_pdf', 'outgoing_xml'].map(async (type) => {
      const filePath = path.join(storageDirectory, type);
      await fs.writeFile(filePath, type);
      return { type, path: filePath, checksum: crypto.createHash('sha256').update(type).digest('hex'), sizeBytes: type.length };
    }));
    const update = vi.fn(async () => ({ status: 'ISSUED' }));
    const prisma = Builder<PrismaClient>()
      .$transaction(vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback({
        $queryRaw: vi.fn(async () => [{ id: 'invoice-1', status }]),
        fileRecord: { findMany: vi.fn(async () => files) },
        invoice: { findUnique: vi.fn(async () => ({ status: 'ISSUED' })), update },
      })) as never)
      .build();

    const result = await finalizeInvoiceIssuance(prisma, 'invoice-1', 'company-1', 'TEST', files[0]!.checksum, files[1]!.checksum);
    await fs.rm(storageDirectory, { recursive: true, force: true });

    expect(result).toEqual({ status: 'ISSUED' });
    expect(update).toHaveBeenCalledTimes(updates);
  });
});
