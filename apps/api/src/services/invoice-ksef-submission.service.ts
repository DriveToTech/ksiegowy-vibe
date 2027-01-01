import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import { createKsefClient, KsefClientError } from '@ksiegowy/ksef-client';
import { getOrCreateKsefSession, initKsefSession, toKsefClientEnvironment } from './ksef-session.service.js';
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

export interface KsefSubmitResult {
  referenceNumber: string;
  sessionReferenceNumber: string;
  submissionId: string;
  ksefReference?: string;
}

export class KsefSubmissionConflictError extends Error {
  public readonly statusCode = 409;

  public constructor(message: string) {
    super(message);
    this.name = 'KsefSubmissionConflictError';
  }
}

const getErrorStatusCode = (error: unknown): number | null => {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) {
    return null;
  }

  return typeof error.statusCode === 'number' ? error.statusCode : null;
};

/**
 * Submits an ISSUED invoice to KSeF (v2 flow):
 * - Gets/refreshes a valid accessToken
 * - Opens an online session, sends the encrypted FA(3) XML stored at issuance (checksum verified; requestHash = xmlChecksum), closes the session
 * - Creates a KsefSubmission audit record
 * - Updates invoice.ksefStatus to SUBMITTED
 * - Re-authenticates on 401 and retries once
 */
