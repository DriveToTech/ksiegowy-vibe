import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as GoogleDriveModule from '../../services/backup/gdrive.js';
import { exchangeCodeAndStore, GDriveBackupProvider, getAuthUrl } from '../../services/backup/gdrive.js';
import { buildMembershipLookup, buildTestApplication, companyAId, mutationHeaders, signAccessToken, type TestApplication } from '../tenant-isolation-fixtures.js';

vi.mock('../../services/backup/gdrive.js', async () => ({
  ...(await vi.importActual<typeof GoogleDriveModule>('../../services/backup/gdrive.js')),
  exchangeCodeAndStore: vi.fn(),
  getAuthUrl: vi.fn(() => 'https://oauth.example.invalid/authorize')
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const runBackup = (application: TestApplication) =>
  application.inject({
    method: 'POST',
    url: '/backup/gdrive/run',
    headers: mutationHeaders,
    cookies: { auth_token: signAccessToken(application) },
    payload: { companyId: companyAId }
  });

const buildBackupApplication = async () => {
  vi.stubEnv('ENCRYPTION_KEY', 'test-encryption-key');
  const create = vi.fn(async () => ({}));
  const application = await buildTestApplication({ companyMembership: { findUnique: buildMembershipLookup('ADMIN') }, backupRun: { create } });
  return { application, create };
};

const expectedBackupRun = {
  provider: 'gdrive',
  companyId: companyAId,
  triggerSource: 'manual_admin',
  startedAt: expect.any(Date),
  finishedAt: expect.any(Date)
};

describe('POST /backup/gdrive/run', () => {
  it('records a successful run', async () => {
    const run = vi.spyOn(GDriveBackupProvider.prototype, 'run').mockResolvedValue({ provider: 'gdrive', filesCount: 2, bytesTotal: 30 });
    const { application, create } = await buildBackupApplication();

    const response = await runBackup(application);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ filesCount: 2, bytesTotal: 30 });
    expect(run).toHaveBeenCalledWith(expect.anything(), './storage', companyAId);
    expect(create).toHaveBeenCalledWith({ data: { ...expectedBackupRun, status: 'success', filesCount: 2, bytesTotal: 30, errorMessage: null } });
    await application.close();
  });

  it('records a failed run and returns 502 when the provider throws', async () => {
    vi.spyOn(GDriveBackupProvider.prototype, 'run').mockRejectedValue(new Error('Drive unavailable'));
    const { application, create } = await buildBackupApplication();

    const response = await runBackup(application);

    expect(response.json()).toEqual({ statusCode: 502, error: 'Bad Gateway', message: 'Backup failed: Drive unavailable' });
    expect(create).toHaveBeenCalledWith({
      data: { ...expectedBackupRun, status: 'error', filesCount: 0, bytesTotal: 0, errorMessage: 'Drive unavailable' }
    });
    await application.close();
  });
});

describe('GET /backup/gdrive/callback', () => {
  const callback = async (application: TestApplication) => {
    const cookies = { auth_token: signAccessToken(application) };
    const connected = await application.inject({ method: 'GET', url: `/backup/gdrive/connect?companyId=${companyAId}`, cookies });
    const state = connected.cookies.find((cookie) => cookie.name === 'backup_gdrive_oauth_state')!.value;
    return application.inject({
      method: 'GET',
      url: `/backup/gdrive/callback?code=code-1&state=${state}`,
      cookies: { ...cookies, backup_gdrive_oauth_state: state }
    });
  };

  it('stores the tokens for the company in the state and redirects', async () => {
    const { application } = await buildBackupApplication();

    const response = await callback(application);

    expect(getAuthUrl).toHaveBeenCalledTimes(1);
    expect(response.statusCode).toBe(302);
    expect(exchangeCodeAndStore).toHaveBeenCalledWith(expect.anything(), companyAId, 'code-1', 'test-encryption-key');
    await application.close();
  });

  it('returns 502 when the token exchange fails', async () => {
    vi.mocked(exchangeCodeAndStore).mockRejectedValueOnce(new Error('Google did not return required tokens'));
    const { application } = await buildBackupApplication();

    const response = await callback(application);

    expect(response.statusCode).toBe(502);
    expect(response.json().message).toBe('Google did not return required tokens');
    await application.close();
  });
});
