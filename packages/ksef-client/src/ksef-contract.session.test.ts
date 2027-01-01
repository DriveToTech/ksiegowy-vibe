import assert from 'node:assert/strict';
import { describe, it } from 'vitest';

import { createKsefClient } from './client.js';
import {
  fixtureCloseSessionResponse,
  fixtureInvoiceReferenceNumber,
  fixtureInvoiceStatus,
  fixtureJson,
  fixtureKsefNumber,
  fixtureOpenSessionResponse,
  fixtureProblem,
  fixtureReferenceNumber,
  fixtureSendInvoiceResponse,
  fixtureTooManyRequests,
  fixturePublicKeyCertificates,
  settleWithSimulatedWaiting
} from './ksef-openapi-contract-fixtures.js';
import type { ContractResponse } from './ksef-openapi-contract-server.js';
import { KsefOpenApiContractServer } from './ksef-openapi-contract-server.js';
import { KsefClientError } from './types.js';

const invoiceStatusOperation = 'GET /sessions/{referenceNumber}/invoices/{invoiceReferenceNumber}';
const submissionInput = { accessToken: 'contract-fixture-access-token', xml: '<Faktura><P_1>2025-06-25</P_1></Faktura>' };

const createSubmissionServer = (invoiceStatus: ContractResponse, openSession: ContractResponse = fixtureOpenSessionResponse): KsefOpenApiContractServer =>
  new KsefOpenApiContractServer((operation) => {
    if (operation === 'GET /security/public-key-certificates') return fixturePublicKeyCertificates;
    if (operation === 'POST /sessions/online') return openSession;
    if (operation === 'POST /sessions/online/{referenceNumber}/invoices') return fixtureSendInvoiceResponse;
    if (operation === 'POST /sessions/online/{referenceNumber}/close') return fixtureCloseSessionResponse;
    if (operation === invoiceStatusOperation) return invoiceStatus;
    throw new Error(`Unexpected operation ${operation}`);
  });

describe('submitInvoice()', () => {
  it('opens a session, sends the encrypted invoice, closes it and returns the accepted KSeF number', async () => {
    const server = createSubmissionServer(fixtureInvoiceStatus(200, 'Success', fixtureKsefNumber));
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const outcome = await settleWithSimulatedWaiting(client.submitInvoice(submissionInput));

    assert.deepEqual(outcome.value, {
      sessionRef: fixtureReferenceNumber,
      invoiceRef: fixtureInvoiceReferenceNumber,
      ksefReferenceNumber: fixtureKsefNumber
    });
    assert.deepEqual(server.exchanges.map((exchange) => exchange.operation), [
      'GET /security/public-key-certificates',
      'POST /sessions/online',
      'POST /sessions/online/{referenceNumber}/invoices',
      'POST /sessions/online/{referenceNumber}/close',
      invoiceStatusOperation
    ]);
    assert.deepEqual(server.exchanges.flatMap((exchange) => exchange.requestViolations), []);
    assert.deepEqual(server.responseViolations, []);
  });

  it('returns without a KSeF number while the invoice is still processing (nullable ksefNumber)', async () => {
    const server = createSubmissionServer(fixtureInvoiceStatus(150, 'Processing', null));
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const outcome = await settleWithSimulatedWaiting(client.submitInvoice(submissionInput));

    assert.deepEqual(outcome.value, { sessionRef: fixtureReferenceNumber, invoiceRef: fixtureInvoiceReferenceNumber });
    assert.deepEqual(server.exchanges.flatMap((exchange) => exchange.requestViolations), []);
    assert.deepEqual(server.responseViolations, []);
  });

  it.each([400, 410, 415, 430, 435, 440, 450])('stops polling once KSeF reports rejection code %i', async (rejectionCode) => {
    const server = createSubmissionServer(fixtureInvoiceStatus(rejectionCode, 'Invoice rejected', null));
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await settleWithSimulatedWaiting(client.submitInvoice(submissionInput));

    assert.equal(server.exchanges.filter((exchange) => exchange.operation === invoiceStatusOperation).length, 1);
  });

  it.each([405, 500, 550])('does not treat recoverable code %i as a rejection and keeps polling', async (recoverableCode) => {
    const server = createSubmissionServer(fixtureInvoiceStatus(recoverableCode, 'Recoverable', null));
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await settleWithSimulatedWaiting(client.submitInvoice(submissionInput));

    assert.ok(server.exchanges.filter((exchange) => exchange.operation === invoiceStatusOperation).length > 1);
  });

  it('surfaces the documented 400 problem details when the session cannot be opened', async () => {
    const server = createSubmissionServer(fixtureInvoiceStatus(200, 'Success', fixtureKsefNumber), fixtureProblem(400, 'Bad Request'));
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await assert.rejects(client.submitInvoice(submissionInput), (error: unknown) => {
      assert.ok(error instanceof KsefClientError);
      assert.equal(error.code, 'KSEF_OPEN_SESSION_HTTP_ERROR');
      assert.equal(error.statusCode, 400);
      return true;
    });
    assert.deepEqual(server.requestViolationsOf('POST /sessions/online'), []);
    assert.deepEqual(server.responseViolations, []);
  });
});