export const submitInvoiceToKsef = async (
  prisma: PrismaClient,
  invoiceId: string,
  companyId: string,
  encryptionKey: string,
  selectedEnvironment: KsefEnvironment,
  options: { retryOfflineQueue?: boolean } = {},
): Promise<KsefSubmitResult> => {
  const environment = toKsefClientEnvironment(selectedEnvironment);
  const { xmlString, xmlChecksum: requestHash } = await loadIssuedInvoiceXml(prisma, invoiceId, companyId, selectedEnvironment);

  let submissionRecord = await prisma.$transaction(async (transactionClient) => {
    const lockedInvoice = await transactionClient.$queryRaw<Array<{ id: string; ksef_status: string }>>`
      SELECT id, "ksefStatus" AS ksef_status
      FROM "Invoice"
      WHERE id = ${invoiceId}
        AND "companyId" = ${companyId}
        AND environment = ${selectedEnvironment}::"KsefEnvironment"
      FOR UPDATE
    `;

    if (lockedInvoice.length === 0) {
      throw new Error(`Invoice ${invoiceId} not found for company ${companyId}`);
    }

    const currentState = await transactionClient.invoiceKsefState.findUnique({
      where: { invoiceId_environment: { invoiceId, environment: selectedEnvironment } },
      select: { status: true, lastSubmissionId: true },
    });

    const currentStatus = currentState?.status ?? lockedInvoice[0]!.ksef_status;

    if (currentStatus !== 'NOT_SENT') {
      const previousSubmission = currentState?.lastSubmissionId
          ? await transactionClient.ksefSubmission.findUnique({
              where: { id: currentState.lastSubmissionId },
            select: { status: true, externalMutationStarted: true },
          })
        : null;

      if (
        !options.retryOfflineQueue ||
        currentState?.status !== 'OFFLINE_QUEUED' ||
        previousSubmission?.status !== 'ERROR' ||
        previousSubmission?.externalMutationStarted !== false
      ) {
        throw new KsefSubmissionConflictError(
          `Invoice ${invoiceId} already has a KSeF submission in progress or completed for ${selectedEnvironment}`
        );
      }
    }

    const attemptCount = await transactionClient.ksefSubmission.count({
      where: { invoiceId, environment: selectedEnvironment }
    });
    const submission = await transactionClient.ksefSubmission.create({
      data: {
        companyId,
        invoiceId,
        environment: selectedEnvironment,
        attemptNumber: attemptCount + 1,
        status: 'PENDING',
        requestHash,
        externalMutationStarted: false,
        submittedAt: new Date()
      }
    });

    await transactionClient.invoiceKsefState.upsert({
      where: { invoiceId_environment: { invoiceId, environment: selectedEnvironment } },
      create: {
        invoiceId,
        environment: selectedEnvironment,
        status: 'OFFLINE_QUEUED',
        lastSubmissionId: submission.id,
      },
      update: {
        status: 'OFFLINE_QUEUED',
        lastSubmissionId: submission.id,
      },
    });

    return submission;
  });

  const doSubmit = async (accessToken: string) => {
    const client = createKsefClient({ environment });
    return client.submitInvoice({ accessToken, xml: xmlString });
  };

  let externalMutationStarted = false;

  try {
    let accessToken = await getOrCreateKsefSession(prisma, companyId, encryptionKey, selectedEnvironment);
    let sendResult;

    try {
      await prisma.ksefSubmission.update({
        where: { id: submissionRecord.id },
        data: { externalMutationStarted: true },
      });
      externalMutationStarted = true;
      sendResult = await doSubmit(accessToken);
    } catch (err: unknown) {
      // Only a definite HTTP 401 proves KSeF rejected the request before processing it, so
      // re-authenticating and resending is safe. A missing statusCode (network failure) is an
      // ambiguous outcome: the invoice may already be accepted, so externalMutationStarted stays true.
      const isUnauthorized = err instanceof KsefClientError && err.statusCode === 401;

      if (isUnauthorized) {
        await prisma.ksefSubmission.update({
          where: { id: submissionRecord.id },
          data: { externalMutationStarted: false },
        });
        externalMutationStarted = false;
        accessToken = await initKsefSession(prisma, companyId, encryptionKey, selectedEnvironment);
        await prisma.ksefSubmission.update({
          where: { id: submissionRecord.id },
          data: { externalMutationStarted: true },
        });
        externalMutationStarted = true;
        sendResult = await doSubmit(accessToken);
      } else {
        throw err;
      }
    }

    submissionRecord = await prisma.$transaction(async (transactionClient) => {
      const updatedSubmission = await transactionClient.ksefSubmission.update({
        where: { id: submissionRecord.id },
        data: {
          status: 'SUBMITTED',
          referenceNumber: sendResult.invoiceRef,
          sessionReferenceNumber: sendResult.sessionRef,
          httpStatusCode: 202
        }
      });

      await transactionClient.invoiceKsefState.upsert({
        where: { invoiceId_environment: { invoiceId, environment: selectedEnvironment } },
        create: {
          invoiceId,
          environment: selectedEnvironment,
          status: 'SUBMITTED',
          submittedAt: updatedSubmission.submittedAt ?? new Date(),
          lastSubmissionId: updatedSubmission.id,
        },
        update: {
          status: 'SUBMITTED',
          submittedAt: updatedSubmission.submittedAt ?? new Date(),
          lastSubmissionId: updatedSubmission.id,
        },
      });

      return updatedSubmission;
    });

    // The client polls KSeF before closing the session, so ksefReferenceNumber may already be available.
    const ksefReference = sendResult.ksefReferenceNumber?.trim() || undefined;

    if (ksefReference) {
      const acceptedAt = new Date();
      await prisma.$transaction(async (transactionClient) => {
        await transactionClient.ksefSubmission.update({
          where: { id: submissionRecord.id },
          data: { status: 'ACCEPTED', ksefReference, acceptedAt }
        });
        // LEGACY: parallel write for rollout compatibility
        await transactionClient.invoice.update({
          where: { id: invoiceId },
          data: { ksefStatus: 'ACCEPTED', ksefReference, ksefAcceptedAt: acceptedAt }
        });
        await transactionClient.invoiceKsefState.upsert({
          where: { invoiceId_environment: { invoiceId, environment: selectedEnvironment } },
          create: {
            invoiceId,
            environment: selectedEnvironment,
            status: 'ACCEPTED',
            ksefReference,
            submittedAt: submissionRecord.submittedAt ?? new Date(),
            acceptedAt,
            lastSubmissionId: submissionRecord.id,
          },
          update: {
            status: 'ACCEPTED',
            ksefReference,
            submittedAt: submissionRecord.submittedAt ?? new Date(),
            acceptedAt,
            lastSubmissionId: submissionRecord.id,
          },
        });
      });
    } else {
        // LEGACY: parallel write for rollout compatibility
        await prisma.invoice.update({
          where: { id: invoiceId },
          data: { ksefStatus: 'SUBMITTED', ksefSubmittedAt: new Date() }
        });
    }

    return {
      referenceNumber: sendResult.invoiceRef,
      sessionReferenceNumber: sendResult.sessionRef,
      submissionId: submissionRecord.id,
      ...(ksefReference ? { ksefReference } : {})
    };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    const canRetrySafely = !externalMutationStarted;
    const storedErrorMessage = canRetrySafely
      ? errorMessage
      : `Ambiguous KSeF submission outcome: ${errorMessage}`;
    const invoiceKsefStatus = canRetrySafely ? 'OFFLINE_QUEUED' : 'SUBMITTED';
    const submissionStatus = canRetrySafely ? 'ERROR' : 'PENDING';

    await prisma.$transaction(async (transactionClient) => {
      await transactionClient.ksefSubmission.update({
        where: { id: submissionRecord.id },
        data: {
          status: submissionStatus,
          errorMessage: storedErrorMessage,
          httpStatusCode: getErrorStatusCode(err)
        }
      });

      // LEGACY: parallel write for rollout compatibility
      await transactionClient.invoice.update({
        where: { id: invoiceId },
        data: { ksefStatus: invoiceKsefStatus }
      });

      await transactionClient.invoiceKsefState.upsert({
        where: { invoiceId_environment: { invoiceId, environment: selectedEnvironment } },
        create: {
          invoiceId,
          environment: selectedEnvironment,
          status: invoiceKsefStatus,
          lastSubmissionId: submissionRecord.id,
        },
        update: {
          status: invoiceKsefStatus,
          lastSubmissionId: submissionRecord.id,
        },
      });
    });

    throw err;
  }
};
