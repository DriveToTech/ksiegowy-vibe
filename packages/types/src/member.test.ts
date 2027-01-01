import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { memberSchema, type Member } from './member.js';

describe('memberSchema.safeParse()', () => {
  it('rejects a role outside the contract', () => {
    const member = Builder<Member>()
      .userId('user-1').role('ADMIN').createdAt('2026-01-01T00:00:00.000Z')
      .user({ id: 'user-1', email: 'owner@example.com', name: null, avatarUrl: null })
      .build();

    expect(memberSchema.safeParse({ ...member, role: 'OWNER' }).error?.issues.map((issue) => issue.path)).toEqual([['role']]);
  });
});
