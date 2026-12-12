import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { webOrigin } from './lib/api-base';
import { ACTIVE_MODE_COOKIE_NAME, MODE_COOKIE_MAX_AGE } from './lib/mode';

/**
 * Two request-level concerns for the app sections:
 *
 * 1. /dashboard without any session cookie is redirected to login before
 *    rendering. This is a coarse presence check only; the dashboard layout
 *    (requireAuthSession) stays authoritative for token validity and refresh.
 * 2. The active_mode cookie is kept truthful to where the user actually is.
 *    A household page reached without it (a bookmark, a shared link, a fresh
 *    session after logout) would otherwise leave the session in the 'business'
 *    default. ModeSwitch still writes the cookie for cross-navigation
 *    persistence; this only corrects it when the path and the cookie disagree.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isHouseholdRoute = pathname === '/household' || pathname.startsWith('/household/');
  const isBusinessRoute = pathname === '/dashboard' || pathname.startsWith('/dashboard/');
  if (!isHouseholdRoute && !isBusinessRoute) return NextResponse.next();

  // A refresh token alone is enough: the layout renews the session with it.
  if (isBusinessRoute && !request.cookies.has('auth_token') && !request.cookies.has('refresh_token')) {
    // The configured web origin, not request.url: behind a proxy the request host is internal.
    const loginUrl = new URL('/login', webOrigin());
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  const desiredMode = isHouseholdRoute ? 'personal' : 'business';
  if (request.cookies.get(ACTIVE_MODE_COOKIE_NAME)?.value === desiredMode) {
    return NextResponse.next();
  }

  const response = NextResponse.next();
  response.cookies.set(ACTIVE_MODE_COOKIE_NAME, desiredMode, {
    path: '/',
    maxAge: MODE_COOKIE_MAX_AGE,
    sameSite: 'lax',
  });
  return response;
}

export const config = {
  matcher: ['/household/:path*', '/dashboard/:path*'],
};
