import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import type {
  AcceptedInvite,
  CreatedInvite,
  CreateInviteBody,
  Invite,
  Member,
  UpdateMemberRoleBody,
} from '@ksiegowy/types';
import type { AccessTokenPayload } from '../lib/auth-config.js';

// ── JSON Schema ──────────────────────────────────────────────────────────────

const companyParamsSchema = {
  type: 'object',
  properties: { companyId: { type: 'string', minLength: 1 } },
  required: ['companyId']
} as const;

const memberParamsSchema = {
  type: 'object',
  properties: {
    companyId: { type: 'string', minLength: 1 },
    userId: { type: 'string', minLength: 1 }
  },
  required: ['companyId', 'userId']
} as const;

const patchMemberBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['role'],
  properties: {
    role: { type: 'string', enum: ['ADMIN', 'ACCOUNTANT', 'VIEWER'] }
  }
} as const;

const createInviteBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['email'],
  properties: {
    email: { type: 'string', format: 'email' },
    role: { type: 'string', enum: ['ADMIN', 'ACCOUNTANT', 'VIEWER'] }
  }
} as const;

const inviteTokenParamsSchema = {
  type: 'object',
  properties: { token: { type: 'string', minLength: 1 } },
  required: ['token']
} as const;

// ── Types ────────────────────────────────────────────────────────────────────

interface CompanyParams { companyId: string }
interface MemberParams { companyId: string; userId: string }
interface InviteTokenParams { token: string }

// ── Plugin ───────────────────────────────────────────────────────────────────

