import crypto from 'node:crypto';
import { Prisma, type CompanyMembershipRole, type PrismaClient } from '@prisma/client';
import { CompanyDomainError } from '../lib/company-domain-error.js';

export const createCompanyInvite = async (
  prisma: PrismaClient,
  { companyId, email, role }: { companyId: string; email: string; role: CompanyMembershipRole }
) => {
  // Prevent inviting existing members
  const existingUser = await prisma.user.findUnique({ where: { email } });
  if (existingUser) {
    const alreadyMember = await prisma.companyMembership.findUnique({
      where: { companyId_userId: { companyId, userId: existingUser.id } }
    });
    if (alreadyMember) {
      throw new CompanyDomainError(409, 'User is already a member of this company');
    }
  }

  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  return prisma.userInvite.create({
    data: { companyId, email, role, token, expiresAt }
  });
};

export const acceptCompanyInvite = async (prisma: PrismaClient, { token, userId }: { token: string; userId: string }) => {
  const invite = await prisma.userInvite.findUnique({ where: { token } });

  if (!invite) throw new CompanyDomainError(404, 'Invite not found or already used');
  if (invite.acceptedAt) throw new CompanyDomainError(409, 'Invite already accepted');
  if (invite.expiresAt < new Date()) throw new CompanyDomainError(410, 'Invite has expired');

  // Verify the logged-in user's email matches the invite
  const invitedUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!invitedUser) throw new CompanyDomainError(401, 'User not found');
  if (invitedUser.email !== invite.email) {
    throw new CompanyDomainError(403, 'This invite was sent to a different email address');
  }

  // Check not already a member
  const existing = await prisma.companyMembership.findUnique({
    where: { companyId_userId: { companyId: invite.companyId, userId } }
  });
  if (existing) throw new CompanyDomainError(409, 'Already a member of this company');

  // Claim the invite and create the membership atomically: a concurrent second accept claims nothing and gets 409.
  await prisma
    .$transaction(async (transaction) => {
      const claimed = await transaction.userInvite.updateMany({
        where: { token, acceptedAt: null },
        data: { acceptedAt: new Date() }
      });
      if (claimed.count === 0) throw new CompanyDomainError(409, 'Invite already accepted');

      await transaction.companyMembership.create({
        data: { companyId: invite.companyId, userId, role: invite.role }
      });
    })
    .catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new CompanyDomainError(409, 'Already a member of this company');
      }
      throw error;
    });

  return invite;
};

export const listPendingCompanyInvites = (prisma: PrismaClient, companyId: string) =>
  prisma.userInvite.findMany({
    where: { companyId, acceptedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' }
  });
