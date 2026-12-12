import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { API_BASE, forwardedSessionHeaders, webOrigin } from '../../../../lib/api-base';
import { resolveRedirectDestination } from '../../../../lib/redirect-destination';

export async function GET(request: NextRequest): Promise<NextResponse> {
  // GET is reached by top-level navigation, so a cross-site page could trigger
  // it. Renewal is harmless (stateless JWT re-issue, validated same-origin
  // destination), but there is no reason to serve it cross-site. Browsers
  // without Fetch Metadata send no header and stay allowed.
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return NextResponse.json({ message: 'Cross-site refresh not allowed' }, { status: 403 });
  }

  // '/' rather than a hardcoded protected route: the home page resolves the
  // mode-aware landing path via landingPathForSession() once a session exists.
  const next = resolveRedirectDestination(request.nextUrl.searchParams.get('next'), '/');

  // Redirect to the configured web origin, never request.url: behind a proxy or
  // in a container the request host is internal (0.0.0.0, web:3000), and a
  // localhost/127.0.0.1 mismatch would bind the cookies to the wrong host.
  const appOrigin = webOrigin();
  const loginUrl = new URL('/login', appOrigin);
  loginUrl.searchParams.set('next', next);

  const response = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    // No Content-Type: the request has no body, and Fastify rejects an empty JSON body with 400.
    headers: forwardedSessionHeaders(request.cookies),
    cache: 'no-store',
    redirect: 'manual',
  }).catch((error: Error) => {
    console.error('Session refresh could not reach the API:', error.message);
    return null;
  });

  // Only a 401 proves the refresh token is dead, so only then clear the session.
  // An API outage (5xx, network error) keeps the cookies: the login page lets the
  // user sign in again, and the session still works once the API is back.
  if (response?.status === 401) {
    const redirectResponse = NextResponse.redirect(loginUrl);
    redirectResponse.cookies.delete('auth_token');
    redirectResponse.cookies.delete('refresh_token');
    redirectResponse.cookies.delete('active_company');
    redirectResponse.cookies.delete('active_mode');
    redirectResponse.cookies.delete('active_household');
    return redirectResponse;
  }

  if (!response?.ok) return NextResponse.redirect(loginUrl);

  const redirectResponse = NextResponse.redirect(new URL(next, appOrigin));
  for (const cookie of response.headers.getSetCookie()) {
    redirectResponse.headers.append('set-cookie', cookie);
  }

  return redirectResponse;
}
