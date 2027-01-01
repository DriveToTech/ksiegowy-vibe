import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { contractorSchema, contractorWithTurnoverSchema, type Contractor } from './contractor.js';

const contractor = () => Builder<Contractor>()
  .id('contractor-1').companyId('company-1').name('Buyer').nip(null).pesel(null).addressLine1(null).addressLine2(null)
  .countryCode('PL').email(null).phone(null).bankAccount(null).notes(null).isActive(true)
  .createdAt('2026-01-01T00:00:00.000Z').updatedAt('2026-01-01T00:00:00.000Z')
  .build();

describe('contractorSchema.safeParse()', () => {
  it('accepts a contractor without turnover, which only the list carries', () => {
    expect(contractorSchema.safeParse(contractor())).toEqual({ success: true, data: contractor() });
    expect(contractorWithTurnoverSchema.safeParse(contractor()).error?.issues.map((issue) => issue.path))
      .toEqual([['turnover'], ['turnoverYear']]);
  });
});
