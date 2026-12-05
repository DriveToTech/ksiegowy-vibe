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
      headers: { Origin: appOrigin, Cookie: 'auth_token=expired-access; refresh_token=valid-refresh' },
      cache: 'no-store',
      redirect: 'manual',
    });
  });

  it('does not forward an external next to login and clears the session cookies when the API rejects the refresh token', async () => {
    const response = await requestRefresh('%2F%2Fevil.example', 401);

    expect(response.headers.get('location')).toBe(`${appOrigin}/login?next=%2F`);
    expect(response.headers.getSetCookie().map((cookie) => cookie.split('=')[0])).toEqual(['auth_token', 'refresh_token', 'active_company', 'active_mode', 'active_household']);
  });

  it('keeps the session cookies and sends the browser to login when the API fails without rejecting the token', async () => {
    const response = await requestRefresh(encodeURIComponent('/dashboard'), 503);

    expect(response.headers.get('location')).toBe(`${appOrigin}/login?next=%2Fdashboard`);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('keeps the session cookies and sends the browser to login when the API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    const response = await GET(new NextRequest(`${appOrigin}/api/session/refresh?next=%2Fdashboard`));

    expect(response.headers.get('location')).toBe(`${appOrigin}/login?next=%2Fdashboard`);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('falls back to the same web origin as the rest of the app, not the host the request arrived on', async () => {
    vi.stubEnv('APP_URL', undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));

    const response = await GET(new NextRequest('http://web:3000/api/session/refresh?next=%2Fdashboard'));

    expect(response.headers.get('location')).toBe(`${appOrigin}/dashboard`);
  });

  it('rejects a cross-site refresh navigation before calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest(`${appOrigin}/api/session/refresh`, { headers: { 'sec-fetch-site': 'cross-site', cookie: 'refresh_token=valid-refresh' } });

    const response = await GET(request);

    expect(response.status).toBe(403);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['same-origin', 'same-site', 'none'])('accepts a refresh navigation with sec-fetch-site %s', async (fetchSite) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));

    const response = await GET(new NextRequest(`${appOrigin}/api/session/refresh`, { headers: { 'sec-fetch-site': fetchSite } }));

    expect(response.headers.get('location')).toBe(`${appOrigin}/`);
  });
});
