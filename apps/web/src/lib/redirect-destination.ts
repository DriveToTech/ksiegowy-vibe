// Never a real host (RFC 2606): only used to see where the URL parser sends a value.
const RESOLUTION_ORIGIN = 'http://same-origin.invalid';

/**
 * The only way a user-controlled redirect target (the `next` parameter) may be used.
 * Returns a normalized local path, or the fallback for anything that could leave the app.
 */
export function resolveRedirectDestination(requestedDestination: unknown, fallbackPath: string): string {
  if (typeof requestedDestination !== 'string' || !requestedDestination.startsWith('/')) return fallbackPath;
  if (!URL.canParse(requestedDestination, RESOLUTION_ORIGIN)) return fallbackPath;

  const { origin, pathname, search, hash } = new URL(requestedDestination, RESOLUTION_ORIGIN);

  // Dot segments can normalize to a '//host' path ('/.//host'), which is protocol-relative once reused.
  if (origin !== RESOLUTION_ORIGIN || pathname.startsWith('//')) return fallbackPath;

  return `${pathname}${search}${hash}`;
}
