import { afterEach, describe, expect, it, vi } from 'vitest';
import { Builder } from 'builder-pattern';
import type { Contractor } from '@ksiegowy/types/contractor';
import { getCompany, getContractor, getContractors, getInvoice } from './api';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));

const contractor = () => Builder<Contractor>()
  .id('contractor-1').companyId('company-1').name('Buyer').nip(null).pesel(null).addressLine1(null).addressLine2(null)
  .countryCode('PL').email(null).phone(null).bankAccount(null).notes(null).isActive(true)
  .createdAt('2026-01-01T00:00:00.000Z').updatedAt('2026-01-01T00:00:00.000Z')
  .build();

afterEach(() => vi.unstubAllGlobals());

describe('getContractor()', () => {
  it('returns a contractor without turnover, as the detail endpoint serves it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(contractor())));

    await expect(getContractor('company-1', 'contractor-1')).resolves.toEqual(contractor());
  });
});

describe('getContractors()', () => {
  it('throws a contract violation when the list lacks turnover', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json([contractor()])));

    await expect(getContractors('company-1', 'TEST')).rejects.toMatchObject({ code: 'RESPONSE_CONTRACT_VIOLATION' });
  });
});

describe('getCompany()', () => {
  it('reports a 200 body that is not JSON as a contract violation', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html></html>')));

    await expect(getCompany('company-1')).rejects.toMatchObject({ code: 'RESPONSE_CONTRACT_VIOLATION' });
  });
});

describe('getInvoice()', () => {
  it('throws a contract violation when the detail lacks its lines', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ id: 'invoice-1' })));

    await expect(getInvoice('company-1', 'invoice-1', 'TEST')).rejects.toMatchObject({ code: 'RESPONSE_CONTRACT_VIOLATION' });
  });
});
