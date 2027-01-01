import type { KsefEnvironment, KsefPublicKeyCertificate } from '@ksiegowy/types';

import { buildErrorMessage, buildUrl, performJsonRequest, type KsefConnection } from './ksef-request.js';
import { KsefClientError } from './types.js';

const PUBLIC_KEYS_PATH = '/security/public-key-certificates';

export interface KsefPublicKeys {
  readonly tokenEncCert: string;
  readonly symmetricKeyEncCert: string;
}

/**
 * Fetches KSeF public key certificates. Returns two certs:
 * - KsefTokenEncryption: for encrypting the API token during auth
 * - SymmetricKeyEncryption: for encrypting the AES session key
 */
const fetchPublicKeys = async (
  fetchImplementation: typeof fetch,
  environment: KsefEnvironment
): Promise<{ tokenEncCert: string; symmetricKeyEncCert: string }> => {
  const endpointUrl = buildUrl(environment, PUBLIC_KEYS_PATH);

  const data = await performJsonRequest({
    fetchImplementation,
    environment,
    endpointUrl,
    method: 'GET',
    networkErrorCode: 'KSEF_PUBLIC_KEYS_NETWORK_ERROR',
    networkErrorSummary: 'KSeF public key fetch failed before receiving a response',
    networkErrorDetails: 'Check network connectivity and whether the KSeF environment is reachable.',
    httpErrorCode: 'KSEF_PUBLIC_KEYS_HTTP_ERROR',
    httpErrorSummary: 'KSeF public key fetch was rejected',
    httpErrorFallbackDetails: 'Verify the selected KSeF environment.',
    invalidJsonCode: 'KSEF_PUBLIC_KEYS_INVALID_JSON',
    invalidJsonSummary: 'KSeF public key response was not valid JSON'
  });

  if (!Array.isArray(data)) {
    throw new KsefClientError({
      code: 'KSEF_PUBLIC_KEYS_INVALID_RESPONSE',
      environment,
      endpointUrl,
      message: buildErrorMessage({
        summary: 'KSeF public key response is not an array',
        environment,
        endpointUrl
      })
    });
  }

  const certs = data as KsefPublicKeyCertificate[];
  const tokenEncCert = certs.find((c) => c.usage.includes('KsefTokenEncryption'));
  const symmetricKeyEncCert = certs.find((c) => c.usage.includes('SymmetricKeyEncryption'));

  if (!tokenEncCert || !symmetricKeyEncCert) {
    throw new KsefClientError({
      code: 'KSEF_PUBLIC_KEYS_MISSING',
      environment,
      endpointUrl,
      message: buildErrorMessage({
        summary: 'KSeF public key response is missing required certificates',
        environment,
        endpointUrl,
        details: `found=${certs.map((c) => c.usage.join(',')).join('; ')}`
      })
    });
  }

  return {
    tokenEncCert: tokenEncCert.certificate,
    symmetricKeyEncCert: symmetricKeyEncCert.certificate
  };
};

/** Public keys are fetched once per client instance and shared by authentication and sessions. */
export const createPublicKeyCache = ({ environment, fetchImplementation }: KsefConnection): (() => Promise<KsefPublicKeys>) => {
  let cachedPublicKeys: KsefPublicKeys | null = null;

  return async () => {
    if (!cachedPublicKeys) {
      cachedPublicKeys = await fetchPublicKeys(fetchImplementation, environment);
    }
    return cachedPublicKeys;
  };
};
