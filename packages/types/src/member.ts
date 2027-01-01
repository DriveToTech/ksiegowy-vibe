import { z } from 'zod';

// Contracts for company members and invites.
export const memberRoleSchema = z.enum(['ADMIN', 'ACCOUNTANT', 'VIEWER']);
export type MemberRole = z.infer<typeof memberRoleSchema>;

export const memberSchema = z.object({
  userId: z.string(),
  role: memberRoleSchema,
  createdAt: z.string(),
  user: z.object({
    id: z.string(),
    email: z.string(),
    name: z.string().nullable(),
    avatarUrl: z.string().nullable(),
  }),
});
export type Member = z.infer<typeof memberSchema>;

// A pending invite in the list; the token is returned only once, on creation.
export const inviteSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: memberRoleSchema,
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type Invite = z.infer<typeof inviteSchema>;

export const createdInviteSchema = inviteSchema.omit({ createdAt: true }).extend({ token: z.string() });
export type CreatedInvite = z.infer<typeof createdInviteSchema>;

export const acceptedInviteSchema = z.object({
  companyId: z.string(),
  role: memberRoleSchema,
});
export type AcceptedInvite = z.infer<typeof acceptedInviteSchema>;

export const updateMemberRoleBodySchema = z.object({ role: memberRoleSchema });
export type UpdateMemberRoleBody = z.infer<typeof updateMemberRoleBodySchema>;

export const createInviteBodySchema = z.object({
  email: z.string(),
  role: memberRoleSchema.optional(),
});
export type CreateInviteBody = z.infer<typeof createInviteBodySchema>;
