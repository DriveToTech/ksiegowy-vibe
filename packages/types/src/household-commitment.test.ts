import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { commitmentSchema, type Commitment } from './household-commitment.js';

const commitment = () => Builder<Commitment>()
  .id('commitment-1').householdId('household-1').accountId('account-1').type('INSURANCE').name('Policy').amount('120')
  .billingFrequency('YEARLY').nextDueDate('2026-03-01').status('ACTIVE').provider(null).policyNumber(null).insuredObject(null)
  .sumInsured(null).coverBreakdown([{ label: 'Fire', amount: '1000' }]).principal(null).outstandingBalance(null)
  .interestRate(null).termMonths(null).isAutomatic(true).lastUsedAt(null)
  .createdAt('2026-01-01T00:00:00.000Z').updatedAt('2026-01-01T00:00:00.000Z')
  .build();

describe('commitmentSchema.safeParse()', () => {
  it('keeps a readable cover breakdown', () => {
    expect(commitmentSchema.safeParse(commitment())).toEqual({ success: true, data: commitment() });
  });

  it('hides an unreadable cover breakdown instead of failing the commitment', () => {
    expect(commitmentSchema.safeParse({ ...commitment(), coverBreakdown: { fire: 1000 } }))
      .toEqual({ success: true, data: { ...commitment(), coverBreakdown: null } });
  });
});
