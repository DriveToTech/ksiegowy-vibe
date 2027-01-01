import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { startOcrPipeline } from './ocr/process.js';
import { saveFile } from './storage/local-fs.js';

export class IncomingInvoiceUploadService {
  public constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: FastifyBaseLogger,
    private readonly storageBase: string,
  ) {}

  /** Creates the invoice, stores its scan and starts OCR. The invoice is removed when the scan cannot be stored. */
  public async uploadInvoice({ companyId, environment, mimeType, data }: {
    companyId: string;
    environment: KsefEnvironment;
    mimeType: string;
    data: Buffer;
  }) {
    const incoming = await this.prisma.incomingInvoice.create({
      data: {
        companyId,
        environment,
        status: 'UPLOADED',
      },
      include: { contractor: { select: { id: true, name: true, nip: true } }, fileRecords: true },
    });

    await saveFile(this.prisma, {
      companyId,
      incomingInvoiceId: incoming.id,
      type: 'incoming_scan',
      ext: mimeType === 'application/pdf' ? 'pdf' : mimeType.split('/')[1] ?? 'bin',
      mimeType,
      data,
      storageBase: this.storageBase,
      environment,
    }).catch(async (error: unknown) => {
      await this.prisma.incomingInvoice.delete({ where: { id: incoming.id } }).catch(() => undefined);
      throw error;
    });

    // Fire-and-forget OCR
    startOcrPipeline(this.prisma, incoming.id, this.logger);

    this.logger.info({ incomingInvoiceId: incoming.id, companyId, mimeType }, 'Incoming invoice uploaded, OCR started');

    return incoming;
  }
}
