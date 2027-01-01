import { createHash } from 'node:crypto';
import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { buildInvoiceDetailInclude, resolveInvoiceKsefState } from './invoice-detail-query.js';
import { assertInvoiceEnvironmentAccess } from './invoice-environment-access.js';

export type DatabaseInvoiceCorrectionMode = 'CANCELLATION' | 'FORMAL';

export interface CorrectionRequest {
  reason?: string;
  impactType?: '1' | '2' | '3';
  correctionMode?: 'cancellation' | 'formal';
  correctedInvoiceNumber?: string;
}

export interface CreateCorrectionInput {
  companyId: string;
  invoiceId: string;
  environment: KsefEnvironment;
  request: CorrectionRequest;
}

export const requireAcceptedKsefReference = (state: {
  status: string;
  ksefReference: string | null;
}): string => {
  if (state.status !== 'ACCEPTED' || !state.ksefReference?.trim()) {
    throw new InvoiceDomainError('KSEF_REFERENCE_NOT_ACCEPTED', 'Accepted invoice is missing its KSeF reference');
  }

  return state.ksefReference;
};

export const mapCorrectionModeToDatabase = (
  correctionMode: CorrectionRequest['correctionMode'] | undefined
): DatabaseInvoiceCorrectionMode => {
  return correctionMode === 'formal' ? 'FORMAL' : 'CANCELLATION';
};

export const getCorrectionAmountPrefix = (correctionMode: DatabaseInvoiceCorrectionMode): '' | '-' => {
  return correctionMode === 'FORMAL' ? '' : '-';
};

export const normalizeCorrectionRequest = (
  input: CorrectionRequest,
  originalInvoiceNumber: string | null,
): {
  correctionMode: DatabaseInvoiceCorrectionMode;
  correctedInvoiceNumber: string | null;
  correctionReason: string | null;
  amountPrefix: '' | '-';
} => {
  const normalizedCorrectedInvoiceNumber = input.correctedInvoiceNumber?.trim();
  const normalizedReason = input.reason?.trim();
  const correctionMode = mapCorrectionModeToDatabase(input.correctionMode);

  if (correctionMode === 'FORMAL' && !normalizedCorrectedInvoiceNumber && !normalizedReason) {
    throw new InvoiceDomainError('CORRECTION_INPUT_INVALID', 'Formal correction requires correctedInvoiceNumber or reason');
  }

  if (
    correctionMode === 'FORMAL' &&
    normalizedCorrectedInvoiceNumber !== undefined &&
    originalInvoiceNumber !== null &&
    normalizedCorrectedInvoiceNumber === originalInvoiceNumber
  ) {
    throw new InvoiceDomainError('CORRECTION_NUMBER_MUST_DIFFER', 'Corrected invoice number must differ from the original invoice number');
  }

  if (correctionMode === 'CANCELLATION' && normalizedCorrectedInvoiceNumber !== undefined) {
    throw new InvoiceDomainError('CORRECTION_INPUT_INVALID', 'correctedInvoiceNumber is only supported for formal corrections');
  }

  const correctionReason = correctionMode === 'FORMAL' && normalizedCorrectedInvoiceNumber !== undefined
    ? [
        originalInvoiceNumber !== null
          ? `Korekta numeru faktury: bylo ${originalInvoiceNumber}, powinno byc ${normalizedCorrectedInvoiceNumber}`
          : `Korekta numeru faktury: powinno byc ${normalizedCorrectedInvoiceNumber}`,
        normalizedReason,
      ].filter((value): value is string => value !== undefined && value !== '').join('. ')
    : normalizedReason ?? null;

  return {
    correctionMode,
    correctedInvoiceNumber: normalizedCorrectedInvoiceNumber ?? null,
    correctionReason,
    amountPrefix: getCorrectionAmountPrefix(correctionMode),
  };
};

