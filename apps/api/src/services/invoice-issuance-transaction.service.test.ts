import type { PrismaClient } from '@prisma/client';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Fa3ContractError } from '@ksiegowy/fa3-xml';
import * as Fa3Xml from '@ksiegowy/fa3-xml';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@ksiegowy/fa3-xml', async (importOriginal) => {
  const original = await importOriginal<typeof Fa3Xml>();
  return { ...original, buildFa3Xml: vi.fn(original.buildFa3Xml) };
});

import { finalizeInvoiceIssuance, issueInvoice } from './invoice-issuance-transaction.service.js';

const createdStorageDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    createdStorageDirectories.splice(0).map((directory) =>
      fs.rm(directory, { recursive: true, force: true })
    )
  );
});

describe('issueInvoice()', () => {
  const buildPrismaWithReservedInvoice = (lineQuantity: string) => {
    const reservedInvoice = {
      id: 'invoice-1',
      companyId: 'company-1',
      environment: 'TEST',
      status: 'ISSUING',
      invoiceType: 'VAT',
      invoiceNumber: 'FV 1/1/2026',
      issueDate: new Date('2026-01-10'),
      sellerName: 'Seller',
      sellerNip: '8990001122',
      sellerAddress1: 'Street 1',
      buyerName: 'Buyer',
      buyerNip: null,
      buyerAddress1: 'Street 2',
      paymentMethod: 'CASH',
      lines: [{ name: 'Service', quantity: lineQuantity, unitNetPrice: '100.00', vatRate: '23', unit: 'szt' }],
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (transactionClient: unknown) => Promise<unknown>) => callback({
        $queryRaw: vi.fn(async () => [{ id: 'invoice-1' }]),
        invoice: {
          findUnique: vi.fn(async () => ({
            ...reservedInvoice,
            status: 'DRAFT',
            invoiceNumber: 'FV 1/1/2026',
            company: { invoiceNumberPattern: null },
            contractor: { nip: null, countryCode: 'DE' },
          })),
          update: vi.fn(async () => reservedInvoice),
        },
      })),
      invoice: { update: vi.fn(async () => reservedInvoice) },
    } as unknown as PrismaClient;
    return prisma;
  };

  it('keeps a FA(3) totals mismatch as a 500 domain error with the original message', async () => {
    vi.mocked(Fa3Xml.buildFa3Xml).mockImplementationOnce(() => {
      throw new Fa3ContractError('INVOICE_TOTALS_MISMATCH', 'Invoice totals do not match FA(3) rounding assumptions: totalNet');
    });

    await expect(issueInvoice(buildPrismaWithReservedInvoice('1'), 'invoice-1', 'company-1', 'TEST')).rejects.toMatchObject({
      code: 'INVOICE_TOTALS_MISMATCH',
      statusCode: 500,
      message: 'Invoice totals do not match FA(3) rounding assumptions: totalNet',
    });
  });

  it('keeps other FA(3) contract failures as a 500 INVOICE_XML_INVALID with the original message', async () => {
    await expect(issueInvoice(buildPrismaWithReservedInvoice('not-a-number'), 'invoice-1', 'company-1', 'TEST')).rejects.toMatchObject({
      code: 'INVOICE_XML_INVALID',
      statusCode: 500,
      message: expect.stringContaining('Invalid decimal value'),
    });
  });

  it('commits stale ISSUING recovery as DRAFT without allocating another number', async () => {
    const invoiceUpdate = vi.fn(async () => ({}));
    const staleInvoice = {
      id: 'invoice-1',
      status: 'ISSUING',
      invoiceNumber: 'FV 1/9/2026',
      issuingStartedAt: new Date(Date.now() - 10 * 60 * 1000),
      updatedAt: new Date(Date.now() - 10 * 60 * 1000),
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (transactionClient: unknown) => Promise<unknown>) => callback({
        $queryRaw: vi.fn(async () => [{ id: 'invoice-1' }]),
        invoice: {
          findUnique: vi.fn(async () => staleInvoice),
          update: invoiceUpdate,
        },
        fileRecord: {
          findMany: vi.fn(async () => []),
        },
      })),
    } as unknown as PrismaClient;

    await expect(issueInvoice(prisma, 'invoice-1', 'company-1', 'TEST')).rejects.toThrow(
      expect.objectContaining({ code: 'INVOICE_ISSUANCE_STALE', message: 'Invoice invoice-1 issuance was stale and reset to DRAFT; retry issuance' }),
    );
    expect(invoiceUpdate).toHaveBeenCalledWith({
      where: { id: 'invoice-1' },
      data: { status: 'DRAFT', issuedAt: null, issuingStartedAt: null },
    });
  });

  it('rejects a concurrent fresh ISSUING request instead of becoming a second writer', async () => {
    const invoiceUpdate = vi.fn();
    const prisma = {
      $transaction: vi.fn(async (callback: (transactionClient: unknown) => Promise<unknown>) => callback({
        $queryRaw: vi.fn(async () => [{ id: 'invoice-1' }]),
        invoice: {
          findUnique: vi.fn(async () => ({
            id: 'invoice-1',
            status: 'ISSUING',
            invoiceNumber: 'FV 1/9/2026',
            issuingStartedAt: new Date(),
            updatedAt: new Date(),
          })),
          update: invoiceUpdate,
        },
        fileRecord: {
          findMany: vi.fn(),
        },
      })),
    } as unknown as PrismaClient;

    await expect(issueInvoice(prisma, 'invoice-1', 'company-1', 'TEST')).rejects.toThrow(
      expect.objectContaining({ code: 'INVOICE_ISSUANCE_IN_PROGRESS', message: 'Invoice invoice-1 issuance is already in progress' }),
    );
    expect(invoiceUpdate).not.toHaveBeenCalled();
  });

  it('rejects a buyer whose NIP fails the checksum', async () => {
    const prisma = {
      $transaction: vi.fn(async (callback: (transactionClient: unknown) => Promise<unknown>) => callback({
        $queryRaw: vi.fn(async () => [{ id: 'invoice-1' }]),
        invoice: {
          findUnique: vi.fn(async () => ({
            id: 'invoice-1',
            status: 'DRAFT',
            lines: [{ id: 'line-1' }],
            contractor: { nip: '1234567890', countryCode: 'PL' },
          })),
        },
      })),
    } as unknown as PrismaClient;

    await expect(issueInvoice(prisma, 'invoice-1', 'company-1', 'TEST')).rejects.toThrow(expect.objectContaining({ code: 'INVOICE_BUYER_NIP_INVALID', message: 'Invalid buyer NIP' }));
  });

  it('does not apply the NIP checksum to a foreign buyer tax id', async () => {
    const prisma = {
      $transaction: vi.fn(async (callback: (transactionClient: unknown) => Promise<unknown>) => callback({
        $queryRaw: vi.fn(async () => [{ id: 'invoice-1' }]),
        invoice: {
          findUnique: vi.fn(async () => ({
            id: 'invoice-1',
            status: 'DRAFT',
            invoiceType: 'KOR',
            correctedInvoiceId: null,
            lines: [{ id: 'line-1' }],
            contractor: { nip: 'DE123456789', countryCode: 'DE' },
          })),
        },
      })),
    } as unknown as PrismaClient;

    await expect(issueInvoice(prisma, 'invoice-1', 'company-1', 'TEST')).rejects.toThrow('KOR invoice is missing correctedInvoiceId');
  });
});

