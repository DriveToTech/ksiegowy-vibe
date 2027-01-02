import { z } from 'zod';

// Response contract for GET /auth/me. Response schemas stay non-strict
// (z.object strips unknown keys) so an additive API field never breaks a client;
// only missing or wrongly typed required fields fail the parse.
export const authUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
});

export type AuthUser = z.infer<typeof authUserSchema>;

export const authMeResponseSchema = z.object({
  authenticated: z.boolean(),
  user: authUserSchema,
  companies: z.array(z.object({
    id: z.string(),
    role: z.enum(['ADMIN', 'ACCOUNTANT', 'VIEWER']),
  })),
  households: z.array(z.object({
    id: z.string(),
    role: z.enum(['OWNER', 'MEMBER']),
    name: z.string(),
  })),
});

export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;

/** A household of the signed-in user, as GET /auth/me lists it. */
export type HouseholdSummary = AuthMeResponse['households'][number];
