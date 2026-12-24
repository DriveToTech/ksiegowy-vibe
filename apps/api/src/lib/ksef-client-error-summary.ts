import type { KsefClientError } from '@ksiegowy/ksef-client';

/**
 * KsefClientError messages append `environment=; endpoint=<URL>; status=; details=<raw KSeF body>` to a
 * summary sentence. Only that summary is client-safe; the rest belongs in server logs.
 */
export const summarizeKsefClientError = (error: KsefClientError): string => error.message.split('; environment=')[0]!;
