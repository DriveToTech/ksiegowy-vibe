import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const appOrigin = 'http://localhost:3000';

function requestRefresh(encodedNext: string, refreshStatus: number) {
  vi.stubEnv('APP_URL', appOrigin);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: refreshStatus })));
  return GET(new NextRequest(`${appOrigin}/api/session/refresh?next=${encodedNext}`));
}

describe('GET()', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    '%2F%2Fevil.example',
    '%2F%5Cevil.example',
    '%5C%5Cevil.example',
    '%2F%09%2Fevil.example',
    '%2F%0A%2Fevil.example',
    '%2F%0D%5Cevil.example',
    '%2F.%2F%2Fevil.example',
    '%2Fdashboard%2F%252e%252e%2F%2Fevil.example',
    '%2F%2F%5B',
    'https%3A%2F%2Fevil.example'
  ])('redirects next=%s to the default path after a successful refresh', async (encodedNext) => {
    const response = await requestRefresh(encodedNext, 200);

    expect(response.headers.get('location')).toBe(`${appOrigin}/`);
  });

  it('keeps a local path with its query string after a successful refresh', async () => {
    const response = await requestRefresh(encodeURIComponent('/dashboard/invoices?page=2&status=DRAFT#top'), 200);

    expect(response.headers.get('location')).toBe(`${appOrigin}/dashboard/invoices?page=2&status=DRAFT#top`);
  });

  it('sends the configured web Origin with the session cookies so the API origin guard accepts the refresh', async () => {
    vi.stubEnv('APP_URL', `${appOrigin}/ignored-path`);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest(`${appOrigin}/api/session/refresh`, {
      headers: { cookie: 'auth_token=expired-access; refresh_token=valid-refresh; active_mode=personal' },
    });

    await GET(request);

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/auth/refresh', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: appOrigin,
        Cookie: 'auth_token=expired-access; refresh_token=valid-refresh',
      },
      cache: 'no-store',
      redirect: 'manual',
    });
  });

  it('does not forward an external next to login when the refresh fails', async () => {
    const response = await requestRefresh('%2F%2Fevil.example', 401);

    expect(response.headers.get('location')).toBe(`${appOrigin}/login?next=%2F`);
  });
});
