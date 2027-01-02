import { Prisma } from '@prisma/client';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import { buildMembershipLookup, buildTestApplication, companyAId, companyBId, mutationHeaders, signAccessToken } from './tenant-isolation-fixtures.js';

const ratesUrl = (suffix = '') => `/companies/${companyAId}/contractors/contractor-1/service-rates${suffix}`;

const buildContractor = (companyId: string) => Builder<{ id: string; companyId: string }>().id('contractor-1').companyId(companyId).build();

const buildRate = (unitNetPrice = '100') =>
  Builder<{
    id: string;
    contractorId: string;
    serviceTemplateId: string;
    unitNetPrice: Prisma.Decimal;
    currency: string;
    createdAt: Date;
    updatedAt: Date;
    serviceTemplate: { id: string; name: string; unit: string; vatRate: string; description: string | null };
  }>()
    .id('rate-1')
    .contractorId('contractor-1')
    .serviceTemplateId('template-1')
    .unitNetPrice(new Prisma.Decimal(unitNetPrice))
    .currency('PLN')
    .createdAt(new Date('2026-01-01T00:00:00.000Z'))
    .updatedAt(new Date('2026-01-01T00:00:00.000Z'))
    .serviceTemplate({ id: 'template-1', name: 'Consulting', unit: 'h', vatRate: '23', description: null })
    .build();

const serializedRate = (unitNetPrice = '100') => ({
  id: 'rate-1',
  contractorId: 'contractor-1',
  serviceTemplateId: 'template-1',
  unitNetPrice,
  currency: 'PLN',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  serviceTemplate: { id: 'template-1', name: 'Consulting', unit: 'h', vatRate: '23', description: null }
});

const rateInclude = { serviceTemplate: { select: { id: true, name: true, unit: true, vatRate: true, description: true } } };

describe('GET /companies/:companyId/contractors/:id/service-rates', () => {
  it('returns 401 without a token', async () => {
    const application = await buildTestApplication({});

    const response = await application.inject({ method: 'GET', url: ratesUrl() });

    expect(response.statusCode).toBe(401);
    await application.close();
  });

  it('returns 404 for another tenant company path without reading rates', async () => {
    const findMany = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, contractorServiceRate: { findMany } });

    const response = await application.inject({
      method: 'GET',
      url: `/companies/${companyBId}/contractors/contractor-1/service-rates`,
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(404);
    expect(findMany).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the contractor belongs to another company', async () => {
    const findMany = vi.fn();
    const findUnique = vi.fn(async () => buildContractor(companyBId));
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('VIEWER') },
      contractor: { findUnique },
      contractorServiceRate: { findMany }
    });

    const response = await application.inject({ method: 'GET', url: ratesUrl(), cookies: { auth_token: signAccessToken(application) } });

    expect(response.statusCode).toBe(404);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'contractor-1' } });
    expect(findMany).not.toHaveBeenCalled();
    await application.close();
  });

  it('lists the rates of a contractor of the member company', async () => {
    const findMany = vi.fn(async () => [buildRate()]);
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('VIEWER') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyAId)) },
      contractorServiceRate: { findMany }
    });

    const response = await application.inject({ method: 'GET', url: ratesUrl(), cookies: { auth_token: signAccessToken(application) } });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([serializedRate()]);
    expect(findMany).toHaveBeenCalledWith({
      where: { contractorId: 'contractor-1' },
      include: rateInclude,
      orderBy: { serviceTemplate: { name: 'asc' } }
    });
    await application.close();
  });
});

