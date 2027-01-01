import { afterEach, describe, expect, it, vi } from 'vitest';
import EditContractorPage from './page';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('../../../../../lib/auth', () => ({
  requireAuthSession: async () => ({ activeCompanyId: 'company-1' }),
  getActiveCompanyRole: () => 'ADMIN',
}));

describe('EditContractorPage()', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lets a contract violation reach the error boundary instead of showing an empty page section', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ id: 'drifted' }])));

    await expect(EditContractorPage({ params: Promise.resolve({ id: 'contractor-1' }) }))
      .rejects.toMatchObject({ code: 'RESPONSE_CONTRACT_VIOLATION' });
  });
});
