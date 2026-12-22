import type { PrismaClient } from '@prisma/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type * as HouseholdService from '@ksiegowy/household-service';
import { findHouseholdMembership, refreshMembershipIdentitySnapshot, type HouseholdMembership } from '@ksiegowy/household-service';
import { Builder } from 'builder-pattern';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccessTokenPayload } from '../../lib/auth-config.js';
import { requireHouseholdMembership } from './household-membership-guard.js';

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  findHouseholdMembership: vi.fn(),
  refreshMembershipIdentitySnapshot: vi.fn()
}));

describe('requireHouseholdMembership()', () => {
  const householdDatabase = {} as unknown as PrismaClient;
  const forbiddenError = new Error('Access denied');

  const buildFastify = () => {
    const logError = vi.fn();
    const fastify = {
      householdDatabase,
      httpErrors: { forbidden: vi.fn().mockReturnValue(forbiddenError) },
      log: { error: logError }
    } as unknown as FastifyInstance;
    return { fastify, logError };
  };
  const buildRequest = (user: Partial<AccessTokenPayload>) => ({ user: { sub: 'user-1', ...user } }) as unknown as FastifyRequest;
  const buildMembership = (overrides: Partial<HouseholdMembership>) =>
    Builder<HouseholdMembership>({ userId: 'user-1', householdId: 'household-1', userEmail: 'member@example.com', displayName: 'Member', ...overrides }).build();

  beforeEach(() => {
    vi.mocked(findHouseholdMembership).mockReset();
    vi.mocked(refreshMembershipIdentitySnapshot).mockReset();
  });

  it('does not write when the identity snapshot is unchanged', async () => {
    const { fastify } = buildFastify();
    const membership = buildMembership({});
    vi.mocked(findHouseholdMembership).mockResolvedValue(membership);

    const result = await requireHouseholdMembership(fastify, buildRequest({ email: 'member@example.com', name: 'Member' }), 'household-1');

    expect(result).toBe(membership);
    expect(refreshMembershipIdentitySnapshot).not.toHaveBeenCalled();
  });

  it('refreshes once when the email changed', async () => {
    const { fastify } = buildFastify();
    vi.mocked(findHouseholdMembership).mockResolvedValue(buildMembership({}));
    vi.mocked(refreshMembershipIdentitySnapshot).mockResolvedValue(undefined as never);

    await requireHouseholdMembership(fastify, buildRequest({ email: 'new@example.com', name: 'Member' }), 'household-1');

    expect(refreshMembershipIdentitySnapshot).toHaveBeenCalledTimes(1);
    expect(refreshMembershipIdentitySnapshot).toHaveBeenCalledWith(householdDatabase, 'household-1', 'user-1', { userEmail: 'new@example.com', displayName: 'Member' });
  });

  it('refreshes once when the display name changed from a string to null', async () => {
    const { fastify } = buildFastify();
    vi.mocked(findHouseholdMembership).mockResolvedValue(buildMembership({}));
    vi.mocked(refreshMembershipIdentitySnapshot).mockResolvedValue(undefined as never);

    await requireHouseholdMembership(fastify, buildRequest({ email: 'member@example.com' }), 'household-1');

    expect(refreshMembershipIdentitySnapshot).toHaveBeenCalledTimes(1);
    expect(refreshMembershipIdentitySnapshot).toHaveBeenCalledWith(householdDatabase, 'household-1', 'user-1', { userEmail: 'member@example.com', displayName: null });
  });

  it('does not write when both stored and session display names are null', async () => {
    const { fastify } = buildFastify();
    vi.mocked(findHouseholdMembership).mockResolvedValue(buildMembership({ displayName: null }));

    await requireHouseholdMembership(fastify, buildRequest({ email: 'member@example.com' }), 'household-1');

    expect(refreshMembershipIdentitySnapshot).not.toHaveBeenCalled();
  });

  it('throws forbidden without refreshing when there is no membership', async () => {
    const { fastify } = buildFastify();
    vi.mocked(findHouseholdMembership).mockResolvedValue(null);

    await expect(requireHouseholdMembership(fastify, buildRequest({ email: 'member@example.com' }), 'household-1')).rejects.toBe(forbiddenError);

    expect(fastify.httpErrors.forbidden).toHaveBeenCalledWith('Access denied');
    expect(refreshMembershipIdentitySnapshot).not.toHaveBeenCalled();
  });

  it('still succeeds and logs with context when the refresh fails', async () => {
    const { fastify, logError } = buildFastify();
    const membership = buildMembership({});
    const refreshError = new Error('database down');
    vi.mocked(findHouseholdMembership).mockResolvedValue(membership);
    vi.mocked(refreshMembershipIdentitySnapshot).mockRejectedValue(refreshError);

    const result = await requireHouseholdMembership(fastify, buildRequest({ email: 'new@example.com', name: 'Member' }), 'household-1');
    await new Promise((resolve) => setImmediate(resolve));

    expect(result).toBe(membership);
    expect(logError).toHaveBeenCalledWith({ err: refreshError, householdId: 'household-1', userId: 'user-1' }, 'Failed to refresh household membership identity snapshot');
  });
});
