import type {
  KsefIncomingInvoiceHeader,
  KsefInvoiceQueryResult,
  KsefQueryIncomingInvoicesInput
} from '@ksiegowy/types';

import { buildErrorMessage, buildUrl, getResponseText, isRecord, performJsonRequest, type KsefConnection } from './ksef-request.js';
import type { KsefClient } from './types.js';
import { KsefClientError } from './types.js';

const QUERY_INVOICE_METADATA_PATH = '/invoices/query/metadata';
const INVOICES_KSEF_PATH = '/invoices/ksef';

export const createKsefIncomingInvoices = (
  { environment, fetchImplementation }: KsefConnection
): Pick<KsefClient, 'queryIncomingInvoices' | 'fetchInvoiceXml'> => ({
  /**
   * Queries KSeF for incoming invoices where the authenticated company is the buyer (subject2).
   * Uses POST /query/invoice/sync with pagination support.
   */
  async queryIncomingInvoices(input: KsefQueryIncomingInvoicesInput): Promise<KsefInvoiceQueryResult> {
    const pageOffset = input.pageOffset ?? 0;
    const pageSize = input.pageSize ?? 100;
    const endpointUrl = `${buildUrl(environment, QUERY_INVOICE_METADATA_PATH)}?pageOffset=${pageOffset}&pageSize=${pageSize}`;

    const data = await performJsonRequest({
      fetchImplementation,
      environment,
      endpointUrl,
      method: 'POST',
      headers: { Authorization: `Bearer ${input.accessToken}` },
      body: {
        subjectType: 'Subject2',
        dateRange: {
          dateType: 'Issue',
          from: `${input.dateFrom}T00:00:00.000+00:00`,
          to: `${input.dateTo}T23:59:59.999+00:00`
        }
      },
      networkErrorCode: 'KSEF_QUERY_INCOMING_NETWORK_ERROR',
      networkErrorSummary: 'KSeF incoming invoice query failed before receiving a response',
      networkErrorDetails: 'Check network connectivity and whether the KSeF environment is reachable.',
      httpErrorCode: 'KSEF_QUERY_INCOMING_HTTP_ERROR',
      httpErrorSummary: 'KSeF incoming invoice query was rejected',
      httpErrorFallbackDetails: 'Verify the access token and date range.',
      invalidJsonCode: 'KSEF_QUERY_INCOMING_INVALID_JSON',
      invalidJsonSummary: 'KSeF incoming invoice query response was not valid JSON'
    });

    // v2 returns { invoices: [...], hasMore: bool } — invoices array may be named differently
    const invoiceArray = Array.isArray(data) ? data
      : isRecord(data) && Array.isArray(data.invoices) ? data.invoices
      : isRecord(data) && Array.isArray(data.invoiceHeaderList) ? data.invoiceHeaderList
      : null;

    if (!isRecord(data) || invoiceArray === null) {
      throw new KsefClientError({
        code: 'KSEF_QUERY_INCOMING_INVALID_RESPONSE',
        environment,
        endpointUrl,
        message: buildErrorMessage({
          summary: 'KSeF incoming invoice query response is missing invoices array',
          environment,
          endpointUrl,
          details: `received keys: ${isRecord(data) ? Object.keys(data).join(', ') : typeof data}`
        })
      });
    }

    const hasMore = isRecord(data) && data.hasMore === true;
    return {
      pageOffset,
      pageSize,
      numberOfElements: invoiceArray.length,
      hasMore,
      invoiceHeaderList: invoiceArray as KsefIncomingInvoiceHeader[]
    };
  },

  /**
   * Fetches the raw FA(3) XML of a specific invoice by its KSeF reference number.
   * Uses GET /invoices/{ksefReferenceNumber}.
   */
  async fetchInvoiceXml(input: { accessToken: string; ksefReferenceNumber: string }): Promise<string> {
    const endpointUrl = buildUrl(
      environment,
      `${INVOICES_KSEF_PATH}/${encodeURIComponent(input.ksefReferenceNumber)}`
    );

    let response: Response;

    try {
      response = await fetchImplementation(endpointUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          'Accept': 'application/xml',
          'X-KSeF-APIVersion': '2.0'
        }
      });
    } catch (error) {
      throw new KsefClientError({
        code: 'KSEF_FETCH_XML_NETWORK_ERROR',
        cause: error,
        environment,
        endpointUrl,
        message: buildErrorMessage({
          summary: 'KSeF invoice XML fetch failed before receiving a response',
          environment,
          endpointUrl,
          details: 'Check network connectivity and whether the KSeF environment is reachable.'
        })
      });
    }

    if (!response.ok) {
      const responseText = await getResponseText(response);
      throw new KsefClientError({
        code: 'KSEF_FETCH_XML_HTTP_ERROR',
        environment,
        endpointUrl,
        statusCode: response.status,
        details: responseText,
        message: buildErrorMessage({
          summary: 'KSeF invoice XML fetch was rejected',
          environment,
          endpointUrl,
          statusCode: response.status,
          details: responseText || 'Verify the KSeF reference number and access token.'
        })
      });
    }

    return response.text();
  }
});
