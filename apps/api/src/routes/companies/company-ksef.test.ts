import { decrypt } from '@ksiegowy/shared-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMembershipLookup, buildTestApplication, companyAId, mutationHeaders, signAccessToken } from '../tenant-isolation-fixtures.js';

const encryptionKey = '0'.repeat(64);

const send = async (
  models: object,
  method: 'GET' | 'PUT' | 'PATCH',
  path: string,
  { payload, role = 'ADMIN' }: { payload?: object; role?: 'ADMIN' | 'ACCOUNTANT' | 'VIEWER' } = {},
) => {
  const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup(role) }, ...models });
  const response = await application.inject({
    method,
    url: `/companies/${companyAId}/${path}`,
    headers: mutationHeaders,
    cookies: { auth_token: signAccessToken(application) },
    ...(payload ? { payload } : {}),
  });
  await application.close();

  return response;
};

const buildTransactionModels = (ksefEnv: 'TEST' | 'PRODUCTION' | null) => {
  const transactionClient = {
    companyKsefCredential: { upsert: vi.fn() },
    company: { findUnique: vi.fn(async () => (ksefEnv ? { ksefEnv } : null)), update: vi.fn() },
    ksefSession: { deleteMany: vi.fn() },
  };

  return { transactionClient, $transaction: vi.fn(async (work: (client: typeof transactionClient) => Promise<void>) => work(transactionClient)) };
};

beforeEach(() => {
  vi.stubEnv('ENCRYPTION_KEY', encryptionKey);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /companies/:id/ksef-settings', () => {
  it('returns the default environment and token presence', async () => {
    const findMany = vi.fn(async () => [{ environment: 'PRODUCTION' }]);
    const response = await send(
      { company: { findUnique: vi.fn(async () => ({ ksefEnv: 'TEST' })) }, companyKsefCredential: { findMany } },
      'GET', 'ksef-settings', { role: 'VIEWER' },
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      defaultEnvironment: 'TEST',
      credentials: [{ environment: 'TEST', hasToken: false }, { environment: 'PRODUCTION', hasToken: true }],
    });
    expect(findMany).toHaveBeenCalledWith({ where: { companyId: companyAId }, select: { environment: true } });
  });

  it('returns 404 when the company row is missing', async () => {
    const response = await send(
      { company: { findUnique: vi.fn(async () => null) }, companyKsefCredential: { findMany: vi.fn(async () => []) } },
      'GET', 'ksef-settings',
    );

    expect(response.statusCode).toBe(404);
  });
});

describe('PUT /companies/:id/ksef-credentials/:environment', () => {
  const put = (models: object, options: { role?: 'ADMIN' | 'ACCOUNTANT' } = {}, environment = 'TEST') =>
    send(models, 'PUT', `ksef-credentials/${environment}`, { payload: { ksefToken: 'token' }, ...options });

  it.each([['TEST', 1], ['PRODUCTION', 0]] as const)('stores the encrypted token when the default is %s', async (ksefEnv, companyUpdates) => {
    const { transactionClient, $transaction } = buildTransactionModels(ksefEnv);

    const response = await put({ $transaction });

    expect(response.statusCode).toBe(204);
    const { create } = transactionClient.companyKsefCredential.upsert.mock.calls[0]![0] as { create: { tokenEnc: string; tokenIv: string } };
    expect(decrypt(create.tokenEnc, create.tokenIv, encryptionKey)).toBe('token');
    expect(transactionClient.companyKsefCredential.upsert).toHaveBeenCalledWith({
      where: { companyId_environment: { companyId: companyAId, environment: 'TEST' } },
      create: { companyId: companyAId, environment: 'TEST', tokenEnc: create.tokenEnc, tokenIv: create.tokenIv },
      update: { tokenEnc: create.tokenEnc, tokenIv: create.tokenIv },
    });
    expect(transactionClient.company.update).toHaveBeenCalledTimes(companyUpdates);
    expect(transactionClient.ksefSession.deleteMany).toHaveBeenCalledWith({ where: { companyId: companyAId, environment: 'TEST' } });
  });

  it('returns 404 and keeps the session when the company is missing', async () => {
    const { transactionClient, $transaction } = buildTransactionModels(null);

    const response = await put({ $transaction });

    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe('Company not found');
    expect(transactionClient.ksefSession.deleteMany).not.toHaveBeenCalled();
  });

  it('returns 400 when the header environment differs', async () => {
    const $transaction = vi.fn();

    const response = await put({ $transaction }, {}, 'PRODUCTION');

    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe('x-ksef-environment must match the requested environment PRODUCTION');
    expect($transaction).not.toHaveBeenCalled();
  });

  it('returns 500 without ENCRYPTION_KEY', async () => {
    vi.stubEnv('ENCRYPTION_KEY', '');
    const $transaction = vi.fn();

    const response = await put({ $transaction });

    expect(response.statusCode).toBe(500);
    expect(response.json().message).toBe('ENCRYPTION_KEY is not configured');
    expect($transaction).not.toHaveBeenCalled();
  });

  it('returns 403 for an ACCOUNTANT', async () => {
    const $transaction = vi.fn();

    const response = await put({ $transaction }, { role: 'ACCOUNTANT' });

    expect(response.statusCode).toBe(403);
    expect($transaction).not.toHaveBeenCalled();
  });
});

