import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import { createKsefClient, invoiceRejectionStatusCodes } from '@ksiegowy/ksef-client';
import { upsertInvoiceKsefState } from './invoice-ksef-state.service.js';
import { getOrCreateKsefSession, toKsefClientEnvironment } from './ksef-session.service.js';

export class KsefManualReconciliationRequiredError extends Error {
  public readonly statusCode = 409;

  public constructor(message: string) {
    super(message);
    this.name = 'KsefManualReconciliationRequiredError';
  }
}

export interface KsefPollResult {
  status: 'accepted' | 'rejected' | 'pending';
  ksefReferenceNumber?: string;
}

const restoreAcceptedInvoiceStateFromSubmissionHistory = async (
  prisma: PrismaClient,
  input: {
    companyId: string;
    invoiceId: string;
    environment: KsefEnvironment;
    invoiceKsefStatus: string;
    invoiceKsefReference: string | null;
    invoiceKsefAcceptedAt: Date | null;
  }
): Promise<KsefPollResult | null> => {
  const acceptedSubmission = await prisma.ksefSubmission.findFirst({
    where: {
      companyId: input.companyId,
      invoiceId: input.invoiceId,
      environment: input.environment,
      status: 'ACCEPTED',
      ksefReference: { not: null }
    },
    orderBy: [{ acceptedAt: 'desc' }, { attemptNumber: 'desc' }],
    select: {
      ksefReference: true,
      acceptedAt: true
    }
  });

  if (!acceptedSubmission?.ksefReference) {
    return null;
  }

  if (
    input.invoiceKsefStatus !== 'ACCEPTED' ||
    input.invoiceKsefReference !== acceptedSubmission.ksefReference ||
    (input.invoiceKsefAcceptedAt?.getTime() ?? 0) !== (acceptedSubmission.acceptedAt?.getTime() ?? 0)
  ) {
    await upsertInvoiceKsefState(prisma, {
      invoiceId: input.invoiceId,
      environment: input.environment,
      status: 'ACCEPTED',
      ksefReference: acceptedSubmission.ksefReference,
      acceptedAt: acceptedSubmission.acceptedAt ?? input.invoiceKsefAcceptedAt ?? new Date(),
    });
  }

  return {
    status: 'accepted',
    ksefReferenceNumber: acceptedSubmission.ksefReference
  };
};

/**
 * Polls the status of a KSeF submission.
 * Uses sessionReferenceNumber + referenceNumber (v2) from the submission record.
 * Status codes: 100 = processing, 200 = accepted, 400 = rejected
 */
