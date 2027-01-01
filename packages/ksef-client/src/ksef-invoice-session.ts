import type {
  KsefInvoiceStatusResult,
  KsefOpenSessionResponse,
  KsefSendInvoiceResponse,
  KsefSubmitResult
} from '@ksiegowy/types';
import crypto from 'node:crypto';

import { encryptAesKey, encryptInvoiceXml, generateAesSessionKey } from './auth.js';
import type { KsefPublicKeys } from './ksef-public-keys.js';
import { buildErrorMessage, buildUrl, extractString, isRecord, performJsonRequest, type KsefConnection } from './ksef-request.js';
import type { KsefClient } from './types.js';
import { KsefClientError } from './types.js';

const SESSIONS_ONLINE_PATH = '/sessions/online';
const SESSIONS_PATH = '/sessions'; // Used for status queries after session close

// FA(3) form code values for the session open request
const FA3_FORM_CODE = {
  systemCode: 'FA (3)',
  schemaVersion: '1-0E',
  value: 'FA'
};

/**
 * KSeF invoice processing codes that mean the invoice was rejected for good. 400 is kept from the legacy behaviour.
 * 405 (session error), 500 (unknown error) and 550 (cancelled by the system, "try again") are deliberately absent:
 * the specification describes them as recoverable or unknown, so they must not block resubmission.
 */
export const invoiceRejectionStatusCodes: ReadonlySet<number> = new Set([400, 410, 415, 430, 435, 440, 450]);

