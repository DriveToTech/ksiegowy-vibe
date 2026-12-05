import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const appOrigin = 'http://localhost:3000';

describe('POST()', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('logs out at the API with the configured web Origin and clears the session cookies', async () => {
    vi.stubEnv('APP_URL', appOrigin);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest(`${appOrigin}/api/session/logout`, {
      method: 'POST',
      headers: { origin: appOrigin, cookie: 'auth_token=access; refresh_token=refresh' },
    });

    const response = await POST(request);

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/auth/logout', {
      method: 'POST',
      headers: { Origin: appOrigin, Cookie: 'auth_token=access; refresh_token=refresh' },
      cache: 'no-store',
    });
    expect(response.headers.get('location')).toBe(`${appOrigin}/login`);
    expect(response.headers.getSetCookie()).toEqual(expect.arrayContaining([expect.stringMatching(/^auth_token=;/), expect.stringMatching(/^refresh_token=;/)]));
  });

  it('redirects to login on the configured web origin, not the host the request arrived on', async () => {
    vi.stubEnv('APP_URL', appOrigin);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
    const request = new NextRequest('http://0.0.0.0:3000/api/session/logout', { method: 'POST', headers: { origin: appOrigin } });

    const response = await POST(request);

    expect(response.headers.get('location')).toBe(`${appOrigin}/login`);
  });

  it.each([
    ['a foreign Origin', { origin: 'https://attacker.example' }],
    ['no Origin', {}],
  ])('rejects a logout form posted with %s before calling the API', async (_case, originHeader) => {
    vi.stubEnv('APP_URL', appOrigin);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest(`${appOrigin}/api/session/logout`, {
      method: 'POST',
      headers: { ...originHeader, cookie: 'auth_token=access' },
    });

    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
