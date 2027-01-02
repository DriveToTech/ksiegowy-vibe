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
import { acceptCompanyInvite, createCompanyInvite, listPendingCompanyInvites } from '../services/company-invite.service.js';
import { changeMemberRole, listCompanyMembers, removeMember } from '../services/company-membership.service.js';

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
   * GET /companies/:companyId/members
   * Lists all members of the company with their user info and role.
   */
  fastify.get<{ Params: CompanyParams }>(
    '/companies/:companyId/members',
    { onRequest: [fastify.authenticate], preHandler: [fastify.requireCompanyRole('VIEWER')] },
    async (request) => {
      const { companyId } = request.params;

      const memberships = await listCompanyMembers(fastify.prisma, companyId);

      return memberships.map((membership): Member => ({
        userId: membership.userId,
        role: membership.role,
        createdAt: membership.createdAt.toISOString(),
        user: { id: membership.user.id, email: membership.user.email, name: membership.user.name, avatarUrl: membership.user.avatarUrl }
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

      const updated = await changeMemberRole(fastify.prisma, { companyId, userId }, request.body.role);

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

      await removeMember(fastify.prisma, { companyId, userId });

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

      const invite = await createCompanyInvite(fastify.prisma, { companyId, email, role });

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

      const invite = await acceptCompanyInvite(fastify.prisma, { token, userId: user.sub });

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

      const invites = await listPendingCompanyInvites(fastify.prisma, companyId);

      return invites.map((invite): Invite => ({
        id: invite.id,
        email: invite.email,
        role: invite.role,
        expiresAt: invite.expiresAt.toISOString(),
        createdAt: invite.createdAt.toISOString()
      }));
    }
  );
};
