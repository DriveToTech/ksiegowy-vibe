import type { PrismaClient } from '@prisma/client';
import { KsefClientError } from '@ksiegowy/ksef-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app.js';
import type { BuildAppOptions } from '../../app.js';
import type { AuthConfig } from '../../lib/auth-config.js';

const serviceFailure = vi.hoisted(() => ({ error: new Error('unset') }));

vi.mock('../../services/invoice-ksef-submission.service.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  submitInvoiceToKsef: vi.fn(async () => { throw serviceFailure.error; }),
}));

vi.mock('../../services/ksef-submission-status.service.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  attachKsefSubmissionReferences: vi.fn(async () => { throw serviceFailure.error; }),
  pollKsefSubmissionStatus: vi.fn(async () => { throw serviceFailure.error; }),
}));

const householdDatabase = { $disconnect: vi.fn(async () => undefined) } as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>;
const authConfig: AuthConfig = {
  nodeEnv: 'test',
  jwt: { accessSecret: 'test-access-secret', refreshSecret: 'test-refresh-secret', accessTtl: '15m', refreshTtl: '30d' },
  cookies: { accessTokenName: 'auth_token', refreshTokenName: 'refresh_token', accessMaxAgeSeconds: 900, refreshMaxAgeSeconds: 2592000, secure: false, sameSite: 'lax', path: '/' },
  google: { enabled: false, missingEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'], providedEnv: [] },
};

const requestKsefRoute = async (route: 'submit-ksef' | 'ksef-reconcile' | 'ksef-status') => {
  vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64));
  const prisma = {
    companyMembership: { findUnique: vi.fn(async () => ({ companyId: 'company-1', userId: 'user-1', role: 'ADMIN' })) },
    company: { findUnique: vi.fn(async () => ({ ksefEnv: 'TEST' })) },
    invoice: {
      findUnique: vi.fn(async () => ({
        id: 'invoice-1', companyId: 'company-1', environment: 'TEST', status: 'ISSUED', invoiceNumber: 'FV 1/1/2026', ksefStates: [],
      })),
    },
    ksefSubmission: { findFirst: vi.fn(async () => ({ id: 'submission-1' })) },
  } as unknown as PrismaClient;
  const app = await buildApp({ logger: false, prismaClient: prisma, householdDatabaseClient: householdDatabase, authConfig });
  const token = (app.jwt as unknown as { access: { sign: (value: object) => string } }).access.sign({ sub: 'user-1', email: 'test@example.com', name: 'Test User' });
  const response = await app.inject({
    method: route === 'ksef-status' ? 'GET' : 'POST',
    url: `/companies/company-1/invoices/invoice-1/${route}`,
    cookies: { auth_token: token },
    headers: { 'x-ksef-environment': 'TEST', origin: 'http://localhost:3000' },
    ...(route === 'ksef-reconcile' ? { payload: { sessionReferenceNumber: 'session-1', referenceNumber: 'reference-1' } } : {}),
  });
  await app.close();
  return response;
};

describe('KSeF routes error bodies', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['submit-ksef', 'KSeF submission failed'],
    ['ksef-reconcile', 'KSeF reconciliation failed'],
    ['ksef-status', 'KSeF status poll failed'],
  ] as const)('%s hides the text of an untyped failure', async (route, fixedMessage) => {
    serviceFailure.error = new Error('connect ECONNREFUSED 10.0.0.1:5432 secret');

    const response = await requestKsefRoute(route);

    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({
      statusCode: 502,
      error: 'Bad Gateway',
      message: fixedMessage,
      code: route === 'submit-ksef' ? 'KSEF_SUBMISSION_FAILED' : route === 'ksef-reconcile' ? 'KSEF_RECONCILIATION_FAILED' : 'KSEF_STATUS_POLL_FAILED',
    });
    expect(response.body).not.toContain('ECONNREFUSED');
  });

  it.each([
    ['submit-ksef', 'KSeF submission failed'],
    ['ksef-reconcile', 'KSeF reconciliation failed'],
    ['ksef-status', 'KSeF status poll failed'],
  ] as const)('%s returns only the summary of a KsefClientError', async (route, fixedMessage) => {
    serviceFailure.error = new KsefClientError({
      message: 'KSeF request failed before receiving a response; environment=TEST; endpoint=https://secret.internal/api; details=token=abc123',
      code: 'NETWORK_ERROR',
      environment: 'TEST',
    });

    const response = await requestKsefRoute(route);

    expect(response.statusCode).toBe(502);
    expect(response.json().message).toBe(`${fixedMessage}: KSeF request failed before receiving a response`);
    expect(response.body).not.toContain('secret.internal');
    expect(response.body).not.toContain('abc123');
  });
});
