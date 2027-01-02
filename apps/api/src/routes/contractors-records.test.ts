import type { Contractor } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import { buildMembershipLookup, buildTestApplication, companyAId, companyBId, mutationHeaders, signAccessToken, type TestApplication } from './tenant-isolation-fixtures.js';

const timestamp = new Date('2026-01-01T00:00:00.000Z');

const buildContractor = (companyId = companyAId) =>
  Builder<Contractor>()
    .id('contractor-1').companyId(companyId).name('Acme').nip(null).pesel(null).addressLine1(null).addressLine2(null)
    .countryCode('PL').email(null).phone(null).bankAccount(null).notes(null).isActive(true).createdAt(timestamp).updatedAt(timestamp)
    .build();

const expectedContractor = { ...buildContractor(), createdAt: timestamp.toISOString(), updatedAt: timestamp.toISOString() };

const buildContractorApplication = (contractor: object) =>
  buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') }, contractor });

const request = (application: TestApplication, method: 'GET' | 'POST' | 'PATCH', path: string, payload?: object) =>
  application.inject({
    method,
    url: `/companies/${companyAId}/contractors${path}`,
    headers: mutationHeaders,
    cookies: { auth_token: signAccessToken(application) },
    ...(payload ? { payload } : {})
  });

describe('POST /companies/:companyId/contractors', () => {
  it('creates a contractor in the path company with defaults', async () => {
    const create = vi.fn(async () => buildContractor());
    const application = await buildContractorApplication({ create });

    const response = await request(application, 'POST', '', { name: 'Acme' });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(expectedContractor);
    expect(create).toHaveBeenCalledWith({
      data: {
        companyId: companyAId, name: 'Acme', nip: null, pesel: null, addressLine1: null, addressLine2: null,
        countryCode: 'PL', email: null, phone: null, bankAccount: null, notes: null
      }
    });
    await application.close();
  });
});

describe('GET /companies/:companyId/contractors/:id', () => {
  it('returns the contractor of the path company and 404 for another company', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(buildContractor()).mockResolvedValueOnce(buildContractor(companyBId));
    const application = await buildContractorApplication({ findUnique });

    const own = await request(application, 'GET', '/contractor-1');
    const other = await request(application, 'GET', '/contractor-1');

    expect(own.json()).toEqual(expectedContractor);
    expect(other.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'Contractor not found' });
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'contractor-1' } });
    await application.close();
  });
});

describe('PATCH /companies/:companyId/contractors/:id', () => {
  it('updates only the supplied fields', async () => {
    const update = vi.fn(async () => buildContractor());
    const application = await buildContractorApplication({ findUnique: vi.fn(async () => buildContractor()), update });

    const response = await request(application, 'PATCH', '/contractor-1', { notes: 'new', isActive: false });

    expect(response.json()).toEqual(expectedContractor);
    expect(update).toHaveBeenCalledWith({ where: { id: 'contractor-1' }, data: { notes: 'new', isActive: false } });
    await application.close();
  });

  it('does not update another company contractor or an empty payload', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(buildContractor(companyBId)).mockResolvedValueOnce(buildContractor());
    const update = vi.fn();
    const application = await buildContractorApplication({ findUnique, update });

    const other = await request(application, 'PATCH', '/contractor-1', { name: 'Other' });
    const empty = await request(application, 'PATCH', '/contractor-1', {});

    expect(other.statusCode).toBe(404);
    expect(empty.json()).toEqual({ statusCode: 400, error: 'Bad Request', message: 'No updatable fields provided' });
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });
});
