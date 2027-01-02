import { decrypt } from '@ksiegowy/shared-utils';
import { Builder } from 'builder-pattern';
import type { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { loadAuthConfig } from '../lib/auth-config.js';

let application: FastifyInstance | undefined;
beforeEach(() => {
  vi.stubEnv('ADVISOR_ENABLED', 'true');
  vi.stubEnv('CORS_ORIGIN', 'http://localhost:3000');
  vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64));
});
afterEach(async () => { await application?.close(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function startApplication(models: object) {
  const database = Builder<PrismaClient>()
    .companyMembership({ findUnique: vi.fn().mockResolvedValue({ id: 'membership', companyId: 'company', role: 'ADMIN',
      company: { advisorPolicy: { enabled: true, allowedProviders: ['OPENAI'], retentionDays: 30 } } }) } as never)
    .build();
  Object.assign(database, models);
  application = await buildApp({ logger: false, prismaClient: database, householdDatabaseClient: {} as never,
    authConfig: loadAuthConfig({ NODE_ENV: 'test', JWT_SECRET: 'access-test-secret', JWT_REFRESH_SECRET: 'refresh-test-secret' }) });
  await application.ready();
  const token = (application.jwt as unknown as { access: { sign: (payload: object) => string } }).access.sign({ sub: 'user', email: 'user@example.com', companies: [] });
  return (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, payload?: object) => application!.inject({ method,
    url: `/companies/company/advisor${path}`, cookies: { auth_token: token }, headers: { origin: 'http://localhost:3000' }, ...(payload ? { payload } : {}) });
}

const connectionIdentifier = { membershipId_provider: { membershipId: 'membership', provider: 'OPENAI' } };

describe('advisorSettingsRoutes()', () => {
  describe('GET /settings', () => {
    it('reads the connections of the membership and exposes only whether a credential is stored', async () => {
      const findMany = vi.fn().mockResolvedValue([
        { provider: 'OPENAI', model: 'model', credentialEncrypted: 'ciphertext', testedAt: new Date('2026-10-01T10:00:00.000Z') },
        { provider: 'OLLAMA', model: 'local', credentialEncrypted: null, testedAt: null },
      ]);
      const send = await startApplication({ advisorConnection: { findMany } });
      const response = await send('GET', '/settings');
      expect(response.json().connections).toEqual([
        { provider: 'OPENAI', model: 'model', hasCredential: true, testedAt: '2026-10-01T10:00:00.000Z' },
        { provider: 'OLLAMA', model: 'local', hasCredential: false, testedAt: null },
      ]);
      expect(response.body).not.toContain('ciphertext');
      expect(findMany).toHaveBeenCalledWith({ where: { membershipId: 'membership' }, select: { provider: true, model: true, credentialEncrypted: true, testedAt: true } });
    });
  });

  describe('PATCH /policy', () => {
    it('saves the company policy and shortens existing history in one transaction', async () => {
      const upsert = vi.fn().mockReturnValue('upsert');
      const executeRaw = vi.fn().mockReturnValue('update');
      const transaction = vi.fn().mockResolvedValue([]);
      const send = await startApplication({ companyAdvisorPolicy: { upsert }, $executeRaw: executeRaw, $transaction: transaction });
      const body = { enabled: true, allowedProviders: ['OPENAI'], allowedConnectors: ['CLAUDE'], retentionDays: 7 };
      expect((await send('PATCH', '/policy', body)).json()).toEqual({ saved: true });
      expect(upsert).toHaveBeenCalledWith({ where: { companyId: 'company' }, create: { companyId: 'company', ...body }, update: body });
      expect(executeRaw.mock.calls[0]?.slice(1)).toEqual([7, 'company']);
      expect(executeRaw.mock.calls[0]?.[0].join('?')).toContain('WHERE conversation."membershipId" = membership."id" AND membership."companyId" = ?');
      expect(transaction).toHaveBeenCalledWith(['upsert', 'update']);
    });
  });

  describe('PUT /connections/:provider', () => {
    it('stores the credential encrypted and resets the test time', async () => {
      const findUnique = vi.fn().mockResolvedValue(null);
      const upsert = vi.fn().mockResolvedValue({});
      const send = await startApplication({ advisorConnection: { findUnique, upsert } });
      expect((await send('PUT', '/connections/OPENAI', { model: 'model', credential: 'private-key' })).json()).toEqual({ saved: true });
      expect(findUnique).toHaveBeenCalledWith({ where: connectionIdentifier });
      const data = { model: 'model', testedAt: null, credentialEncrypted: expect.any(String), credentialNonce: expect.any(String) };
      expect(upsert).toHaveBeenCalledWith({ where: connectionIdentifier, create: { membershipId: 'membership', provider: 'OPENAI', ...data }, update: data });
      const saved = upsert.mock.calls[0]![0].update;
      expect(decrypt(saved.credentialEncrypted, saved.credentialNonce, 'a'.repeat(64))).toBe('private-key');
    });

    it('keeps the stored credential when none is submitted', async () => {
      const upsert = vi.fn().mockResolvedValue({});
      const send = await startApplication({ advisorConnection: { findUnique: vi.fn().mockResolvedValue({ credentialEncrypted: 'stored' }), upsert } });
      await send('PUT', '/connections/OPENAI', { model: 'model' });
      expect(upsert.mock.calls[0]![0].update).toEqual({ model: 'model', testedAt: null });
    });

    it('requires a credential for a first hosted connection', async () => {
      const upsert = vi.fn();
      const send = await startApplication({ advisorConnection: { findUnique: vi.fn().mockResolvedValue(null), upsert } });
      const response = await send('PUT', '/connections/OPENAI', { model: 'model' });
      expect(response.json()).toEqual({ code: 'CREDENTIAL_REQUIRED', message: 'API credential is required' });
      expect(upsert).not.toHaveBeenCalled();
    });
  });

  describe('DELETE /connections/:provider', () => {
    it('deletes only the connection of the membership', async () => {
      const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
      const send = await startApplication({ advisorConnection: { deleteMany } });
      expect((await send('DELETE', '/connections/OPENAI')).json()).toEqual({ deleted: true });
      expect(deleteMany).toHaveBeenCalledWith({ where: { membershipId: 'membership', provider: 'OPENAI' } });
    });
  });

  describe('POST /connections/:provider/test', () => {
    it('stamps the test time only on the unchanged connection', async () => {
      const updateMany = vi.fn().mockResolvedValue({ count: 1 });
      const send = await startApplication({ advisorConnection: { updateMany,
        findUnique: vi.fn().mockResolvedValue({ id: 'connection', provider: 'OPENAI', model: 'model', credentialEncrypted: null, credentialNonce: null }) } });
      const answer = { status: 'needs_clarification', shortAnswer: 'Ready', explanation: 'Ready', assumptions: [], questions: ['Question?'], evidenceIds: [], sourceIds: [], containsTaxGuidance: false };
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(answer) } }] }),
        { headers: { 'content-type': 'application/json' } })));
      const response = await send('POST', '/connections/OPENAI/test');
      expect(response.statusCode).toBe(200);
      const { testedAt } = response.json();
      expect(updateMany).toHaveBeenLastCalledWith({ where: { id: 'connection', model: 'model', credentialEncrypted: null }, data: { testedAt: new Date(testedAt) } });
    });
  });
});