export const createKsefInvoiceSession = (
  { environment, fetchImplementation }: KsefConnection,
  getPublicKeys: () => Promise<KsefPublicKeys>
): Pick<KsefClient, 'submitInvoice' | 'pollInvoiceStatus'> => ({
  /**
   * Submits an invoice through a KSeF online session:
   * openSession → encrypt XML → sendInvoice → closeSession
   *
   * Returns sessionRef and invoiceRef for later status polling.
   */
  async submitInvoice(input: { accessToken: string; xml: string }): Promise<KsefSubmitResult> {
    const publicKeys = await getPublicKeys();

    // Generate AES key for this session
    const { key: aesKey, iv } = generateAesSessionKey();
    const encryptedSymmetricKey = encryptAesKey(aesKey, publicKeys.symmetricKeyEncCert);
    const initializationVector = iv.toString('base64');

    // Open session
    const openSessionUrl = buildUrl(environment, SESSIONS_ONLINE_PATH);
    const openSessionData = await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl: openSessionUrl,
      method: 'POST',
      headers: { Authorization: `Bearer ${input.accessToken}` },
      body: {
        formCode: FA3_FORM_CODE,
        encryption: { encryptedSymmetricKey, initializationVector }
      },
      networkErrorCode: 'KSEF_OPEN_SESSION_NETWORK_ERROR',
      networkErrorSummary: 'KSeF open session request failed before receiving a response',
      networkErrorDetails: 'Check network connectivity and whether the KSeF environment is reachable.',
      httpErrorCode: 'KSEF_OPEN_SESSION_HTTP_ERROR',
      httpErrorSummary: 'KSeF open session request was rejected',
      httpErrorFallbackDetails: 'Verify the access token and selected environment.',
      invalidJsonCode: 'KSEF_OPEN_SESSION_INVALID_JSON',
      invalidJsonSummary: 'KSeF open session response was not valid JSON'
    }) as KsefOpenSessionResponse;

    const sessionRef = extractString(openSessionData, 'referenceNumber', 'open session response');

    // Encrypt invoice XML
    const xmlBuffer = Buffer.from(input.xml, 'utf8');
    const encryptedBytes = encryptInvoiceXml(input.xml, aesKey, iv);

    const invoiceHash = crypto.createHash('sha256').update(xmlBuffer).digest('base64');
    const encryptedInvoiceHash = crypto.createHash('sha256').update(encryptedBytes).digest('base64');

    // Send invoice
    const sendInvoiceUrl = buildUrl(
      environment,
      `${SESSIONS_ONLINE_PATH}/${encodeURIComponent(sessionRef)}/invoices`
    );

    const sendData = await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl: sendInvoiceUrl,
      method: 'POST',
      headers: { Authorization: `Bearer ${input.accessToken}` },
      body: {
        invoiceHash,
        invoiceSize: xmlBuffer.byteLength,
        encryptedInvoiceHash,
        encryptedInvoiceSize: encryptedBytes.byteLength,
        encryptedInvoiceContent: encryptedBytes.toString('base64')
      },
      networkErrorCode: 'KSEF_SEND_INVOICE_NETWORK_ERROR',
      networkErrorSummary: 'KSeF send invoice request failed before receiving a response',
      networkErrorDetails: 'Check network connectivity, TLS trust, and whether the KSeF environment is reachable.',
      httpErrorCode: 'KSEF_SEND_INVOICE_HTTP_ERROR',
      httpErrorSummary: 'KSeF send invoice request was rejected',
      httpErrorFallbackDetails: 'Verify the access token, session reference, and invoice XML validity.',
      invalidJsonCode: 'KSEF_SEND_INVOICE_INVALID_JSON',
      invalidJsonSummary: 'KSeF send invoice response was not valid JSON'
    }) as KsefSendInvoiceResponse;

    const invoiceRef = extractString(sendData, 'referenceNumber', 'send invoice response');

    // Close session — this triggers KSeF's async invoice processing.
    // Status must be polled AFTER close via GET /sessions/{ref}/invoices/{ref},
    // NOT via the /sessions/online/ path (which is only valid while open).
    const closeSessionUrl = buildUrl(
      environment,
      `${SESSIONS_ONLINE_PATH}/${encodeURIComponent(sessionRef)}/close`
    );

    await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl: closeSessionUrl,
      method: 'POST',
      headers: { Authorization: `Bearer ${input.accessToken}` },
      networkErrorCode: 'KSEF_CLOSE_SESSION_NETWORK_ERROR',
      networkErrorSummary: 'KSeF close session request failed before receiving a response',
      networkErrorDetails: 'Check network connectivity.',
      httpErrorCode: 'KSEF_CLOSE_SESSION_HTTP_ERROR',
      httpErrorSummary: 'KSeF close session request was rejected',
      httpErrorFallbackDetails: 'The session may have already been closed.',
      invalidJsonCode: 'KSEF_CLOSE_SESSION_INVALID_JSON',
      invalidJsonSummary: 'KSeF close session response was not valid JSON'
    }).catch(() => {
      // Close failure is non-fatal; invoice was already submitted
    });

    // Poll for acceptance using the post-close endpoint GET /sessions/{ref}/invoices/{ref}.
    // KSeF processes invoices asynchronously after session close, typically within seconds.
    const SUBMIT_POLL_ATTEMPTS = 5;
    const SUBMIT_POLL_DELAY_MS = 3000;
    let ksefReferenceNumber: string | undefined;
    const pollUrl = buildUrl(
      environment,
      `${SESSIONS_PATH}/${encodeURIComponent(sessionRef)}/invoices/${encodeURIComponent(invoiceRef)}`
    );

    for (let attempt = 0; attempt < SUBMIT_POLL_ATTEMPTS; attempt++) {
      await new Promise<void>((resolve) => setTimeout(resolve, SUBMIT_POLL_DELAY_MS));

      const statusData = await performJsonRequest({
        fetchImplementation,
        environment,
        endpointUrl: pollUrl,
        method: 'GET',
        headers: { Authorization: `Bearer ${input.accessToken}` },
        networkErrorCode: 'KSEF_POLL_NETWORK_ERROR',
        networkErrorSummary: 'KSeF invoice status poll failed before receiving a response',
        networkErrorDetails: 'Check network connectivity.',
        httpErrorCode: 'KSEF_POLL_HTTP_ERROR',
        httpErrorSummary: 'KSeF invoice status poll was rejected',
        httpErrorFallbackDetails: 'Verify the session reference and invoice reference.',
        invalidJsonCode: 'KSEF_POLL_INVALID_JSON',
        invalidJsonSummary: 'KSeF invoice status poll response was not valid JSON'
      }).catch(() => null);

      if (!isRecord(statusData) || !isRecord(statusData.status)) continue;

      const statusCode = typeof statusData.status.code === 'number' ? statusData.status.code : 0;

      // KSeF API v2 returns the number as "ksefNumber" on the /sessions/ endpoint
      const ksefNum = (statusData.ksefNumber ?? statusData.ksefReferenceNumber) as string | undefined;
      if (statusCode === 200 && typeof ksefNum === 'string' && ksefNum.length > 0) {
        ksefReferenceNumber = ksefNum;
        break;
      }

      if (invoiceRejectionStatusCodes.has(statusCode)) break;
    }

    return { sessionRef, invoiceRef, ...(ksefReferenceNumber !== undefined ? { ksefReferenceNumber } : {}) };
  },

  /**
   * Polls the status of a submitted invoice.
   * Status codes: 100 = processing, 200 = accepted, codes in invoiceRejectionStatusCodes = rejected
   */
  async pollInvoiceStatus(input: {
    accessToken: string;
    sessionRef: string;
    invoiceRef: string;
  }): Promise<KsefInvoiceStatusResult> {
    // Use /sessions/ (not /sessions/online/) — this endpoint works after session close.
    const endpointUrl = buildUrl(
      environment,
      `${SESSIONS_PATH}/${encodeURIComponent(input.sessionRef)}/invoices/${encodeURIComponent(input.invoiceRef)}`
    );

    const data = await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl,
      method: 'GET',
      headers: { Authorization: `Bearer ${input.accessToken}` },
      networkErrorCode: 'KSEF_POLL_NETWORK_ERROR',
      networkErrorSummary: 'KSeF invoice status poll failed before receiving a response',
      networkErrorDetails: 'Check network connectivity and whether the KSeF environment is reachable.',
      httpErrorCode: 'KSEF_POLL_HTTP_ERROR',
      httpErrorSummary: 'KSeF invoice status poll was rejected',
      httpErrorFallbackDetails: 'Verify the access token, session reference, and invoice reference.',
      invalidJsonCode: 'KSEF_POLL_INVALID_JSON',
      invalidJsonSummary: 'KSeF invoice status poll response was not valid JSON'
    });

    if (!isRecord(data) || !isRecord(data.status)) {
      throw new KsefClientError({
        code: 'KSEF_POLL_INVALID_RESPONSE',
        environment,
        endpointUrl,
        message: buildErrorMessage({
          summary: 'KSeF invoice status response is missing status field',
          environment,
          endpointUrl
        })
      });
    }

    const statusCode = typeof data.status.code === 'number' ? data.status.code : 0;

    const base: KsefInvoiceStatusResult = {
      sessionRef: input.sessionRef,
      invoiceRef: input.invoiceRef,
      statusCode,
      environment
    };

    // KSeF API v2 returns the number as "ksefNumber" on the /sessions/ endpoint.
    // Fall back to "ksefReferenceNumber" in case of API version differences.
    const ksefNum = (data.ksefNumber ?? data.ksefReferenceNumber) as string | undefined;
    if (typeof ksefNum === 'string' && ksefNum.length > 0) {
      return { ...base, ksefReferenceNumber: ksefNum };
    }

    return base;
  },
});