describe('finalizeInvoiceIssuance()', () => {
  it('does not mark ISSUING as ISSUED when a file is missing or corrupt', async () => {
    const storageDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'ksiegowy-storage-'));
    createdStorageDirectories.push(storageDirectory);
    const corruptPdfPath = path.join(storageDirectory, 'invoice.pdf');
    await fs.writeFile(corruptPdfPath, 'corrupt pdf');

    const invoiceUpdate = vi.fn();
    const prisma = {
      $transaction: vi.fn(async (callback: (transactionClient: unknown) => Promise<unknown>) => callback({
        $queryRaw: vi.fn(async () => [{ id: 'invoice-1', status: 'ISSUING' }]),
        fileRecord: {
          findMany: vi.fn(async () => [
            {
              type: 'outgoing_pdf',
              path: corruptPdfPath,
              checksum: 'expected-pdf-checksum',
              sizeBytes: 10,
            },
            {
              type: 'outgoing_xml',
              path: path.join(storageDirectory, 'missing.xml'),
              checksum: 'expected-xml-checksum',
              sizeBytes: 10,
            },
          ]),
        },
        invoice: {
          findUnique: vi.fn(),
          update: invoiceUpdate,
        },
      })),
    } as unknown as PrismaClient;

    await expect(
      finalizeInvoiceIssuance(
        prisma,
        'invoice-1',
        'company-1',
        'TEST',
        'expected-pdf-checksum',
        'expected-xml-checksum',
      )
    ).rejects.toThrow(expect.objectContaining({ code: 'INVOICE_ISSUANCE_ARTIFACTS_MISSING', message: 'Invoice artifacts are not both persisted; invoice remains ISSUING' }));
    expect(invoiceUpdate).not.toHaveBeenCalled();
  });
});
