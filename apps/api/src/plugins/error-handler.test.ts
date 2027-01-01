import Fastify from 'fastify';
import sensible from '@fastify/sensible';
import { KsefClientError } from '@ksiegowy/ksef-client';
import { describe, expect, it } from 'vitest';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { RegistryLimitError } from '../services/company-registry.service.js';
import { KsefSubmissionConflictError } from '../services/invoice-ksef-submission.service.js';
import { errorHandlerPlugin } from './error-handler.js';

const buildApplication = async (failure?: () => never) => {
  const application = Fastify({ logger: false });
  await application.register(sensible);
  await application.register(errorHandlerPlugin);
  application.get('/fail', async () => failure?.());
  application.post('/validated', { schema: { body: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } } }, async () => ({ ok: true }));
  return application;
};

describe('errorHandlerPlugin()', () => {
  it('passes Fastify validation errors through as 400 with the standard shape', async () => {
    const application = await buildApplication();

    const response = await application.inject({ method: 'POST', url: '/validated', payload: {} });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: "body must have required property 'name'",
      code: 'FST_ERR_VALIDATION',
    });
  });

  it('passes httpErrors and unknown routes through unchanged', async () => {
    const application = await buildApplication(() => { throw application.httpErrors.notFound('Invoice not found'); });

    const httpError = await application.inject({ method: 'GET', url: '/fail' });
    const unknownRoute = await application.inject({ method: 'GET', url: '/missing' });

    expect(httpError.statusCode).toBe(404);
    expect(httpError.json()).toEqual({ statusCode: 404, error: 'Not Found', message: 'Invoice not found' });
    expect(unknownRoute.statusCode).toBe(404);
  });

  it('keeps route-authored 5xx httpErrors', async () => {
    const application = await buildApplication(() => { throw application.httpErrors.badGateway('Company registry unavailable'); });

    const response = await application.inject({ method: 'GET', url: '/fail' });

    expect(response.json()).toEqual({ statusCode: 502, error: 'Bad Gateway', message: 'Company registry unavailable' });
  });

  it.each([
    ['a foreign 5xx with expose false', { statusCode: 500, expose: false }],
    ['a foreign 5xx claiming expose true', { statusCode: 503, expose: true }],
    ['a foreign 5xx with an UPPER_SNAKE code', { statusCode: 503, code: 'ECONNREFUSED' }],
  ])('turns %s into a generic 500 without its message', async (_label, properties) => {
    const application = await buildApplication(() => { throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), properties); });

    const response = await application.inject({ method: 'GET', url: '/fail' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ statusCode: 500, error: 'Internal Server Error', message: 'Internal server error' });
  });

  it('maps InvoiceDomainError to its status with a stable code', async () => {
    const application = await buildApplication(() => { throw new InvoiceDomainError('INVOICE_NOT_DRAFT', 'Invoice 1 is not in DRAFT status (current: ISSUED)'); });

    const response = await application.inject({ method: 'GET', url: '/fail' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Invoice 1 is not in DRAFT status (current: ISSUED)',
      code: 'INVOICE_NOT_DRAFT',
    });
  });

  it.each([
    ['CONTRACTOR_EMAIL_MISSING', 409, 'Conflict'],
    ['EMAIL_DELIVERY_FAILED', 502, 'Bad Gateway'],
  ] as const)('omits the hidden code of %s from the body', async (code, statusCode, error) => {
    const application = await buildApplication(() => { throw new InvoiceDomainError(code, 'message', { isCodeHidden: true }); });

    const response = await application.inject({ method: 'GET', url: '/fail' });

    expect(response.statusCode).toBe(statusCode);
    expect(response.json()).toEqual({ statusCode, error, message: 'message' });
  });

  it('maps KsefSubmissionConflictError to 409', async () => {
    const application = await buildApplication(() => { throw new KsefSubmissionConflictError('already submitted'); });

    const response = await application.inject({ method: 'GET', url: '/fail' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ statusCode: 409, error: 'Conflict', message: 'already submitted', code: 'KSEF_SUBMISSION_CONFLICT' });
  });

  it('maps RegistryLimitError to 429 with Retry-After', async () => {
    const application = await buildApplication(() => { throw new RegistryLimitError('RATE_LIMITED', 7); });

    const response = await application.inject({ method: 'GET', url: '/fail' });

    expect(response.statusCode).toBe(429);
    expect(response.headers['retry-after']).toBe('7');
    expect(response.json()).toEqual({ statusCode: 429, error: 'Too Many Requests', message: 'RATE_LIMITED', code: 'RATE_LIMITED' });
  });

  it.each([
    ['an HTTP failure', 401, 502, 'Bad Gateway', 'KSeF send invoice request rejected'],
    ['a network failure without status code', undefined, 504, 'Gateway Timeout', 'KSeF send invoice request failed before receiving a response'],
  ])('maps KsefClientError for %s to a sanitized summary', async (_label, upstreamStatus, expectedStatus, expectedError, summary) => {
    const application = await buildApplication(() => {
      // Same layout as buildErrorMessage in packages/ksef-client: summary; environment=; endpoint=; status=; details=
      throw new KsefClientError({
        message: `${summary}; environment=TEST; endpoint=https://secret.internal/api; details=token=abc123 raw KSeF body`,
        code: 'HTTP_ERROR',
        environment: 'TEST',
        endpointUrl: 'https://secret.internal/api',
        details: 'token=abc123 raw KSeF body',
        cause: new Error('socket hang up'),
        ...(upstreamStatus === undefined ? {} : { statusCode: upstreamStatus }),
      });
    });

    const response = await application.inject({ method: 'GET', url: '/fail' });

    expect(response.statusCode).toBe(expectedStatus);
    expect(response.json()).toEqual({ statusCode: expectedStatus, error: expectedError, message: summary, code: 'KSEF_REQUEST_FAILED' });
    expect(response.body).not.toContain('secret.internal');
    expect(response.body).not.toContain('abc123');
    expect(response.body).not.toContain('environment=');
  });

  it('hides the message of unknown errors behind a generic 500', async () => {
    const application = await buildApplication(() => { throw new Error('password authentication failed for user "postgres"'); });

    const response = await application.inject({ method: 'GET', url: '/fail' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ statusCode: 500, error: 'Internal Server Error', message: 'Internal server error' });
    expect(response.body).not.toContain('postgres');
  });
});