describe('POST /companies/:companyId/contractors/:id/service-rates', () => {
  const post = (application: Awaited<ReturnType<typeof buildTestApplication>>) =>
    application.inject({
      method: 'POST',
      url: ratesUrl(),
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) },
      payload: { serviceTemplateId: 'template-1', unitNetPrice: '100' }
    });

  it('returns 403 for a VIEWER', async () => {
    const upsert = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, contractorServiceRate: { upsert } });

    const response = await post(application);

    expect(response.statusCode).toBe(403);
    expect(upsert).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the contractor belongs to another company', async () => {
    const upsert = vi.fn();
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ADMIN') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyBId)) },
      contractorServiceRate: { upsert }
    });

    const response = await post(application);

    expect(response.statusCode).toBe(404);
    expect(upsert).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the service template belongs to another company', async () => {
    const upsert = vi.fn();
    const findTemplate = vi.fn(async () => ({ id: 'template-1', companyId: companyBId }));
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ADMIN') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyAId)) },
      serviceTemplate: { findUnique: findTemplate },
      contractorServiceRate: { upsert }
    });

    const response = await post(application);

    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe('Service template not found');
    expect(findTemplate).toHaveBeenCalledWith({ where: { id: 'template-1' } });
    expect(upsert).not.toHaveBeenCalled();
    await application.close();
  });

  it('upserts the rate for a contractor and template of the member company', async () => {
    const upsert = vi.fn(async () => buildRate());
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyAId)) },
      serviceTemplate: { findUnique: vi.fn(async () => ({ id: 'template-1', companyId: companyAId })) },
      contractorServiceRate: { upsert }
    });

    const response = await post(application);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(serializedRate());
    expect(upsert).toHaveBeenCalledWith({
      where: { contractorId_serviceTemplateId: { contractorId: 'contractor-1', serviceTemplateId: 'template-1' } },
      create: { contractorId: 'contractor-1', serviceTemplateId: 'template-1', unitNetPrice: '100', currency: 'PLN' },
      update: { unitNetPrice: '100', currency: 'PLN' },
      include: rateInclude
    });
    await application.close();
  });
});

describe('PATCH /companies/:companyId/contractors/:id/service-rates/:rid', () => {
  const patch = (application: Awaited<ReturnType<typeof buildTestApplication>>) =>
    application.inject({
      method: 'PATCH',
      url: ratesUrl('/rate-1'),
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) },
      payload: { unitNetPrice: '150' }
    });

  it('returns 403 for a VIEWER', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, contractorServiceRate: { update } });

    const response = await patch(application);

    expect(response.statusCode).toBe(403);
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the contractor belongs to another company', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ADMIN') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyBId)) },
      contractorServiceRate: { update }
    });

    const response = await patch(application);

    expect(response.statusCode).toBe(404);
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the rate belongs to a different contractor', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ADMIN') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyAId)) },
      contractorServiceRate: { findUnique: vi.fn(async () => ({ ...buildRate(), contractorId: 'contractor-of-company-b' })), update }
    });

    const response = await patch(application);

    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe('Rate not found');
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('updates the rate of a contractor of the member company', async () => {
    const update = vi.fn(async () => buildRate('150'));
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyAId)) },
      contractorServiceRate: { findUnique: vi.fn(async () => buildRate()), update }
    });

    const response = await patch(application);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(serializedRate('150'));
    expect(update).toHaveBeenCalledWith({ where: { id: 'rate-1' }, data: { unitNetPrice: '150' }, include: rateInclude });
    await application.close();
  });

  it('returns 400 for an empty payload', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyAId)) },
      contractorServiceRate: { findUnique: vi.fn(async () => buildRate()), update }
    });

    const response = await application.inject({
      method: 'PATCH',
      url: ratesUrl('/rate-1'),
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) },
      payload: {}
    });

    expect(response.json()).toEqual({ statusCode: 400, error: 'Bad Request', message: 'No updatable fields provided' });
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });
});

describe('DELETE /companies/:companyId/contractors/:id/service-rates/:rid', () => {
  const remove = (application: Awaited<ReturnType<typeof buildTestApplication>>) =>
    application.inject({
      method: 'DELETE',
      url: ratesUrl('/rate-1'),
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) }
    });

  it('returns 403 for a VIEWER', async () => {
    const deleteRate = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, contractorServiceRate: { delete: deleteRate } });

    const response = await remove(application);

    expect(response.statusCode).toBe(403);
    expect(deleteRate).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the contractor belongs to another company', async () => {
    const deleteRate = vi.fn();
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ADMIN') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyBId)) },
      contractorServiceRate: { delete: deleteRate }
    });

    const response = await remove(application);

    expect(response.statusCode).toBe(404);
    expect(deleteRate).not.toHaveBeenCalled();
    await application.close();
  });

  it('deletes the rate of a contractor of the member company', async () => {
    const deleteRate = vi.fn(async () => buildRate());
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') },
      contractor: { findUnique: vi.fn(async () => buildContractor(companyAId)) },
      contractorServiceRate: { findUnique: vi.fn(async () => buildRate()), delete: deleteRate }
    });

    const response = await remove(application);

    expect(response.statusCode).toBe(204);
    expect(deleteRate).toHaveBeenCalledWith({ where: { id: 'rate-1' } });
    await application.close();
  });
});
