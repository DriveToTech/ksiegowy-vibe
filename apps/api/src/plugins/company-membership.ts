import fp from 'fastify-plugin';
import type { CompanyMembership, CompanyMembershipRole } from '@prisma/client';
import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { AccessTokenPayload } from '../lib/auth-config.js';

declare module 'fastify' {
  interface FastifyInstance {
    requireCompanyRole: (
      minimumRole: CompanyMembershipRole,
      companyIdParameter?: string
    ) => (request: FastifyRequest) => Promise<void>;
  }

  interface FastifyRequest {
    companyMembership: CompanyMembership | null;
  }
}

const roleRank: Record<CompanyMembershipRole, number> = { VIEWER: 1, ACCOUNTANT: 2, ADMIN: 3 };

/**
 * Authorizes the authenticated user against the live CompanyMembership row (never JWT claims),
 * so a removed or demoted member loses access on the next request.
 * Non-members get 404 (no tenant existence leak), members with a too-low role get 403.
 */
export const authorizeCompanyRole = async (
  fastify: FastifyInstance,
  request: FastifyRequest,
  companyId: string,
  minimumRole: CompanyMembershipRole,
  notFoundMessage = 'Company not found'
): Promise<CompanyMembership> => {
  const user = request.user as AccessTokenPayload;
  const membership = await fastify.prisma.companyMembership.findUnique({
    where: { companyId_userId: { companyId, userId: user.sub } }
  });

  if (!membership) {
    throw fastify.httpErrors.notFound(notFoundMessage);
  }

  if (roleRank[membership.role] < roleRank[minimumRole]) {
    throw fastify.httpErrors.forbidden('Insufficient role');
  }

  request.companyMembership = membership;
  return membership;
};

const companyMembershipPluginAsync: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.decorateRequest('companyMembership', null);

  fastify.decorate('requireCompanyRole', (minimumRole, companyIdParameter = 'companyId') => {
    return async (request) => {
      const companyId = (request.params as Record<string, string | undefined>)[companyIdParameter];
      if (!companyId) throw fastify.httpErrors.badRequest(`Missing route parameter ${companyIdParameter}`);
      await authorizeCompanyRole(fastify, request, companyId, minimumRole);
    };
  });
};

export const companyMembershipPlugin = fp(companyMembershipPluginAsync, {
  name: 'company-membership',
  dependencies: ['prisma']
});