export class InvoiceCorrectionService {
  public constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: FastifyBaseLogger,
  ) {}

  /**
   * Creates a KOR (correction) draft for an invoice accepted by KSeF. Repeating
   * the same request returns the draft created by the first one.
   */
  public async createCorrection({ companyId, invoiceId, environment, request }: CreateCorrectionInput) {
    const original = assertInvoiceEnvironmentAccess(
      await this.prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: buildInvoiceDetailInclude(environment)
      }),
      companyId,
      environment,
    );

    const originalKsefState = resolveInvoiceKsefState(original);

    if (originalKsefState.status !== 'ACCEPTED') {
      throw new InvoiceDomainError(
        'INVOICE_NOT_ACCEPTED_BY_KSEF',
        `Only invoices accepted by KSeF can be corrected (current KSeF status: ${originalKsefState.status})`,
        { isCodeHidden: true },
      );
    }

    const originalKsefReference = requireAcceptedKsefReference(originalKsefState);

    const { impactType } = request;
    const normalizedCorrection = normalizeCorrectionRequest(request, original.invoiceNumber);

    // Formal corrections keep the financial values unchanged. Cancellation-style
    // corrections negate them to reverse the original invoice effect.
    const correctionLines = original.lines.map((line) => ({
      position: line.position,
      name: line.name,
      unit: line.unit ?? 'szt',
      quantity: line.quantity.toString(),
      unitNetPrice: `${normalizedCorrection.amountPrefix}${line.unitNetPrice.toString()}`,
      vatRate: line.vatRate,
      netValue: `${normalizedCorrection.amountPrefix}${line.netValue.toString()}`,
      vatValue: `${normalizedCorrection.amountPrefix}${line.vatValue.toString()}`,
      grossValue: `${normalizedCorrection.amountPrefix}${line.grossValue.toString()}`
    }));

    const correctionVatBreakdown = original.vatBreakdown.map((vatSummary) => ({
      vatRate: vatSummary.vatRate,
      netAmount: `${normalizedCorrection.amountPrefix}${vatSummary.netAmount.toString()}`,
      vatAmount: `${normalizedCorrection.amountPrefix}${vatSummary.vatAmount.toString()}`
    }));

    const correctionRequestHash = createHash('sha256')
      .update(JSON.stringify({
        companyId,
        environment,
        originalInvoiceId: original.id,
        correctionMode: normalizedCorrection.correctionMode,
        correctedInvoiceNumber: normalizedCorrection.correctedInvoiceNumber,
        correctionReason: normalizedCorrection.correctionReason,
        correctionImpactType: impactType ?? null,
      }))
      .digest('hex');

    const isUniqueConstraintViolation = (error: unknown): boolean => {
      if (typeof error !== 'object' || error === null || !('code' in error)) return false;
      return error.code === 'P2002';
    };

    let correctionWasAlreadyCreated = false;
    let correction: typeof original | null;

    try {
      correction = await this.prisma.$transaction(async (transactionClient) => {
        const existingCorrection = await transactionClient.invoice.findUnique({
          where: { correctionRequestHash },
          include: buildInvoiceDetailInclude(environment),
        });

        if (existingCorrection) {
          correctionWasAlreadyCreated = true;
          return existingCorrection;
        }

        const lockedOriginal = await transactionClient.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM "Invoice"
          WHERE id = ${invoiceId}
            AND "companyId" = ${companyId}
            AND environment = ${environment}::"KsefEnvironment"
          FOR UPDATE
        `;

        if (lockedOriginal.length === 0) {
          throw new InvoiceDomainError('INVOICE_NOT_FOUND', 'Invoice not found', { isCodeHidden: true });
        }

        return transactionClient.invoice.create({
          data: {
            companyId,
            environment,
            contractorId: original.contractorId,
            invoiceType: 'KOR',
            issueDate: new Date(),
            paymentMethod: original.paymentMethod,
            currency: original.currency,
            correctedInvoiceId: original.id,
            correctedKsefRef: originalKsefReference,
            correctionRequestHash,
            correctedInvoiceNumber: normalizedCorrection.correctedInvoiceNumber,
            correctionMode: normalizedCorrection.correctionMode,
            correctionReason: normalizedCorrection.correctionReason,
            correctionImpactType: impactType ?? null,
            sellerName: original.sellerName,
            sellerNip: original.sellerNip,
            sellerAddress1: original.sellerAddress1,
            sellerAddress2: original.sellerAddress2,
            buyerName: original.buyerName,
            buyerNip: original.buyerNip,
            buyerAddress1: original.buyerAddress1,
            buyerAddress2: original.buyerAddress2,
            buyerCountry: original.buyerCountry,
            totalNet: `${normalizedCorrection.amountPrefix}${original.totalNet.toString()}`,
            totalVat: `${normalizedCorrection.amountPrefix}${original.totalVat.toString()}`,
            totalGross: `${normalizedCorrection.amountPrefix}${original.totalGross.toString()}`,
            notes: normalizedCorrection.correctionMode === 'FORMAL' && normalizedCorrection.correctedInvoiceNumber !== null
              ? `Korekta formalna faktury ${original.invoiceNumber ?? invoiceId}. Prawidlowy numer: ${normalizedCorrection.correctedInvoiceNumber}`
              : `Korekta faktury ${original.invoiceNumber ?? invoiceId}`,
            lines: { create: correctionLines },
            vatBreakdown: { create: correctionVatBreakdown }
          },
          include: buildInvoiceDetailInclude(environment),
        });
      });
    } catch (error: unknown) {
      if (!isUniqueConstraintViolation(error)) throw error;

      correction = await this.prisma.invoice.findUnique({
        where: { correctionRequestHash },
        include: buildInvoiceDetailInclude(environment),
      });
      correctionWasAlreadyCreated = true;

      if (!correction) throw error;
    }

    if (!correction) throw new Error('Correction invoice was not created');

    this.logger.info(
      { correctionId: correction.id, originalId: invoiceId, companyId, correctionWasAlreadyCreated },
      correctionWasAlreadyCreated ? 'KOR correction invoice already existed' : 'KOR correction invoice created'
    );

    return { correction, wasAlreadyCreated: correctionWasAlreadyCreated };
  }
}
