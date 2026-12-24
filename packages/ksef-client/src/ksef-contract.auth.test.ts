import assert from 'node:assert/strict';
import { describe, it } from 'vitest';

import { KSEF_BASE_URLS, createKsefClient } from './client.js';
import {
  fixtureAuthenticationInitResponse,
  fixtureAuthenticationRefreshResponse,
  fixtureAuthenticationStatus,
  fixtureAuthenticationTokensResponse,
  fixtureChallengeResponse,
  fixtureProblem,
  fixturePublicKeyCertificates,
  settleWithSimulatedWaiting,
  fixtureValidUntil
} from './ksef-openapi-contract-fixtures.js';
import { KsefOpenApiContractServer, ksefOpenApiDocument } from './ksef-openapi-contract-server.js';
import { KsefClientError } from './types.js';

const tokenAuthenticationInput = { ksefToken: 'contract-fixture-ksef-token', nip: '1234563218' };

const createAuthenticationServer = (statusCode: number, description: string): KsefOpenApiContractServer =>
  new KsefOpenApiContractServer((operation) => {
    if (operation === 'GET /security/public-key-certificates') return fixturePublicKeyCertificates;
    if (operation === 'POST /auth/challenge') return fixtureChallengeResponse;
    if (operation === 'POST /auth/ksef-token') return fixtureAuthenticationInitResponse;
    if (operation === 'GET /auth/{referenceNumber}' || operation === 'GET /auth/rev2/{referenceNumber}') {
      return fixtureAuthenticationStatus(operation, statusCode, description);
    }
    if (operation === 'POST /auth/token/redeem') return fixtureAuthenticationTokensResponse;
    throw new Error(`Unexpected operation ${operation}`);
  });

describe('initAuthSession()', () => {
  it('returns the redeemed tokens and only consumes spec-valid responses', async () => {
    const server = createAuthenticationServer(200, 'Authentication succeeded');
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const result = await client.initAuthSession(tokenAuthenticationInput);

    assert.deepEqual(result, {
      accessToken: 'contract-fixture-access-token',
      refreshToken: 'contract-fixture-refresh-token',
      refreshTokenValidUntil: fixtureValidUntil
    });
    assert.deepEqual(server.responseViolations, []);
    assert.deepEqual(server.requestViolationsOf('GET /security/public-key-certificates'), []);
    assert.deepEqual(server.requestViolationsOf('POST /auth/token/redeem'), []);
  });

  // Known spec mismatch (runs, expected to fail until the client is fixed): POST /auth/challenge declares no request body, the client sends contextIdentifier

  it.fails('sends the challenge request exactly as documented', async () => {
    const server = createAuthenticationServer(200, 'Authentication succeeded');
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await client.initAuthSession(tokenAuthenticationInput);

    assert.deepEqual(server.requestViolationsOf('POST /auth/challenge'), []);
  });

  // Known spec mismatch (runs, expected to fail until the client is fixed): contextIdentifier.type must be "Nip", the client sends "nip"

  it.fails('sends the ksef-token request with documented enum values', async () => {
    const server = createAuthenticationServer(200, 'Authentication succeeded');
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await client.initAuthSession(tokenAuthenticationInput);

    assert.deepEqual(server.requestViolationsOf('POST /auth/ksef-token'), []);
  });

  // Known spec mismatch (runs, expected to fail until the client is fixed): client polls deprecated GET /auth/{referenceNumber}, spec offers GET /auth/rev2/{referenceNumber}

  it.fails('polls the authentication status through a non-deprecated operation', async () => {
    const server = createAuthenticationServer(200, 'Authentication succeeded');
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await client.initAuthSession(tokenAuthenticationInput);

    assert.deepEqual(
      server.exchanges.filter((exchange) => exchange.deprecated).map((exchange) => exchange.operation),
      []
    );
  });

  it.each([415, 425, 450, 460, 470, 480, 500, 550])('fails fast with KSEF_AUTH_FAILED for documented failure code %i', async (ksefStatusCode) => {
    const server = createAuthenticationServer(ksefStatusCode, 'Authentication failed because of an invalid token');
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const outcome = await settleWithSimulatedWaiting(client.initAuthSession(tokenAuthenticationInput));

    assert.ok(outcome.reason instanceof KsefClientError);
    assert.equal(outcome.reason.code, 'KSEF_AUTH_FAILED');
    assert.equal(outcome.reason.ksefStatusCode, ksefStatusCode);
    assert.equal(outcome.reason.statusCode, undefined);
    assert.equal(outcome.reason.details, 'Authentication failed because of an invalid token');
  });

  it('keeps polling while KSeF reports 100 until the timeout', async () => {
    const server = createAuthenticationServer(100, 'Authentication in progress');
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const outcome = await settleWithSimulatedWaiting(client.initAuthSession(tokenAuthenticationInput));

    assert.ok(outcome.reason instanceof KsefClientError);
    assert.equal(outcome.reason.code, 'KSEF_AUTH_POLL_TIMEOUT');
  });
});

describe('refreshAuthSession()', () => {
  it('posts to the documented refresh operation and returns the new access token', async () => {
    const server = new KsefOpenApiContractServer(() => fixtureAuthenticationRefreshResponse);
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    const accessToken = await client.refreshAuthSession('contract-fixture-refresh-token');

    assert.equal(accessToken, 'contract-fixture-refreshed-access-token');
    assert.deepEqual(server.exchanges.map((exchange) => exchange.operation), ['POST /auth/token/refresh']);
    assert.deepEqual(server.requestViolationsOf('POST /auth/token/refresh'), []);
    assert.deepEqual(server.responseViolations, []);
  });

  it('surfaces the documented 401 problem details as a KsefClientError', async () => {
    const server = new KsefOpenApiContractServer(() => fixtureProblem(401, 'Unauthorized'));
    const client = createKsefClient({ environment: 'test', fetchImplementation: server.fetchImplementation });

    await assert.rejects(client.refreshAuthSession('expired'), (error: unknown) => {
      assert.ok(error instanceof KsefClientError);
      assert.equal(error.code, 'KSEF_AUTH_REFRESH_HTTP_ERROR');
      assert.equal(error.statusCode, 401);
      assert.equal(JSON.parse(error.details ?? '{}').title, 'Unauthorized');
      return true;
    });
    assert.deepEqual(server.requestViolationsOf('POST /auth/token/refresh'), []);
    assert.deepEqual(server.responseViolations, []);
  });
});

describe('getEnvironmentDetails()', () => {
  it('targets the host of the specification server for production', () => {
    const specificationServer = new URL(ksefOpenApiDocument.servers[0]?.url ?? '');

    assert.equal(new URL(KSEF_BASE_URLS.production).origin, specificationServer.origin);
  });

  // Known spec mismatch (runs, expected to fail until the client is fixed): spec server is https://api.ksef.mf.gov.pl/v2, the client base URL contains /api/v2

  it.fails('uses the base path of the specification server', () => {
    const specificationServer = new URL(ksefOpenApiDocument.servers[0]?.url ?? '');

    assert.equal(KSEF_BASE_URLS.production, specificationServer.toString());
  });
});
