import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import { readAndVerifyStoredFile, StoredFileIntegrityError } from './storage/local-fs.js';

/**
 * The reason is a fixed, client-safe sentence. The raw filesystem error is kept
 * only as `cause` so callers can log it server-side without leaking paths.
 */
export class IssuedInvoiceXmlUnavailableError extends Error {
  public constructor(
    public readonly invoiceId: string,
    public readonly reason: string,
    options?: { cause: unknown },
  ) {
    super(`Issued XML of invoice ${invoiceId} cannot be submitted to KSeF: ${reason}`, options);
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
 *
 * The XML is written as UTF-8 at issuance and the KSeF client encodes the
 * string back to UTF-8, so the decode/encode round trip is byte-exact.
 */
export const loadIssuedInvoiceXml = async (
  prisma: PrismaClient,
  invoiceId: string,
  companyId: string,
  environment: KsefEnvironment,
): Promise<IssuedInvoiceXml> => {
  const xmlRecord = await prisma.fileRecord.findFirst({
    where: { invoiceId, companyId, type: 'outgoing_xml', invoice: { environment, status: 'ISSUED' } },
    orderBy: { createdAt: 'desc' },
    select: { path: true, checksum: true, sizeBytes: true },
  });

  if (!xmlRecord?.checksum) {
    throw new IssuedInvoiceXmlUnavailableError(invoiceId, 'no checksummed XML record exists');
  }

  const xmlBuffer = await readAndVerifyStoredFile(xmlRecord).catch((error: unknown) => {
    throw new IssuedInvoiceXmlUnavailableError(
      invoiceId,
      error instanceof StoredFileIntegrityError ? error.reason : 'stored file missing',
      { cause: error },
    );
  });

  return { xmlString: xmlBuffer.toString('utf8'), xmlChecksum: xmlRecord.checksum };
};
