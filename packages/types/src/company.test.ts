import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { companySchema, type Company } from './company.js';

const company = () => Builder<Company>()
  .id('company-1').name('Example').nip('1234563218').addressLine1('Main 1').addressLine2(null).email(null).phone(null)
  .bankName(null).bankAccount(null).vatStatus('ACTIVE').ksefEnv('TEST').invoiceNumberPattern(null)
  .createdAt('2026-01-01T00:00:00.000Z').updatedAt('2026-01-01T00:00:00.000Z')
  .build();

describe('companySchema.safeParse()', () => {
  it('accepts nullable fields set to null and strips unknown ones', () => {
    expect(companySchema.safeParse({ ...company(), ksefTokenEnc: 'secret' })).toEqual({ success: true, data: company() });
  });

  it('rejects a missing required field', () => {
    const { ksefEnv: _ksefEnv, ...payload } = company();

    expect(companySchema.safeParse(payload).error?.issues.map((issue) => issue.path)).toEqual([['ksefEnv']]);
  });
});
