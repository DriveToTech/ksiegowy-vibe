import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxy } from './proxy';

describe('proxy()', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('redirects to login on the configured web origin, not the host the request arrived on', () => {
    vi.stubEnv('APP_URL', 'https://app.example');

    const response = proxy(new NextRequest('http://0.0.0.0:3000/dashboard'));

    expect(response.headers.get('location')).toBe('https://app.example/login?next=%2Fdashboard');
  });

  it('redirects a dashboard request without session cookies to login, keeping the requested path', () => {
    const response = proxy(new NextRequest('http://localhost:3000/dashboard/invoices?page=2'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost:3000/login?next=%2Fdashboard%2Finvoices');
  });

  it.each(['auth_token', 'refresh_token'])('lets a dashboard request with only %s through in business mode', (cookieName) => {
    const response = proxy(new NextRequest('http://localhost:3000/dashboard', { headers: { cookie: `${cookieName}=value` } }));

    expect(response.headers.get('location')).toBeNull();
    expect(response.cookies.get('active_mode')?.value).toBe('business');
  });

  it('leaves household authentication to the layout and only corrects the mode cookie', () => {
    const response = proxy(new NextRequest('http://localhost:3000/household/ledger'));

    expect(response.headers.get('location')).toBeNull();
    expect(response.cookies.get('active_mode')?.value).toBe('personal');
  });
});
