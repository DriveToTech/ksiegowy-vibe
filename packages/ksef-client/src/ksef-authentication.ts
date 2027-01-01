import type {
  KsefAuthRedeemResponse,
  KsefAuthRefreshResponse,
  KsefAuthStatusResponse,
  KsefAuthTokenResponse,
  KsefChallengeResponse,
  KsefEnvironment,
  KsefSessionInitResult
} from '@ksiegowy/types';

import { encryptKsefToken } from './auth.js';
import type { KsefPublicKeys } from './ksef-public-keys.js';
import { buildErrorMessage, buildUrl, extractNumber, extractString, isRecord, performJsonRequest, type KsefConnection } from './ksef-request.js';
import type { KsefClient, KsefTokenAuthInput } from './types.js';
import { KsefClientError } from './types.js';

const CHALLENGE_PATH = '/auth/challenge';
const KSEF_TOKEN_PATH = '/auth/ksef-token';
const AUTH_STATUS_PATH = '/auth'; // GET /auth/{referenceNumber}
const AUTH_REDEEM_PATH = '/auth/token/redeem';
const AUTH_REFRESH_PATH = '/auth/token/refresh';

/** KSeF processing codes (not HTTP statuses) that end an authentication attempt. 400 is kept from the legacy behaviour. */
const authenticationFailureStatusCodes: ReadonlySet<number> = new Set([400, 415, 425, 450, 460, 470, 480, 500, 550]);

const AUTH_POLL_INTERVAL_MS = 2000;
const AUTH_POLL_TIMEOUT_MS = 60000;

/**
 * Polls GET /auth/{referenceNumber} until status.code === 200 or timeout.
 */
const pollAuthStatus = async (
  fetchImplementation: typeof fetch,
  environment: KsefEnvironment,
  referenceNumber: string,
  authenticationToken: string
): Promise<void> => {
  const endpointUrl = buildUrl(environment, `${AUTH_STATUS_PATH}/${encodeURIComponent(referenceNumber)}`);
  const deadline = Date.now() + AUTH_POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const data = await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl,
      method: 'GET',
      headers: { Authorization: `Bearer ${authenticationToken}` },
      networkErrorCode: 'KSEF_AUTH_POLL_NETWORK_ERROR',
      networkErrorSummary: 'KSeF auth status poll failed before receiving a response',
      networkErrorDetails: 'Check network connectivity and whether the KSeF environment is reachable.',
      httpErrorCode: 'KSEF_AUTH_POLL_HTTP_ERROR',
      httpErrorSummary: 'KSeF auth status poll was rejected',
      httpErrorFallbackDetails: 'Verify the authentication token and reference number.',
      invalidJsonCode: 'KSEF_AUTH_POLL_INVALID_JSON',
      invalidJsonSummary: 'KSeF auth status poll response was not valid JSON'
    }) as KsefAuthStatusResponse;

    if (isRecord(data)) {
      // KSeF v2 returns processingCode at the top level; older responses may nest it under status.code
      const processingCode = typeof data.processingCode === 'number' ? data.processingCode : undefined;
      const nestedCode = isRecord(data.status) && typeof data.status.code === 'number' ? data.status.code : undefined;
      const code = processingCode ?? nestedCode;

      if (code === 200) return;
      if (code !== undefined && authenticationFailureStatusCodes.has(code)) {
        const description = isRecord(data.status) && typeof data.status.description === 'string'
          ? data.status.description
          : (typeof data.processingDescription === 'string' ? data.processingDescription : '');
        throw new KsefClientError({
          code: 'KSEF_AUTH_FAILED',
          environment,
          endpointUrl,
          ksefStatusCode: code,
          details: description,
          message: buildErrorMessage({
            summary: `KSeF authentication failed (code ${code})`,
            environment,
            endpointUrl,
            details: description
          })
        });
      }
    }

    await new Promise((resolve) => setTimeout(resolve, AUTH_POLL_INTERVAL_MS));
  }

  throw new KsefClientError({
    code: 'KSEF_AUTH_POLL_TIMEOUT',
    environment,
    endpointUrl,
    message: buildErrorMessage({
      summary: 'KSeF authentication polling timed out',
      environment,
      endpointUrl,
      details: `timeout=${AUTH_POLL_TIMEOUT_MS}ms`
    })
  });
};