export const membersRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  /**
   * Runs a membership change while guaranteeing at least one ADMIN remains in the company.
   * Serializable isolation: two concurrent demotions of the last two admins cannot both commit
   * (the loser fails with a serialization error and gets 409).
   */
  const changeMembershipKeepingAdministrator = async <Result>(
    companyId: string,
    userId: string,
    nextRole: UpdateMemberRoleBody['role'] | null,
    applyChange: (transaction: Prisma.TransactionClient) => Promise<Result>
  ): Promise<Result> => {
    return fastify.prisma
      .$transaction(
        async (transaction) => {
          const target = await transaction.companyMembership.findUnique({
            where: { companyId_userId: { companyId, userId } }
          });
          if (!target) throw fastify.httpErrors.notFound('Member not found');

          if (target.role === 'ADMIN' && nextRole !== 'ADMIN') {
            const administratorCount = await transaction.companyMembership.count({ where: { companyId, role: 'ADMIN' } });
            if (administratorCount <= 1) {
              throw fastify.httpErrors.conflict('Cannot remove or demote the last ADMIN of the company');
            }
          }

          return applyChange(transaction);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
          throw fastify.httpErrors.conflict('Concurrent membership change, retry the request');
        }
        throw error;
      });
  };

  /**
   * GET /companies/:companyId/members
   * Lists all members of the company with their user info and role.
   */
  fastify.get<{ Params: CompanyParams }>(
    '/companies/:companyId/members',
    { onRequest: [fastify.authenticate], preHandler: [fastify.requireCompanyRole('VIEWER')] },
    async (request) => {
      const { companyId } = request.params;

      const memberships = await fastify.prisma.companyMembership.findMany({
        where: { companyId },
        include: { user: { select: { id: true, email: true, name: true, avatarUrl: true } } },
        orderBy: { createdAt: 'asc' }
      });

      return memberships.map((m: (typeof memberships)[number]): Member => ({
        userId: m.userId,
        role: m.role,
        createdAt: m.createdAt.toISOString(),
        user: { id: m.user.id, email: m.user.email, name: m.user.name, avatarUrl: m.user.avatarUrl }
      }));
    }
  );

  /**
   * PATCH /companies/:companyId/members/:userId
   * Changes a member's role. Requires ADMIN.
   */
  fastify.patch<{ Params: MemberParams; Body: UpdateMemberRoleBody }>(
    '/companies/:companyId/members/:userId',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ADMIN')],
      schema: { params: memberParamsSchema, body: patchMemberBodySchema }
    },
    async (request): Promise<Member> => {
      const user = request.user as AccessTokenPayload;
      const { companyId, userId } = request.params;

      if (userId === user.sub) throw fastify.httpErrors.badRequest('Cannot change your own role');

      const updated = await changeMembershipKeepingAdministrator(companyId, userId, request.body.role, (transaction) =>
        transaction.companyMembership.update({
          where: { companyId_userId: { companyId, userId } },
          data: { role: request.body.role },
          include: { user: { select: { id: true, email: true, name: true, avatarUrl: true } } }
        })
      );

      return {
        userId: updated.userId,
        role: updated.role,
        createdAt: updated.createdAt.toISOString(),
        user: { id: updated.user.id, email: updated.user.email, name: updated.user.name, avatarUrl: updated.user.avatarUrl }
      };
    }
  );

  /**
   * DELETE /companies/:companyId/members/:userId
   * Removes a member from the company. Requires ADMIN. Cannot remove self.
   */
  fastify.delete<{ Params: MemberParams }>(
    '/companies/:companyId/members/:userId',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ADMIN')],
      schema: { params: memberParamsSchema }
    },
    async (request, reply) => {
      const user = request.user as AccessTokenPayload;
      const { companyId, userId } = request.params;

      if (userId === user.sub) throw fastify.httpErrors.badRequest('Cannot remove yourself from the company');

      await changeMembershipKeepingAdministrator(companyId, userId, null, (transaction) =>
        transaction.companyMembership.delete({ where: { companyId_userId: { companyId, userId } } })
      );

      return reply.code(204).send();
    }
  );

  /**
   * POST /companies/:companyId/invites
   * Creates an invite token for a given email + role. Requires ADMIN.
   * The token is returned in the response (email sending is handled externally or via Resend if configured).
   */
  fastify.post<{ Params: CompanyParams; Body: CreateInviteBody }>(
    '/companies/:companyId/invites',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ADMIN')],
      schema: { params: companyParamsSchema, body: createInviteBodySchema }
    },
    async (request, reply) => {
      const { companyId } = request.params;
      const { email, role = 'VIEWER' } = request.body;

      // Prevent inviting existing members
      const existingUser = await fastify.prisma.user.findUnique({ where: { email } });
      if (existingUser) {
        const alreadyMember = await fastify.prisma.companyMembership.findUnique({
          where: { companyId_userId: { companyId, userId: existingUser.id } }
        });
        if (alreadyMember) {
          throw fastify.httpErrors.conflict('User is already a member of this company');
        }
      }

      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

      const invite = await fastify.prisma.userInvite.create({
        data: { companyId, email, role, token, expiresAt }
      });

      fastify.log.info({ companyId, email, role }, 'Invite created');

      const createdInvite: CreatedInvite = {
        id: invite.id,
        email: invite.email,
        role: invite.role,
        token: invite.token,
        expiresAt: invite.expiresAt.toISOString()
      };

      return reply.code(201).send(createdInvite);
    }
  );

  /**
   * POST /invites/:token/accept
   * Authenticated user accepts the invite — adds them as a CompanyMembership.
   */
  fastify.post<{ Params: InviteTokenParams }>(
    '/invites/:token/accept',
    {
      onRequest: [fastify.authenticate],
      schema: { params: inviteTokenParamsSchema }
    },
    async (request, reply) => {
      const user = request.user as AccessTokenPayload;
      const { token } = request.params;

      const invite = await fastify.prisma.userInvite.findUnique({ where: { token } });

      if (!invite) throw fastify.httpErrors.notFound('Invite not found or already used');
      if (invite.acceptedAt) throw fastify.httpErrors.conflict('Invite already accepted');
      if (invite.expiresAt < new Date()) throw fastify.httpErrors.gone('Invite has expired');

      // Verify the logged-in user's email matches the invite
      const dbUser = await fastify.prisma.user.findUnique({ where: { id: user.sub } });
      if (!dbUser) throw fastify.httpErrors.unauthorized('User not found');
      if (dbUser.email !== invite.email) {
        throw fastify.httpErrors.forbidden('This invite was sent to a different email address');
      }

      // Check not already a member
      const existing = await fastify.prisma.companyMembership.findUnique({
        where: { companyId_userId: { companyId: invite.companyId, userId: user.sub } }
      });
      if (existing) throw fastify.httpErrors.conflict('Already a member of this company');

      // Claim the invite and create the membership atomically: a concurrent second accept claims nothing and gets 409.
      await fastify.prisma
        .$transaction(async (transaction) => {
          const claimed = await transaction.userInvite.updateMany({
            where: { token, acceptedAt: null },
            data: { acceptedAt: new Date() }
          });
          if (claimed.count === 0) throw fastify.httpErrors.conflict('Invite already accepted');

          await transaction.companyMembership.create({
            data: { companyId: invite.companyId, userId: user.sub, role: invite.role }
          });
        })
        .catch((error: unknown) => {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw fastify.httpErrors.conflict('Already a member of this company');
          }
          throw error;
        });

      fastify.log.info({ companyId: invite.companyId, userId: user.sub }, 'Invite accepted');

      const acceptedInvite: AcceptedInvite = { companyId: invite.companyId, role: invite.role };

      return reply.code(200).send(acceptedInvite);
    }
  );

  /**
   * GET /companies/:companyId/invites
   * Lists pending (not accepted, not expired) invites. Requires ADMIN.
   */
  fastify.get<{ Params: CompanyParams }>(
    '/companies/:companyId/invites',
    { onRequest: [fastify.authenticate], preHandler: [fastify.requireCompanyRole('ADMIN')] },
    async (request) => {
      const { companyId } = request.params;

      const invites = await fastify.prisma.userInvite.findMany({
        where: { companyId, acceptedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' }
      });

      return invites.map((inv: (typeof invites)[number]): Invite => ({
        id: inv.id,
        email: inv.email,
        role: inv.role,
        expiresAt: inv.expiresAt.toISOString(),
        createdAt: inv.createdAt.toISOString()
      }));
    }
  );
};
