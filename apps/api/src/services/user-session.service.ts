import type { CompanyMembershipRole, PrismaClient } from '@prisma/client';

interface SessionCompany { id: string; role: CompanyMembershipRole }

interface UserSession {
  user: { id: string; email: string; name: string | null; avatarUrl: string | null };
  companies: SessionCompany[];
}

interface GoogleProfile {
  sub: string;
  email: string;
  name?: string | undefined;
  picture?: string | undefined;
}

const membershipSelect = { companyId: true, role: true } as const;
const sessionInclude = { memberships: { select: membershipSelect } } as const;

const toSessionCompanies = (memberships: Array<{ companyId: string; role: CompanyMembershipRole }>): SessionCompany[] =>
  memberships.map((membership) => ({ id: membership.companyId, role: membership.role }));

export const loadUserSession = async (
  prisma: PrismaClient,
  userId: string
): Promise<UserSession> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: sessionInclude
  });

  if (!user) {
    throw new Error(`User ${userId} not found`);
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl
    },
    companies: toSessionCompanies(user.memberships)
  };
};

export const upsertUserFromGoogleProfile = async (
  prisma: PrismaClient,
  profile: GoogleProfile
): Promise<UserSession> => {
  const userData = {
    email: profile.email,
    googleId: profile.sub,
    ...(profile.name !== undefined ? { name: profile.name } : {}),
    ...(profile.picture !== undefined ? { avatarUrl: profile.picture } : {}),
    lastLoginAt: new Date()
  };

  const existingByGoogleId = await prisma.user.findUnique({
    where: { googleId: profile.sub },
    include: sessionInclude
  });

  const existingByEmail = await prisma.user.findUnique({
    where: { email: profile.email },
    include: sessionInclude
  });

  if (
    existingByGoogleId !== null &&
    existingByEmail !== null &&
    existingByGoogleId.id !== existingByEmail.id
  ) {
    throw new Error('Google account conflicts with an existing user record');
  }

  const targetUserId = existingByGoogleId?.id ?? existingByEmail?.id;

  const user = targetUserId
    ? await prisma.user.update({
        where: { id: targetUserId },
        data: userData
      })
    : await prisma.user.create({
        data: userData
      });

  const memberships = await prisma.companyMembership.findMany({
    where: { userId: user.id },
    select: membershipSelect
  });

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl
    },
    companies: toSessionCompanies(memberships)
  };
};
