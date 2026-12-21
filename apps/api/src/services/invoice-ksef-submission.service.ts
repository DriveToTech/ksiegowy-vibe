import type { PrismaClient } from '@prisma/client';
import { readAndVerifyStoredFile } from './storage/local-fs.js';

export class IssuedInvoiceXmlUnavailableError extends Error {
  public readonly statusCode = 409;

  public constructor(invoiceId: string, reason: string) {
    super(`Issued XML of invoice ${invoiceId} cannot be submitted to KSeF: ${reason}`);
    this.name = 'IssuedInvoiceXmlUnavailableError';
  }
}

export interface IssuedInvoiceXml {
  xmlString: string;
  xmlChecksum: string;
}

/**
 * KSeF must receive exactly the checksummed XML archived at issuance, so the
 * legally binding document never differs from the stored XML and PDF.
 */
export const loadIssuedInvoiceXml = async (
  prisma: PrismaClient,
  invoiceId: string,
  companyId: string,
): Promise<IssuedInvoiceXml> => {
  const xmlRecord = await prisma.fileRecord.findFirst({
    where: { invoiceId, companyId, type: 'outgoing_xml' },
    orderBy: { createdAt: 'desc' },
    select: { path: true, checksum: true, sizeBytes: true },
  });

  if (!xmlRecord?.checksum) {
    throw new IssuedInvoiceXmlUnavailableError(invoiceId, 'no checksummed outgoing_xml record exists');
  }

  const xmlBuffer = await readAndVerifyStoredFile(xmlRecord).catch((error: unknown) => {
    throw new IssuedInvoiceXmlUnavailableError(invoiceId, error instanceof Error ? error.message : String(error));
  });

  return { xmlString: xmlBuffer.toString('utf8'), xmlChecksum: xmlRecord.checksum };
};
