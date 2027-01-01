import type { KsefEnvironment, PrismaClient } from '@prisma/client';

export const upsertInvoiceKsefState = async (
  prisma: PrismaClient,
  input: {
    invoiceId: string;
    environment: KsefEnvironment;
    status: 'NOT_SENT' | 'QUEUED' | 'SUBMITTED' | 'ACCEPTED' | 'REJECTED' | 'OFFLINE_QUEUED';
    ksefReference?: string | null;
    submittedAt?: Date | null;
    acceptedAt?: Date | null;
    lastSubmissionId?: string | null;
  }
): Promise<void> => {
  if (input.status === 'ACCEPTED' && !input.ksefReference?.trim()) {
    throw new Error('KSeF ACCEPTED state requires a non-empty ksefReference');
  }

  const createData = {
    invoiceId: input.invoiceId,
    environment: input.environment,
    status: input.status,
    ksefReference: input.ksefReference ?? null,
    ...(input.submittedAt !== undefined ? { submittedAt: input.submittedAt } : {}),
    ...(input.acceptedAt !== undefined ? { acceptedAt: input.acceptedAt } : {}),
    ...(input.lastSubmissionId !== undefined ? { lastSubmissionId: input.lastSubmissionId } : {}),
  };
  const updateData = {
    status: input.status,
    ksefReference: input.ksefReference ?? null,
    ...(input.submittedAt !== undefined ? { submittedAt: input.submittedAt } : {}),
    ...(input.acceptedAt !== undefined ? { acceptedAt: input.acceptedAt } : {}),
    ...(input.lastSubmissionId !== undefined ? { lastSubmissionId: input.lastSubmissionId } : {}),
  };

  await prisma.invoiceKsefState.upsert({
    where: {
      invoiceId_environment: {
        invoiceId: input.invoiceId,
        environment: input.environment,
      },
    },
    create: createData,
    update: updateData,
  });
};
