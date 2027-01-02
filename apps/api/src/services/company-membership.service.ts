import { Prisma, type PrismaClient } from '@prisma/client';
import type { UpdateMemberRoleBody } from '@ksiegowy/types';
import { CompanyDomainError } from '../lib/company-domain-error.js';

const memberInclude = { user: { select: { id: true, email: true, name: true, avatarUrl: true } } } as const;

interface MembershipKey { companyId: string; userId: string }

/**
 * Runs a membership change while guaranteeing at least one ADMIN remains in the company.
 * Serializable isolation: two concurrent demotions of the last two admins cannot both commit
 * (the loser fails with a serialization error and gets 409).
 */
const changeMembershipKeepingAdministrator = <Result>(
  prisma: PrismaClient,
  { companyId, userId }: MembershipKey,
  nextRole: UpdateMemberRoleBody['role'] | null,
  applyChange: (transaction: Prisma.TransactionClient) => Promise<Result>
): Promise<Result> =>
  prisma
    .$transaction(
      async (transaction) => {
        const target = await transaction.companyMembership.findUnique({
          where: { companyId_userId: { companyId, userId } }
        });
        if (!target) throw new CompanyDomainError(404, 'Member not found');

        if (target.role === 'ADMIN' && nextRole !== 'ADMIN') {
          const administratorCount = await transaction.companyMembership.count({ where: { companyId, role: 'ADMIN' } });
          if (administratorCount <= 1) {
            throw new CompanyDomainError(409, 'Cannot remove or demote the last ADMIN of the company');
          }
        }

        return applyChange(transaction);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
    .catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new CompanyDomainError(409, 'Concurrent membership change, retry the request');
      }
      throw error;
    });

export const listCompanyMembers = (prisma: PrismaClient, companyId: string) =>
  prisma.companyMembership.findMany({
    where: { companyId },
    include: memberInclude,
    orderBy: { createdAt: 'asc' }
  });

export const changeMemberRole = (prisma: PrismaClient, key: MembershipKey, role: UpdateMemberRoleBody['role']) =>
  changeMembershipKeepingAdministrator(prisma, key, role, (transaction) =>
    transaction.companyMembership.update({
      where: { companyId_userId: key },
      data: { role },
      include: memberInclude
    })
  );

export const removeMember = (prisma: PrismaClient, key: MembershipKey) =>
  changeMembershipKeepingAdministrator(prisma, key, null, (transaction) =>
    transaction.companyMembership.delete({ where: { companyId_userId: key } })
  );