export const createKsefAuthentication = (
  { environment, fetchImplementation }: KsefConnection,
  getPublicKeys: () => Promise<KsefPublicKeys>
): Pick<KsefClient, 'initAuthSession' | 'refreshAuthSession'> => ({
  /**
   * Full KSeF token authentication flow (Path B):
   * challenge → encrypt token → POST /auth/ksef-token → poll → redeem → return tokens
   */
  async initAuthSession(input: KsefTokenAuthInput): Promise<KsefSessionInitResult> {
    const publicKeys = await getPublicKeys();

    // Step 1: Get challenge
    const challengeUrl = buildUrl(environment, CHALLENGE_PATH);
    const challengeData = await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl: challengeUrl,
      method: 'POST',
      body: { contextIdentifier: { type: 'nip', value: input.nip } },
      networkErrorCode: 'KSEF_CHALLENGE_NETWORK_ERROR',
      networkErrorSummary: 'KSeF challenge request failed before receiving a response',
      networkErrorDetails: 'Check network connectivity and whether the KSeF environment is reachable.',
      httpErrorCode: 'KSEF_CHALLENGE_HTTP_ERROR',
      httpErrorSummary: 'KSeF challenge request was rejected',
      httpErrorFallbackDetails: 'Verify the NIP and selected environment.',
      invalidJsonCode: 'KSEF_CHALLENGE_INVALID_JSON',
      invalidJsonSummary: 'KSeF challenge response was not valid JSON'
    }) as KsefChallengeResponse;

    const challenge = extractString(challengeData, 'challenge', 'challenge response');
    const timestampMs = extractNumber(challengeData, 'timestampMs', 'challenge response');

    // Step 2: Encrypt token (raw token + timestamp, per KSeF v2 spec)
    const encryptedToken = encryptKsefToken(input.ksefToken, timestampMs, publicKeys.tokenEncCert);

    // Step 3: POST /auth/ksef-token
    const ksefTokenUrl = buildUrl(environment, KSEF_TOKEN_PATH);
    const authTokenData = await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl: ksefTokenUrl,
      method: 'POST',
      body: {
        challenge,
        contextIdentifier: { type: 'nip', value: input.nip },
        encryptedToken
      },
      networkErrorCode: 'KSEF_AUTH_TOKEN_NETWORK_ERROR',
      networkErrorSummary: 'KSeF auth token request failed before receiving a response',
      networkErrorDetails: 'Check network connectivity and whether the KSeF environment is reachable.',
      httpErrorCode: 'KSEF_AUTH_TOKEN_HTTP_ERROR',
      httpErrorSummary: 'KSeF auth token request was rejected',
      httpErrorFallbackDetails: 'Verify the KSeF API token, NIP, and selected environment.',
      invalidJsonCode: 'KSEF_AUTH_TOKEN_INVALID_JSON',
      invalidJsonSummary: 'KSeF auth token response was not valid JSON'
    }) as KsefAuthTokenResponse;

    const referenceNumber = extractString(authTokenData, 'referenceNumber', 'auth token response');
    const authTokenObj = isRecord(authTokenData) ? authTokenData.authenticationToken : undefined;
    const authenticationToken = extractString(authTokenObj, 'token', 'auth token response authenticationToken');

    // Step 4: Poll until auth is ready
    await pollAuthStatus(fetchImplementation, environment, referenceNumber, authenticationToken);

    // Step 5: Redeem tokens
    const redeemUrl = buildUrl(environment, AUTH_REDEEM_PATH);
    const redeemData = await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl: redeemUrl,
      method: 'POST',
      headers: { Authorization: `Bearer ${authenticationToken}` },
      networkErrorCode: 'KSEF_AUTH_REDEEM_NETWORK_ERROR',
      networkErrorSummary: 'KSeF auth redeem request failed before receiving a response',
      networkErrorDetails: 'Check network connectivity.',
      httpErrorCode: 'KSEF_AUTH_REDEEM_HTTP_ERROR',
      httpErrorSummary: 'KSeF auth redeem request was rejected',
      httpErrorFallbackDetails: 'The authentication token may have expired. Retry the full auth flow.',
      invalidJsonCode: 'KSEF_AUTH_REDEEM_INVALID_JSON',
      invalidJsonSummary: 'KSeF auth redeem response was not valid JSON'
    }) as KsefAuthRedeemResponse;

    if (!isRecord(redeemData) || !isRecord(redeemData.accessToken) || !isRecord(redeemData.refreshToken)) {
      throw new KsefClientError({
        code: 'KSEF_AUTH_REDEEM_INVALID_RESPONSE',
        environment,
        endpointUrl: redeemUrl,
        message: buildErrorMessage({
          summary: 'KSeF auth redeem response is missing accessToken or refreshToken',
          environment,
          endpointUrl: redeemUrl
        })
      });
    }

    const accessToken = extractString(redeemData.accessToken, 'token', 'auth redeem accessToken');
    const refreshToken = extractString(redeemData.refreshToken, 'token', 'auth redeem refreshToken');
    const refreshTokenValidUntil = extractString(redeemData.refreshToken, 'validUntil', 'auth redeem refreshToken');

    return { accessToken, refreshToken, refreshTokenValidUntil };
  },

  /**
   * Refresh auth session using a stored refresh token.
   * Returns a new accessToken.
   */
  async refreshAuthSession(refreshToken: string): Promise<string> {
    const refreshUrl = buildUrl(environment, AUTH_REFRESH_PATH);

    const data = await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl: refreshUrl,
      method: 'POST',
      headers: { Authorization: `Bearer ${refreshToken}` },
      networkErrorCode: 'KSEF_AUTH_REFRESH_NETWORK_ERROR',
      networkErrorSummary: 'KSeF auth refresh request failed before receiving a response',
      networkErrorDetails: 'Check network connectivity.',
      httpErrorCode: 'KSEF_AUTH_REFRESH_HTTP_ERROR',
      httpErrorSummary: 'KSeF auth refresh request was rejected',
      httpErrorFallbackDetails: 'The refresh token may have expired. Re-authenticate with the full auth flow.',
      invalidJsonCode: 'KSEF_AUTH_REFRESH_INVALID_JSON',
      invalidJsonSummary: 'KSeF auth refresh response was not valid JSON'
    }) as KsefAuthRefreshResponse;

    if (!isRecord(data) || !isRecord(data.accessToken)) {
      throw new KsefClientError({
        code: 'KSEF_AUTH_REFRESH_INVALID_RESPONSE',
        environment,
        endpointUrl: refreshUrl,
        message: buildErrorMessage({
          summary: 'KSeF auth refresh response is missing accessToken',
          environment,
          endpointUrl: refreshUrl
        })
      });
    }

    return extractString(data.accessToken, 'token', 'auth refresh accessToken');
  },
});
