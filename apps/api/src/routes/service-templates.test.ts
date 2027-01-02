import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';
import { buildMembershipLookup, buildTestApplication, companyAId, companyBId, mutationHeaders, signAccessToken } from './tenant-isolation-fixtures.js';

interface TemplateRecord {
  id: string;
  companyId: string;
  name: string;
  unit: string;
  vatRate: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const buildTemplate = (companyId: string) =>
  Builder<TemplateRecord>()
    .id('template-1')
    .companyId(companyId)
    .name('Consulting')
    .unit('h')
    .vatRate('23')
    .description(null)
    .isActive(true)
    .createdAt(new Date('2026-01-01T00:00:00.000Z'))
    .updatedAt(new Date('2026-01-01T00:00:00.000Z'))
    .build();

const serializedTemplate = (companyId: string) => ({
  id: 'template-1',
  companyId,
  name: 'Consulting',
  unit: 'h',
  vatRate: '23',
  description: null,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
});

describe('GET /companies/:companyId/service-templates', () => {
  it('returns 401 without a token', async () => {
    const application = await buildTestApplication({});

    const response = await application.inject({ method: 'GET', url: `/companies/${companyAId}/service-templates` });

    expect(response.statusCode).toBe(401);
    await application.close();
  });

  it('returns 404 for another tenant without querying templates', async () => {
    const findMany = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, serviceTemplate: { findMany } });

    const response = await application.inject({
      method: 'GET',
      url: `/companies/${companyBId}/service-templates`,
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(404);
    expect(findMany).not.toHaveBeenCalled();
    await application.close();
  });

  it('lists active templates of the member company for a VIEWER', async () => {
    const findMany = vi.fn(async () => [buildTemplate(companyAId)]);
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, serviceTemplate: { findMany } });

    const response = await application.inject({
      method: 'GET',
      url: `/companies/${companyAId}/service-templates`,
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([serializedTemplate(companyAId)]);
    expect(findMany).toHaveBeenCalledWith({ where: { companyId: companyAId, isActive: true }, orderBy: { name: 'asc' } });
    await application.close();
  });
});

describe('POST /companies/:companyId/service-templates', () => {
  it('returns 403 for a VIEWER and creates nothing', async () => {
    const create = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, serviceTemplate: { create } });

    const response = await application.inject({
      method: 'POST',
      url: `/companies/${companyAId}/service-templates`,
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) },
      payload: { name: 'Consulting' }
    });

    expect(response.statusCode).toBe(403);
    expect(create).not.toHaveBeenCalled();
    await application.close();
  });

  it('creates a template bound to the path company for an ACCOUNTANT', async () => {
    const create = vi.fn(async () => buildTemplate(companyAId));
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') }, serviceTemplate: { create } });

    const response = await application.inject({
      method: 'POST',
      url: `/companies/${companyAId}/service-templates`,
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) },
      payload: { name: 'Consulting', unit: 'h' }
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(serializedTemplate(companyAId));
    expect(create).toHaveBeenCalledWith({ data: { companyId: companyAId, name: 'Consulting', unit: 'h', vatRate: '23', description: null } });
    await application.close();
  });
});

describe('PATCH /companies/:companyId/service-templates/:tid', () => {
  const patch = (application: Awaited<ReturnType<typeof buildTestApplication>>) =>
    application.inject({
      method: 'PATCH',
      url: `/companies/${companyAId}/service-templates/template-1`,
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) },
      payload: { name: 'Renamed' }
    });

  it('returns 403 for a VIEWER', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, serviceTemplate: { update } });

    const response = await patch(application);

    expect(response.statusCode).toBe(403);
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the template belongs to another company and does not update it', async () => {
    const findUnique = vi.fn(async () => buildTemplate(companyBId));
    const update = vi.fn();
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ADMIN') },
      serviceTemplate: { findUnique, update }
    });

    const response = await patch(application);

    expect(response.statusCode).toBe(404);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'template-1' } });
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('updates a template of the member company', async () => {
    const findUnique = vi.fn(async () => buildTemplate(companyAId));
    const update = vi.fn(async () => ({ ...buildTemplate(companyAId), name: 'Renamed' }));
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') },
      serviceTemplate: { findUnique, update }
    });

    const response = await patch(application);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ...serializedTemplate(companyAId), name: 'Renamed' });
    expect(update).toHaveBeenCalledWith({ where: { id: 'template-1' }, data: { name: 'Renamed' } });
    await application.close();
  });

  it('returns 400 for an empty payload', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') },
      serviceTemplate: { findUnique: vi.fn(async () => buildTemplate(companyAId)), update }
    });

    const response = await application.inject({
      method: 'PATCH',
      url: `/companies/${companyAId}/service-templates/template-1`,
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) },
      payload: {}
    });

    expect(response.json()).toEqual({ statusCode: 400, error: 'Bad Request', message: 'No updatable fields provided' });
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });
});

describe('DELETE /companies/:companyId/service-templates/:tid', () => {
  const remove = (application: Awaited<ReturnType<typeof buildTestApplication>>) =>
    application.inject({
      method: 'DELETE',
      url: `/companies/${companyAId}/service-templates/template-1`,
      headers: mutationHeaders,
      cookies: { auth_token: signAccessToken(application) }
    });

  it('returns 403 for a VIEWER', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('VIEWER') }, serviceTemplate: { update } });

    const response = await remove(application);

    expect(response.statusCode).toBe(403);
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the template belongs to another company and does not deactivate it', async () => {
    const update = vi.fn();
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ADMIN') },
      serviceTemplate: { findUnique: vi.fn(async () => buildTemplate(companyBId)), update }
    });

    const response = await remove(application);

    expect(response.statusCode).toBe(404);
    expect(update).not.toHaveBeenCalled();
    await application.close();
  });

  it('soft-deletes a template of the member company', async () => {
    const update = vi.fn(async () => buildTemplate(companyAId));
    const application = await buildTestApplication({
      companyMembership: { findUnique: buildMembershipLookup('ACCOUNTANT') },
      serviceTemplate: { findUnique: vi.fn(async () => buildTemplate(companyAId)), update }
    });

    const response = await remove(application);

    expect(response.statusCode).toBe(204);
    expect(update).toHaveBeenCalledWith({ where: { id: 'template-1' }, data: { isActive: false } });
    await application.close();
  });
});