describe('pollInvoiceStatus()', () => {
  const pollInput = { accessToken: 'contract-fixture-access-token', sessionRef: fixtureReferenceNumber, invoiceRef: fixtureInvoiceReferenceNumber };

  it('maps the documented invoice status response', async () => {
    const server = new KsefOpenApiContractServer(() => fixtureInvoiceStatus(200, 'Success', fixtureKsefNumber));
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const result = await client.pollInvoiceStatus(pollInput);

    assert.deepEqual(result, {
      sessionRef: fixtureReferenceNumber,
      invoiceRef: fixtureInvoiceReferenceNumber,
      statusCode: 200,
      environment: 'test',
      ksefReferenceNumber: fixtureKsefNumber
    });
    assert.deepEqual(server.exchanges.map((exchange) => exchange.operation), [invoiceStatusOperation]);
    assert.deepEqual(server.requestViolationsOf(invoiceStatusOperation), []);
    assert.deepEqual(server.responseViolations, []);
  });

  it('surfaces the documented 401 and 429 error responses as KsefClientError', async () => {
    for (const [errorResponse, expectedStatus] of [[fixtureProblem(401, 'Unauthorized'), 401], [fixtureTooManyRequests, 429]] as const) {
      const server = new KsefOpenApiContractServer(() => errorResponse);
      const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

      await assert.rejects(client.pollInvoiceStatus(pollInput), (error: unknown) => {
        assert.ok(error instanceof KsefClientError);
        assert.equal(error.code, 'KSEF_POLL_HTTP_ERROR');
        assert.equal(error.statusCode, expectedStatus);
        return true;
      });
      assert.deepEqual(server.requestViolationsOf(invoiceStatusOperation), []);
      assert.deepEqual(server.responseViolations, []);
    }
  });

  it('rejects a status payload without the status object as invalid', async () => {
    const server = new KsefOpenApiContractServer(() => fixtureJson({ referenceNumber: fixtureInvoiceReferenceNumber }));
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await assert.rejects(client.pollInvoiceStatus(pollInput), (error: unknown) => {
      assert.ok(error instanceof KsefClientError);
      assert.equal(error.code, 'KSEF_POLL_INVALID_RESPONSE');
      return true;
    });
    assert.deepEqual(server.requestViolationsOf(invoiceStatusOperation), []);
    assert.ok(server.responseViolations.length > 0, 'the payload is not a valid SessionInvoiceStatusResponse, so the server must flag it');
  });
});

describe('submitInvoice() close failure', () => {
  it('still polls and returns the accepted KSeF number when closing the session fails', async () => {
    const accepted = fixtureInvoiceStatus(200, 'Success', fixtureKsefNumber);
    const server = new KsefOpenApiContractServer((operation) => {
      if (operation === 'GET /security/public-key-certificates') return fixturePublicKeyCertificates;
      if (operation === 'POST /sessions/online') return fixtureOpenSessionResponse;
      if (operation === 'POST /sessions/online/{referenceNumber}/invoices') return fixtureSendInvoiceResponse;
      if (operation === 'POST /sessions/online/{referenceNumber}/close') return fixtureTooManyRequests;
      return accepted;
    });
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const outcome = await settleWithSimulatedWaiting(client.submitInvoice(submissionInput));

    assert.deepEqual(outcome.value, { sessionRef: fixtureReferenceNumber, invoiceRef: fixtureInvoiceReferenceNumber, ksefReferenceNumber: fixtureKsefNumber });
  });
});
