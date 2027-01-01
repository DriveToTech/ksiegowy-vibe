import type { Company } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import { buildMembershipLookup, buildTestApplication, companyAId, companyBId, mutationHeaders, signAccessToken, type TestApplication } from '../tenant-isolation-fixtures.js';

const timestamp = new Date('2026-01-01T00:00:00.000Z');

const storedCompany = () => Builder<Company>()
  .id(companyAId).name('Example').nip('5252248481').addressLine1('Main 1').addressLine2(null).email(null).phone(null)
  .bankName(null).bankAccount(null).vatStatus('ACTIVE').ksefEnv('TEST').invoiceNumberPattern(null)
  .ksefTokenEnc('secret').createdAt(timestamp).updatedAt(timestamp)
  .build();

const companyBody = {
  id: companyAId, name: 'Example', nip: '5252248481', addressLine1: 'Main 1', addressLine2: null, email: null, phone: null,
  bankName: null, bankAccount: null, vatStatus: 'ACTIVE', ksefEnv: 'TEST', invoiceNumberPattern: null,
  createdAt: timestamp.toISOString(), updatedAt: timestamp.toISOString(),
};

const send = (application: TestApplication, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
  application.inject({
    method,
    url,
    headers: mutationHeaders,
    cookies: { auth_token: signAccessToken(application) },
    ...(payload ? { payload } : {}),
  });

describe('GET /companies', () => {
  it('returns 401 without a token', async () => {
    const application = await buildTestApplication({});

    const response = await application.inject({ method: 'GET', url: '/companies' });

    expect(response.statusCode).toBe(401);
    await application.close();
  });

  it('lists the companies of the user', async () => {
    const findMany = vi.fn(async () => [storedCompany()]);
    const application = await buildTestApplication({ company: { findMany } });

    const response = await send(application, 'GET', '/companies');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([companyBody]);
    expect(findMany).toHaveBeenCalledWith({ where: { memberships: { some: { userId: 'user-a' } } }, orderBy: { name: 'asc' } });
    await application.close();
  });
});

describe('GET /companies/:id', () => {
  it('returns the company of a member', async () => {
    const findUnique = vi.fn(async () => storedCompany());
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, company: { findUnique } });

    const response = await send(application, 'GET', `/companies/${companyAId}`);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(companyBody);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: companyAId } });
    await application.close();
  });

  it('returns 404 for another tenant without reading the company', async () => {
    const findUnique = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, company: { findUnique } });

    const response = await send(application, 'GET', `/companies/${companyBId}`);

    expect(response.statusCode).toBe(404);
    expect(findUnique).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the company row is missing', async () => {
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, company: { findUnique: vi.fn(async () => null) } });

    const response = await send(application, 'GET', `/companies/${companyAId}`);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'Company not found' });
    await application.close();
  });
});

describe('PATCH /companies/:id', () => {
  const patch = async (payload: object, role: 'VIEWER' | 'ACCOUNTANT' = 'ACCOUNTANT') => {
    const update = vi.fn(async () => storedCompany());
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup(role) }, company: { update } });
    const response = await send(application, 'PATCH', `/companies/${companyAId}`, payload);
    await application.close();

    return { response, update };
  };

  it('writes only the supplied fields', async () => {
    const { response, update } = await patch({ name: 'Renamed', phone: '1', invoiceNumberPattern: 'FV/{SEQ}' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(companyBody);
    expect(update).toHaveBeenCalledWith({ where: { id: companyAId }, data: { name: 'Renamed', phone: '1', invoiceNumberPattern: 'FV/{SEQ}' } });
  });

  it.each([
    [{ invoiceNumberPattern: 'FV' }, 'Invoice number pattern must include the {SEQ} token'],
    [{}, 'No updatable fields provided'],
  ])('returns 400 for %o', async (payload, message) => {
    const { response, update } = await patch(payload);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ statusCode: 400, error: 'Bad Request', message });
    expect(update).not.toHaveBeenCalled();
  });

  it('returns 403 for a VIEWER', async () => {
    const { response, update } = await patch({ name: 'Renamed' }, 'VIEWER');

    expect(response.statusCode).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('POST /companies', () => {
  const payload = { name: 'Example', nip: '5252248481', addressLine1: 'Main 1' };

  it('creates the company with the user as ADMIN', async () => {
    const findUnique = vi.fn(async () => null);
    const create = vi.fn(async () => storedCompany());
    const application = await buildTestApplication({ company: { findUnique, create } });

    const response = await send(application, 'POST', '/companies', payload);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(companyBody);
    expect(findUnique).toHaveBeenCalledWith({ where: { nip: '5252248481' } });
    expect(create).toHaveBeenCalledWith({
      data: {
        ...payload, addressLine2: null, email: null, phone: null, bankName: null, bankAccount: null,
        vatStatus: 'ACTIVE', ksefEnv: 'TEST', memberships: { create: { userId: 'user-a', role: 'ADMIN' } },
      },
    });
    await application.close();
  });

  it('returns 409 for a duplicate NIP', async () => {
    const create = vi.fn();
    const application = await buildTestApplication({ company: { findUnique: vi.fn(async () => storedCompany()), create } });

    const response = await send(application, 'POST', '/companies', payload);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ statusCode: 409, error: 'Conflict', message: 'Company with NIP 5252248481 already exists' });
    expect(create).not.toHaveBeenCalled();
    await application.close();
  });
});
