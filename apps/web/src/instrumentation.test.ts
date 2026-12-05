import { afterEach, describe, expect, it, vi } from 'vitest';
import { register } from './instrumentation';

// Next only logs an error thrown from register() and keeps serving, so a
// misconfigured server must exit instead.
describe('register()', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    ['missing', undefined, 'APP_URL must be set in production to the public web origin (equal to the API CORS_ORIGIN)'],
    ['empty', '', 'APP_URL must be set in production to the public web origin (equal to the API CORS_ORIGIN)'],
    ['unparsable', 'not a url', 'APP_URL must be an absolute http(s) URL, got "not a url"'],
    ['scheme-less', 'app.example:3000', 'APP_URL must be an absolute http(s) URL, got "app.example:3000"'],
  ])('exits the server in production with a %s APP_URL', (_case, appUrl, message) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_URL', appUrl);
    const exitMock = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    const errorMock = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    register();

    expect(errorMock).toHaveBeenCalledWith(`Web server configuration error: ${message}`);
    expect(exitMock).toHaveBeenCalledWith(1);
  });

  it.each([
    ['production with an absolute APP_URL', 'production', 'https://app.example'],
    ['development without APP_URL (localhost default)', 'development', undefined],
  ])('keeps the server running in %s', (_case, nodeEnvironment, appUrl) => {
    vi.stubEnv('NODE_ENV', nodeEnvironment);
    vi.stubEnv('APP_URL', appUrl);
    const exitMock = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);

    register();

    expect(exitMock).not.toHaveBeenCalled();
  });
});
