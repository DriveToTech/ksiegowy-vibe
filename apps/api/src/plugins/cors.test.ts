import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { corsPlugin } from './cors.js';

afterEach(() => vi.unstubAllEnvs());

describe('corsPlugin()', () => {
  it.each([
    ['empty', '', 'CORS_ORIGIN must be set in production'],
    ['missing', undefined, 'CORS_ORIGIN must be set in production'],
    ['wildcard', '*', 'CORS_ORIGIN must be one explicit HTTP(S) origin'],
    ['multiple-origin', 'https://one.example,https://two.example', 'CORS_ORIGIN must be one explicit HTTP(S) origin']
  ])('refuses to start in production with %s CORS_ORIGIN', async (_case, origin, message) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CORS_ORIGIN', origin);
    await expect(Fastify().register(corsPlugin).ready()).rejects.toThrow(message);
  });

  it.each([
    ['a different origin', 'https://other.example'],
    ['a different scheme', 'http://app.example'],
    ['an unparsable value', 'not a url']
  ])('refuses to start when APP_URL (%s) does not match CORS_ORIGIN',async (_case, appUrl) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CORS_ORIGIN', 'https://app.example');
    vi.stubEnv('APP_URL', appUrl);
    await expect(Fastify().register(corsPlugin).ready()).rejects.toThrow(`APP_URL origin must equal CORS_ORIGIN (https://app.example), got "${appUrl}"`);
  });

  it('starts when the APP_URL origin equals CORS_ORIGIN', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CORS_ORIGIN', 'https://app.example');
    vi.stubEnv('APP_URL', 'https://app.example/');
    await expect(Fastify().register(corsPlugin).ready()).resolves.toBeDefined();
  });

  it.each([
    ['empty', ''],
    ['missing', undefined]
  ])('keeps the localhost fallback outside production with %s CORS_ORIGIN', async (_case, origin) => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('CORS_ORIGIN', origin);
    const application = Fastify();
    await application.register(corsPlugin).ready();
    const response = await application.inject({ method: 'GET', url: '/' });
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    await application.close();
  });
});
