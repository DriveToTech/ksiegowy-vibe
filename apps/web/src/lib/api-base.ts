// API_URL is a server-side runtime env var for container-to-container calls (e.g. Docker).
// NEXT_PUBLIC_API_URL is baked in at build time for browser requests.
export const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface SessionCookieReader {
  get(name: string): { value: string } | undefined;
}

// The web app's public origin: the single source for redirects and for the
// Origin the web server sends to the API. APP_URL must equal the API's
// CORS_ORIGIN; both default to http://localhost:3000 outside production.
// Production refuses to start without it (see instrumentation.ts).
export function webOrigin(): string {
  const appUrl = process.env.APP_URL;
  if (!appUrl) {
    if (process.env.NODE_ENV === 'production') throw new Error('APP_URL must be set in production to the public web origin (equal to the API CORS_ORIGIN)');
    return 'http://localhost:3000';
  }

  const parsedUrl = URL.parse(appUrl);
  if (parsedUrl?.protocol !== 'http:' && parsedUrl?.protocol !== 'https:') throw new Error(`APP_URL must be an absolute http(s) URL, got "${appUrl}"`);
  return parsedUrl.origin;
}

// Headers for every server-side (route handler, server component) call to the
// API that acts for the signed-in browser. The API's mutation origin guard
// rejects a cookie-authenticated POST/PUT/PATCH/DELETE without the configured
// web Origin, and server-side fetch sends no Origin, so the web server states
// its own origin here. It is set on reads too, so a mutation added later
// cannot forget it.
//
// Because these headers vouch for the browser with the web origin, the API's
// origin guard no longer protects the original request. A route handler or
// server action that triggers a mutating API call must first verify the
// incoming request itself: check its Origin against webOrigin() (as
// api/session/logout does) or rely on Next server actions' built-in Origin
// check. Never forward a mutation for an unverified cross-site request.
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
