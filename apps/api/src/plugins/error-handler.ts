import fastifyPlugin from 'fastify-plugin';
import { KsefClientError } from '@ksiegowy/ksef-client';
import { STATUS_CODES } from 'node:http';
import type { FastifyError, FastifyInstance } from 'fastify';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';
import { summarizeKsefClientError } from '../lib/ksef-client-error-summary.js';
import { RegistryLimitError } from '../services/company-registry.service.js';
import { IssuedInvoiceXmlUnavailableError, KsefSubmissionConflictError } from '../services/invoice-ksef-submission.service.js';
import { KsefManualReconciliationRequiredError } from '../services/ksef-submission-status.service.js';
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
      if (error.statusCode >= 500 && !error.isCodeHidden) request.log.error({ err: error }, 'Invoice domain error');
      return send(error.statusCode, error.message, error.isCodeHidden ? undefined : error.code);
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
      return send(error.statusCode === undefined ? 504 : 502, summarizeKsefClientError(error), 'KSEF_REQUEST_FAILED');
    }

    // Fastify validation, FST_ERR_*, 413/429 and 4xx errors keep their own shape. A 5xx passes through only when
    // it is a real http-errors instance (route-authored); a foreign error that merely carries a status cannot spoof it.
    const { statusCode, code } = error as { statusCode?: unknown; code?: unknown };
    if (typeof statusCode === 'number' && statusCode >= 400 && (statusCode < 500 || (fastify.hasDecorator('httpErrors') && error instanceof fastify.httpErrors.HttpError))) {
      return send(statusCode, error.message, typeof code === 'string' ? code : undefined);
    }

    request.log.error({ err: error }, 'Unhandled request error');
    return send(500, 'Internal server error');
  });
});