describe('PATCH /companies/:id/ksef-default-environment', () => {
  const patch = (models: object, options: { role?: 'ADMIN' | 'ACCOUNTANT' } = {}, defaultEnvironment = 'TEST') =>
    send(models, 'PATCH', 'ksef-default-environment', { payload: { defaultEnvironment }, ...options });

  it.each([
    [{ tokenEnc: 'enc', tokenIv: 'iv' }, 'enc', 'iv'],
    [null, null, null],
  ])('copies the stored credential %o onto the company', async (credential, ksefTokenEnc, ksefTokenIv) => {
    const findUnique = vi.fn(async () => credential);
    const update = vi.fn(async () => ({}));

    const response = await patch({ companyKsefCredential: { findUnique }, company: { update } });

    expect(response.statusCode).toBe(204);
    expect(findUnique).toHaveBeenCalledWith({
      where: { companyId_environment: { companyId: companyAId, environment: 'TEST' } },
      select: { tokenEnc: true, tokenIv: true },
    });
    expect(update).toHaveBeenCalledWith({ where: { id: companyAId }, data: { ksefEnv: 'TEST', ksefTokenEnc, ksefTokenIv } });
  });

  it('returns 400 when the header environment differs', async () => {
    const update = vi.fn();

    const response = await patch({ company: { update } }, {}, 'PRODUCTION');

    expect(response.statusCode).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it('returns 403 for an ACCOUNTANT', async () => {
    const response = await patch({}, { role: 'ACCOUNTANT' });

    expect(response.statusCode).toBe(403);
  });
});

describe('PATCH /companies/:id/ksef-settings', () => {
  const patch = (models: object, options: { role?: 'ADMIN' | 'ACCOUNTANT' } = {}, ksefEnv = 'TEST') =>
    send(models, 'PATCH', 'ksef-settings', { payload: { ksefToken: 'token', ksefEnv }, ...options });

  it('stores the token, makes the environment default and drops its session', async () => {
    const { transactionClient, $transaction } = buildTransactionModels('PRODUCTION');

    const response = await patch({ $transaction });

    expect(response.statusCode).toBe(204);
    const { create } = transactionClient.companyKsefCredential.upsert.mock.calls[0]![0] as { create: { tokenEnc: string; tokenIv: string } };
    expect(decrypt(create.tokenEnc, create.tokenIv, encryptionKey)).toBe('token');
    expect(transactionClient.company.update).toHaveBeenCalledWith({
      where: { id: companyAId },
      data: { ksefTokenEnc: create.tokenEnc, ksefTokenIv: create.tokenIv, ksefEnv: 'TEST' },
    });
    expect(transactionClient.ksefSession.deleteMany).toHaveBeenCalledWith({ where: { companyId: companyAId, environment: 'TEST' } });
  });

  it('returns 400 when the header environment differs', async () => {
    const $transaction = vi.fn();

    const response = await patch({ $transaction }, {}, 'PRODUCTION');

    expect(response.statusCode).toBe(400);
    expect($transaction).not.toHaveBeenCalled();
  });

  it('returns 403 for an ACCOUNTANT', async () => {
    const response = await patch({}, { role: 'ACCOUNTANT' });

    expect(response.statusCode).toBe(403);
  });
});
