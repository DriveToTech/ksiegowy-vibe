import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import type { KsefQueueEntry } from '@ksiegowy/types';
import { IssuedInvoiceXmlUnavailableError, submitInvoiceToKsef } from './invoice-ksef-submission.service.js';
import { pollKsefSubmissionStatus } from './ksef-submission-status.service.js';

const reconcilePendingKsefSubmissions = async (
  prisma: PrismaClient,
  encryptionKey: string,
  logger: { info: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void },
): Promise<void> => {
  const pendingSubmissions = await prisma.ksefSubmission.findMany({
    where: { status: 'PENDING' },
    select: {
      id: true,
      companyId: true,
      invoiceId: true,
      environment: true,
      referenceNumber: true,
      sessionReferenceNumber: true,
    },
  });

  for (const submission of pendingSubmissions) {
    if (!submission.referenceNumber || !submission.sessionReferenceNumber) {
      await prisma.ksefSubmission.update({
        where: { id: submission.id },
        data: {
          errorMessage: 'Manual reconciliation required: KSeF references were not persisted before the process stopped',
        },
      });
      logger.error(
        { submissionId: submission.id, invoiceId: submission.invoiceId },
        'KSeF pending submission requires manual reconciliation; it was not resubmitted',
      );
      continue;
    }

    await pollKsefSubmissionStatus(prisma, submission.id, submission.companyId, encryptionKey)
      .then((result) => logger.info(
        { submissionId: submission.id, invoiceId: submission.invoiceId, status: result.status },
        'KSeF pending submission reconciled',
      ))
      .catch((error: unknown) => logger.error(
        { submissionId: submission.id, invoiceId: submission.invoiceId, error: error instanceof Error ? error.message : String(error) },
        'KSeF pending submission reconciliation failed; it was not resubmitted',
      ));
  }
};

export const blockedStoredXmlErrorPrefix = 'Stored XML unavailable: ';

/**
 * Finds all OFFLINE_QUEUED invoices across all companies and retries submission.
 * Called by the hourly cron job. Silently skips companies without a KSeF token.
 */
export const retryOfflineQueue = async (
  prisma: PrismaClient,
  encryptionKey: string,
  logger: { info: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void }
): Promise<void> => {
  await reconcilePendingKsefSubmissions(prisma, encryptionKey, logger);

  const queuedStates = await prisma.invoiceKsefState.findMany({
    where: { status: 'OFFLINE_QUEUED' },
    include: {
      lastSubmission: { select: { id: true, status: true, externalMutationStarted: true, errorMessage: true } },
      invoice: { select: { id: true, companyId: true } },
    }
  });

  if (queuedStates.length === 0) return;

  logger.info({ count: queuedStates.length }, 'KSeF offline retry: processing queued invoices');

  for (const queuedState of queuedStates) {
    const invoice = queuedState.invoice;

    if (
      queuedState.lastSubmission?.status === 'PENDING' ||
      queuedState.lastSubmission?.externalMutationStarted
    ) {
      logger.error(
        { invoiceId: invoice.id },
        'KSeF offline retry: submission has an ambiguous outcome and was not retried'
      );
      continue;
    }

    await submitInvoiceToKsef(
      prisma,
      invoice.id,
      invoice.companyId,
      encryptionKey,
      queuedState.environment,
      { retryOfflineQueue: true },
    )
      .then(() => logger.info({ invoiceId: invoice.id }, 'KSeF offline retry: submission succeeded'))
      .catch(async (error: unknown) => {
        if (!(error instanceof IssuedInvoiceXmlUnavailableError)) {
          logger.error({ invoiceId: invoice.id, err: error }, 'KSeF offline retry: submission failed');
          return;
        }

        // Surface the block on the queue and log it only when the reason changes, so the hourly cron stays quiet.
        const blockedMessage = `${blockedStoredXmlErrorPrefix}${error.reason}`;
        if (!queuedState.lastSubmission || queuedState.lastSubmission.errorMessage === blockedMessage) return;

        await prisma.ksefSubmission.update({
          where: { id: queuedState.lastSubmission.id },
          data: { errorMessage: blockedMessage },
        });
        logger.error(
          { invoiceId: invoice.id, reason: error.reason, cause: error.cause instanceof Error ? error.cause.message : undefined },
          'KSeF offline retry: stored XML is unavailable; invoice stays queued until the artifact is restored',
        );
      });
  }
};

/** Invoices waiting for KSeF in one environment, with the reason of a blocked one. */
export const listOfflineQueue = async (
  prisma: PrismaClient,
  { companyId, environment }: { companyId: string; environment: KsefEnvironment }
): Promise<KsefQueueEntry[]> => {
  const queuedStates = await prisma.invoiceKsefState.findMany({
    where: {
      environment,
      status: 'OFFLINE_QUEUED',
      invoice: { companyId, environment }
    },
    orderBy: { updatedAt: 'asc' },
    select: {
      status: true,
      lastSubmission: { select: { errorMessage: true } },
      invoice: {
        select: {
          id: true,
          invoiceNumber: true,
          issueDate: true,
          totalGross: true,
          currency: true,
          updatedAt: true
        }
      }
    }
  });

  return queuedStates.map((state) => ({
    id: state.invoice.id,
    invoiceNumber: state.invoice.invoiceNumber,
    issueDate: state.invoice.issueDate.toISOString().slice(0, 10),
    totalGross: state.invoice.totalGross.toString(),
    currency: state.invoice.currency,
    ksefStatus: 'OFFLINE_QUEUED',
    blockedReason: state.lastSubmission?.errorMessage?.startsWith(blockedStoredXmlErrorPrefix)
      ? state.lastSubmission.errorMessage.slice(blockedStoredXmlErrorPrefix.length)
      : null,
    updatedAt: state.invoice.updatedAt.toISOString()
  }));
};
