import { afterEach, describe, expect, it, vi } from 'vitest';
import LoginPage from './page';

const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((destination: string): never => {
    throw new Error(`redirect:${destination}`);
  })
}));

vi.mock('next/navigation', () => ({ redirect }));
vi.mock('../../lib/auth', () => ({
  getOptionalAuthSession: async () => ({ authenticated: true }),
  landingPathForSession: () => '/household'
}));

describe('LoginPage()', () => {
  afterEach(() => redirect.mockClear());

  it.each(['//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', 'https://evil.example'])(
    'redirects a signed-in user with next=%j to the landing path',
    async (next) => {
      await expect(LoginPage({ searchParams: Promise.resolve({ next }) })).rejects.toThrow();

      expect(redirect).toHaveBeenCalledWith('/household');
    }
  );

  it('falls back to the landing path when next is repeated', async () => {
    await expect(LoginPage({ searchParams: Promise.resolve({ next: ['/a', '/b'] }) })).rejects.toThrow();

    expect(redirect).toHaveBeenCalledWith('/household');
  });

  it('keeps a local path with its query string', async () => {
    await expect(LoginPage({ searchParams: Promise.resolve({ next: '/dashboard/invoices?page=2' }) })).rejects.toThrow();

    expect(redirect).toHaveBeenCalledWith('/dashboard/invoices?page=2');
  });
});