export const pollKsefSubmissionStatus = async (
  prisma: PrismaClient,
  submissionId: string,
  companyId: string,
  encryptionKey: string
): Promise<KsefPollResult> => {
  const submission = await prisma.ksefSubmission.findUnique({
    where: { id: submissionId },
    include: {
      invoice: {
        select: {
          id: true,
          companyId: true,
          environment: true,
          ksefStatus: true,
          ksefReference: true,
          ksefAcceptedAt: true
        }
      }
    }
  });

  if (!submission) throw new Error(`Submission ${submissionId} not found`);

  if (
    submission.companyId !== companyId ||
    submission.invoice.companyId !== companyId ||
    submission.invoice.environment !== submission.environment
  ) {
    throw new Error(`Submission ${submissionId} not found`);
  }

  const restoredAcceptedState = await restoreAcceptedInvoiceStateFromSubmissionHistory(prisma, {
    companyId,
    invoiceId: submission.invoiceId,
    environment: submission.environment,
    invoiceKsefStatus: submission.invoice.ksefStatus,
    invoiceKsefReference: submission.invoice.ksefReference,
    invoiceKsefAcceptedAt: submission.invoice.ksefAcceptedAt
  });

  if (restoredAcceptedState) {
    return restoredAcceptedState;
  }

  if (!submission.referenceNumber || !submission.sessionReferenceNumber) {
    throw new KsefManualReconciliationRequiredError(
      `Submission ${submissionId} has no KSeF session and invoice references; provide them through manual reconciliation before polling`
    );
  }

  const environment = toKsefClientEnvironment(submission.environment);
  const accessToken = await getOrCreateKsefSession(prisma, companyId, encryptionKey, submission.environment);
  const client = createKsefClient({ environment });

  const statusResult = await client.pollInvoiceStatus({
    accessToken,
    sessionRef: submission.sessionReferenceNumber,
    invoiceRef: submission.referenceNumber
  });

  if (statusResult.statusCode === 200) {
    const ksefRef = statusResult.ksefReferenceNumber?.trim() ?? null;
    if (!ksefRef) {
      await prisma.$transaction(async (transactionClient) => {
        await transactionClient.ksefSubmission.update({
          where: { id: submissionId },
          data: {
            status: 'SUBMITTED',
            errorMessage: 'KSeF returned an accepted status without ksefReference; manual reconciliation is required',
          },
        });
        await transactionClient.invoice.update({
          where: { id: submission.invoiceId },
          data: { ksefStatus: 'SUBMITTED' },
        });
        await transactionClient.invoiceKsefState.upsert({
          where: { invoiceId_environment: { invoiceId: submission.invoiceId, environment: submission.environment } },
          create: {
            invoiceId: submission.invoiceId,
            environment: submission.environment,
            status: 'SUBMITTED',
            submittedAt: submission.submittedAt,
            lastSubmissionId: submissionId,
          },
          update: {
            status: 'SUBMITTED',
            submittedAt: submission.submittedAt,
            lastSubmissionId: submissionId,
          },
        });
      });
      return { status: 'pending' };
    }
    const acceptedAt = new Date();

    await prisma.$transaction(async (transactionClient) => {
      await transactionClient.ksefSubmission.update({
        where: { id: submissionId },
        data: { status: 'ACCEPTED', ksefReference: ksefRef, acceptedAt }
      });
      await transactionClient.invoice.update({
        where: { id: submission.invoiceId },
        data: {
          ksefStatus: 'ACCEPTED',
          ksefReference: ksefRef,
          ksefAcceptedAt: acceptedAt,
        },
      });
      await transactionClient.invoiceKsefState.upsert({
        where: { invoiceId_environment: { invoiceId: submission.invoiceId, environment: submission.environment } },
        create: {
          invoiceId: submission.invoiceId,
          environment: submission.environment,
          status: 'ACCEPTED',
          ksefReference: ksefRef,
          acceptedAt,
          lastSubmissionId: submissionId,
        },
        update: {
          status: 'ACCEPTED',
          ksefReference: ksefRef,
          acceptedAt,
          lastSubmissionId: submissionId,
        },
      });
    });

    return { status: 'accepted', ...(ksefRef ? { ksefReferenceNumber: ksefRef } : {}) };
  }

  if (invoiceRejectionStatusCodes.has(statusResult.statusCode)) {
    await prisma.$transaction(async (transactionClient) => {
      await transactionClient.ksefSubmission.update({
        where: { id: submissionId },
        data: { status: 'REJECTED', errorMessage: `Rejected by KSeF (status ${statusResult.statusCode})` }
      });
      await transactionClient.invoice.update({
        where: { id: submission.invoiceId },
        data: { ksefStatus: 'REJECTED' },
      });
      await transactionClient.invoiceKsefState.upsert({
        where: { invoiceId_environment: { invoiceId: submission.invoiceId, environment: submission.environment } },
        create: {
          invoiceId: submission.invoiceId,
          environment: submission.environment,
          status: 'REJECTED',
          lastSubmissionId: submissionId,
        },
        update: {
          status: 'REJECTED',
          lastSubmissionId: submissionId,
        },
      });
    });

    return { status: 'rejected' };
  }

  return { status: 'pending' };
};

export const attachKsefSubmissionReferences = async (
  prisma: PrismaClient,
  invoiceId: string,
  companyId: string,
  selectedEnvironment: KsefEnvironment,
  sessionReferenceNumber: string,
  referenceNumber: string,
): Promise<string> => {
  const normalizedSessionReferenceNumber = sessionReferenceNumber.trim();
  const normalizedReferenceNumber = referenceNumber.trim();
  if (!normalizedSessionReferenceNumber || !normalizedReferenceNumber) {
    throw new Error('Both KSeF sessionReferenceNumber and referenceNumber are required');
  }

  return prisma.$transaction(async (transactionClient) => {
    const lockedInvoice = await transactionClient.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM "Invoice"
      WHERE id = ${invoiceId}
        AND "companyId" = ${companyId}
        AND environment = ${selectedEnvironment}::"KsefEnvironment"
      FOR UPDATE
    `;
    if (lockedInvoice.length === 0) throw new Error(`Invoice ${invoiceId} not found for company ${companyId}`);

    const submission = await transactionClient.ksefSubmission.findFirst({
      where: {
        invoiceId,
        companyId,
        environment: selectedEnvironment,
        status: { in: ['PENDING', 'SUBMITTED', 'ERROR'] },
        ksefReference: null,
      },
      orderBy: { attemptNumber: 'desc' },
    });
    if (!submission) throw new KsefManualReconciliationRequiredError(
      `Invoice ${invoiceId} has no ambiguous KSeF submission to reconcile`
    );

    const updatedSubmission = await transactionClient.ksefSubmission.update({
      where: { id: submission.id },
      data: {
        status: 'SUBMITTED',
        referenceNumber: normalizedReferenceNumber,
        sessionReferenceNumber: normalizedSessionReferenceNumber,
        errorMessage: null,
      },
    });

    await transactionClient.invoice.update({
      where: { id: invoiceId },
      data: { ksefStatus: 'SUBMITTED' },
    });
    await transactionClient.invoiceKsefState.upsert({
      where: { invoiceId_environment: { invoiceId, environment: selectedEnvironment } },
      create: {
        invoiceId,
        environment: selectedEnvironment,
        status: 'SUBMITTED',
        lastSubmissionId: submission.id,
      },
      update: {
        status: 'SUBMITTED',
        lastSubmissionId: submission.id,
      },
    });

    return updatedSubmission.id;
  });
};
