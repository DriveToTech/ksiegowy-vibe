import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { API_BASE, forwardedSessionHeaders, webOrigin } from '../../../../lib/api-base';

export async function POST(request: NextRequest): Promise<NextResponse> {
  // This handler forwards the session to the API under the web Origin, so it
  // repeats the API's mutation origin guard for the browser's own form POST.
  if (request.headers.get('origin') !== webOrigin()) {
    return NextResponse.json({ message: 'Origin not allowed' }, { status: 403 });
  }

  await fetch(`${API_BASE}/auth/logout`, {
    method: 'POST',
    // No Content-Type: the request has no body, and Fastify rejects an empty JSON body with 400.
    headers: forwardedSessionHeaders(request.cookies),
    cache: 'no-store',
  }).catch(() => undefined);

  const response = NextResponse.redirect(new URL('/login', webOrigin()));
  response.cookies.delete('auth_token');
  response.cookies.delete('refresh_token');
  response.cookies.delete('active_company');
  response.cookies.delete('active_mode');
  response.cookies.delete('active_household');
  return response;
}
