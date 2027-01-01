import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { householdMemberSchema, type HouseholdMember } from './household.js';

const member = () => Builder<HouseholdMember>().userId('user-1').role('OWNER').displayName(null).userEmail('owner@example.com').build();

describe('householdMemberSchema.safeParse()', () => {
  it('accepts a member without a display name and rejects an unknown role', () => {
    expect(householdMemberSchema.safeParse(member())).toEqual({ success: true, data: member() });
    expect(householdMemberSchema.safeParse({ ...member(), role: 'ADMIN' }).success).toBe(false);
  });
});
