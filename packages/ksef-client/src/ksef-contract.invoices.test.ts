import assert from 'node:assert/strict';
import { describe, it } from 'vitest';

import { createKsefClient } from './client.js';
import {
  fixtureInvoiceMetadataResponse,
  fixtureInvoiceXmlResponse,
  fixtureKsefNumber,
  fixtureProblem,
  fixtureTooManyRequests
} from './ksef-openapi-contract-fixtures.js';
import { KsefOpenApiContractServer } from './ksef-openapi-contract-server.js';
import { KsefClientError } from './types.js';

const metadataOperation = 'POST /invoices/query/metadata';
const xmlOperation = 'GET /invoices/ksef/{ksefNumber}';

describe('queryIncomingInvoices()', () => {
  const queryInput = { accessToken: 'contract-fixture-access-token', dateFrom: '2025-06-01', dateTo: '2025-06-30' };

  it('posts a conformant metadata query and passes the documented invoices through', async () => {
    const server = new KsefOpenApiContractServer(() => fixtureInvoiceMetadataResponse);
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const result = await client.queryIncomingInvoices(queryInput);

    assert.deepEqual(result, {
      pageOffset: 0,
      pageSize: 100,
      numberOfElements: 1,
      hasMore: false,
      invoiceHeaderList: (fixtureInvoiceMetadataResponse.body as { invoices: unknown[] }).invoices
    });
    assert.deepEqual(server.exchanges.map((exchange) => exchange.operation), [metadataOperation]);
    assert.deepEqual(server.requestViolationsOf(metadataOperation), []);
    assert.deepEqual(server.responseViolations, []);
  });

  it('surfaces the documented 401 and 429 error responses as KsefClientError', async () => {
    for (const [errorResponse, expectedStatus] of [[fixtureProblem(401, 'Unauthorized'), 401], [fixtureTooManyRequests, 429]] as const) {
      const server = new KsefOpenApiContractServer(() => errorResponse);
      const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

      await assert.rejects(client.queryIncomingInvoices(queryInput), (error: unknown) => {
        assert.ok(error instanceof KsefClientError);
        assert.equal(error.code, 'KSEF_QUERY_INCOMING_HTTP_ERROR');
        assert.equal(error.statusCode, expectedStatus);
        return true;
      });
      assert.deepEqual(server.requestViolationsOf(metadataOperation), []);
      assert.deepEqual(server.responseViolations, []);
    }
  });
});

describe('fetchInvoiceXml()', () => {
  const fetchInput = { accessToken: 'contract-fixture-access-token', ksefReferenceNumber: fixtureKsefNumber };

  it('requests the documented operation and returns the invoice XML', async () => {
    const server = new KsefOpenApiContractServer(() => fixtureInvoiceXmlResponse);
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const xml = await client.fetchInvoiceXml(fetchInput);

    assert.equal(xml, fixtureInvoiceXmlResponse.body);
    assert.deepEqual(server.exchanges.map((exchange) => exchange.operation), [xmlOperation]);
    assert.deepEqual(server.exchanges.flatMap((exchange) => exchange.requestViolations).filter((violation) => !violation.startsWith('Accept ')), []);
    assert.deepEqual(server.responseViolations, []);
  });

  // Known spec mismatch (runs, expected to fail until the client is fixed): client sends Accept application/octet-stream, the spec documents only application/xml

  it.fails('asks for a content type the operation documents', async () => {
    const server = new KsefOpenApiContractServer(() => fixtureInvoiceXmlResponse);
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await client.fetchInvoiceXml(fetchInput);

    assert.deepEqual(server.requestViolationsOf(xmlOperation), []);
  });

  it('surfaces the documented 401 problem details as a KsefClientError', async () => {
    const server = new KsefOpenApiContractServer(() => fixtureProblem(401, 'Unauthorized'));
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await assert.rejects(client.fetchInvoiceXml(fetchInput), (error: unknown) => {
      assert.ok(error instanceof KsefClientError);
      assert.equal(error.code, 'KSEF_FETCH_XML_HTTP_ERROR');
      assert.equal(error.statusCode, 401);
      return true;
    });
    assert.deepEqual(server.exchanges.flatMap((exchange) => exchange.requestViolations).filter((violation) => !violation.startsWith('Accept ')), []);
    assert.deepEqual(server.responseViolations, []);
  });
});
