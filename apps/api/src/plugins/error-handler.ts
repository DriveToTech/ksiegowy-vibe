import fastifyPlugin from 'fastify-plugin';
import { KsefClientError } from '@ksiegowy/ksef-client';
import { STATUS_CODES } from 'node:http';
import type { FastifyError, FastifyInstance } from 'fastify';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { RegistryLimitError } from '../services/company-registry.service.js';
import { IssuedInvoiceXmlUnavailableError } from '../services/invoice-ksef-submission.service.js';
import { KsefManualReconciliationRequiredError, KsefSubmissionConflictError } from '../services/ksef.service.js';
import { StoredFileIntegrityError } from '../services/storage/local-fs.js';

/**
 * Global error contract: `{ statusCode, error, message, code? }`.
 * Only typed errors may expose their message; anything unknown becomes a generic 500.
 */
export const errorHandlerPlugin = fastifyPlugin(async (fastify: FastifyInstance) => {
  fastify.setErrorHandler((error: FastifyError, request, reply) => {
    const send = (statusCode: number, message: string, code?: string) =>
      reply.code(statusCode).send({ statusCode, error: STATUS_CODES[statusCode] ?? 'Error', message, ...(code ? { code } : {}) });

    if (error instanceof InvoiceDomainError) {
      if (error.statusCode >= 500) request.log.error({ err: error }, 'Invoice domain error');
      return send(error.statusCode, error.message, error.code);
    }
    if (error instanceof KsefSubmissionConflictError || error instanceof KsefManualReconciliationRequiredError) {
      return send(409, error.message, error.name === 'KsefSubmissionConflictError' ? 'KSEF_SUBMISSION_CONFLICT' : 'KSEF_MANUAL_RECONCILIATION_REQUIRED');
    }
    if (error instanceof IssuedInvoiceXmlUnavailableError) {
      return send(409, error.message, 'ISSUED_INVOICE_XML_UNAVAILABLE');
    }
    if (error instanceof StoredFileIntegrityError) {
      request.log.error({ err: error }, 'Stored file integrity check failed');
      return send(500, error.message, 'STORED_FILE_INTEGRITY');
    }
    if (error instanceof RegistryLimitError) {
      return reply.header('Retry-After', String(error.retryAfterSeconds)).code(429).send({
        statusCode: 429,
        error: STATUS_CODES[429],
        message: error.code,
        code: error.code,
      });
    }
    if (error instanceof KsefClientError) {
      // details, endpointUrl and cause stay in the log only.
      request.log.error({ err: error }, 'KSeF request failed');
      return send(error.statusCode === undefined ? 504 : 502, error.message, 'KSEF_REQUEST_FAILED');
    }

    // Fastify validation, FST_ERR_*, 413/429 and 4xx httpErrors keep their own shape. A 5xx passes through only when
    // a route authored it on purpose: httpErrors (marked by `expose`) or an error with an explicit UPPER_SNAKE `code`.
    const { statusCode, expose, code } = error as { statusCode?: unknown; expose?: unknown; code?: unknown };
    const isRouteAuthored = typeof expose === 'boolean' || (typeof code === 'string' && /^[A-Z][A-Z0-9_]+$/.test(code));
    if (typeof statusCode === 'number' && statusCode >= 400 && (statusCode < 500 || isRouteAuthored)) {
      return send(statusCode, error.message, typeof code === 'string' ? code : undefined);
    }

    request.log.error({ err: error }, 'Unhandled request error');
    return send(500, 'Internal server error');
  });
});
