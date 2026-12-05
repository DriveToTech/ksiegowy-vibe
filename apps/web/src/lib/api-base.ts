// API_URL is a server-side runtime env var for container-to-container calls (e.g. Docker).
// NEXT_PUBLIC_API_URL is baked in at build time for browser requests.
export const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface SessionCookieReader {
  get(name: string): { value: string } | undefined;
}

// The web app's public origin. APP_URL must equal the API's CORS_ORIGIN; both
// default to http://localhost:3000 outside production.
export function webOrigin(): string {
  return new URL(process.env.APP_URL ?? 'http://localhost:3000').origin;
}

// Headers for every server-side (route handler, server component) call to the
// API that acts for the signed-in browser. The API's mutation origin guard
// rejects a cookie-authenticated POST/PUT/PATCH/DELETE without the configured
// web Origin, and server-side fetch sends no Origin, so the web server states
// its own origin here. It is set on reads too, so a mutation added later
// cannot forget it.
export function forwardedSessionHeaders(cookieStore: SessionCookieReader): Record<string, string> {
  const cookieHeader = ['auth_token', 'refresh_token']
    .map((name) => {
      const value = cookieStore.get(name)?.value;
      return value ? `${name}=${value}` : null;
    })
    .filter((part): part is string => part !== null)
    .join('; ');

  return { Origin: webOrigin(), ...(cookieHeader ? { Cookie: cookieHeader } : {}) };
}
