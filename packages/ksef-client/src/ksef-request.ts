import type { KsefEnvironment } from '@ksiegowy/types';

import { KsefClientError } from './types.js';

export const KSEF_BASE_URLS: Record<KsefEnvironment, string> = {
  test: 'https://api-test.ksef.mf.gov.pl/api/v2',
  production: 'https://api.ksef.mf.gov.pl/api/v2'
};

/** What every KSeF operation needs from the client that owns it. */
export interface KsefConnection {
  readonly environment: KsefEnvironment;
  readonly fetchImplementation: typeof fetch;
}

export const buildUrl = (environment: KsefEnvironment, path: string): string =>
  `${KSEF_BASE_URLS[environment]}${path}`;

export const buildErrorMessage = (input: {
  readonly summary: string;
  readonly environment: KsefEnvironment;
  readonly endpointUrl?: string;
  readonly statusCode?: number;
  readonly details?: string;
}): string => {
  const parts = [input.summary, `environment=${input.environment}`];
  if (input.endpointUrl !== undefined) parts.push(`endpoint=${input.endpointUrl}`);
  if (input.statusCode !== undefined) parts.push(`status=${input.statusCode}`);
  if (input.details !== undefined && input.details.length > 0) parts.push(`details=${input.details}`);
  return parts.join('; ');
};

export const getResponseText = async (response: Response): Promise<string> => {
  try {
    return await response.text();
  } catch {
    return '';
  }
};

export const performJsonRequest = async (input: {
  readonly fetchImplementation: typeof fetch;
  readonly environment: KsefEnvironment;
  readonly endpointUrl: string;
  readonly method: 'GET' | 'POST' | 'DELETE';
  readonly headers?: Record<string, string>;
  readonly body?: unknown;
  readonly networkErrorCode: string;
  readonly networkErrorSummary: string;
  readonly networkErrorDetails: string;
  readonly httpErrorCode: string;
  readonly httpErrorSummary: string;
  readonly httpErrorFallbackDetails: string;
  readonly invalidJsonCode: string;
  readonly invalidJsonSummary: string;
}): Promise<unknown> => {
  let response: Response;

  try {
    const requestInit: RequestInit = {
      method: input.method,
      headers: {
        'Content-Type': 'application/json',
        'X-KSeF-APIVersion': '2.0',
        ...input.headers
      }
    };

    if (input.body !== undefined) {
      requestInit.body = JSON.stringify(input.body);
    }

    response = await input.fetchImplementation(input.endpointUrl, requestInit);
  } catch (error) {
    throw new KsefClientError({
      code: input.networkErrorCode,
      cause: error,
      environment: input.environment,
      endpointUrl: input.endpointUrl,
      message: buildErrorMessage({
        summary: input.networkErrorSummary,
        environment: input.environment,
        endpointUrl: input.endpointUrl,
        details: input.networkErrorDetails
      })
    });
  }

  if (!response.ok) {
    const responseText = await getResponseText(response);
    throw new KsefClientError({
      code: input.httpErrorCode,
      environment: input.environment,
      endpointUrl: input.endpointUrl,
      statusCode: response.status,
      details: responseText,
      message: buildErrorMessage({
        summary: input.httpErrorSummary,
        environment: input.environment,
        endpointUrl: input.endpointUrl,
        statusCode: response.status,
        details: responseText || input.httpErrorFallbackDetails
      })
    });
  }

  // 204 No Content — return undefined
  if (response.status === 204) return undefined;

  try {
    return (await response.json()) as unknown;
  } catch (error) {
    throw new KsefClientError({
      code: input.invalidJsonCode,
      cause: error,
      environment: input.environment,
      endpointUrl: input.endpointUrl,
      message: buildErrorMessage({
        summary: input.invalidJsonSummary,
        environment: input.environment,
        endpointUrl: input.endpointUrl
      })
    });
  }
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export const extractString = (obj: unknown, field: string, context: string): string => {
  if (!isRecord(obj) || typeof obj[field] !== 'string' || (obj[field] as string).length === 0) {
    throw new Error(`${context}: missing or empty field '${field}'`);
  }
  return obj[field] as string;
};

export const extractNumber = (obj: unknown, field: string, context: string): number => {
  if (!isRecord(obj) || typeof obj[field] !== 'number') {
    throw new Error(`${context}: missing or non-numeric field '${field}'`);
  }
  return obj[field] as number;
};
