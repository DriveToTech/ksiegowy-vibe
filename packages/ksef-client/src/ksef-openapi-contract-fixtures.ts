import crypto from 'node:crypto';

import type { ContractResponse } from './ksef-openapi-contract-server.js';

// Throwaway self-signed RSA-2048 public certificate generated only for these tests (private key discarded).
// It lets the real client encrypt the token and the AES key; KSeF never sees it.
const THROWAWAY_CERTIFICATE_BASE64 =
  'MIIDJTCCAg2gAwIBAgIUAOOYPkwV2XZusUCeI53W/pf6IRMwDQYJKoZIhvcNAQELBQAwIjEgMB4GA1UEAwwXa3NlZi1jb250cmFjdC10ZXN0LW9ubHkwHhcNMjYxMjI0MDYwMzA5WhcNMzYxMjIxMDYwMzA5WjAiMSAwHgYDVQQDDBdrc2VmLWNvbnRyYWN0LXRlc3Qtb25seTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAKdEH1xOUmNmdYQzc4/eE2ThVCmGhLGqpPGkXmeodYKO9jSIYUSlm2uVUAWojdK8o5qXhpecpkg6T0lrWsD/homBxYqIyjETfpb3Rz9IgZ94z2pAlx1Quly/diea+6SXjH3+tOXpOUkoh4lIOE6maHMTKA/f9IpMBdKdZCErhygazO+QomNCHDWCzw0VnuRAErQa3YIMiS1uhn902HFVeJs68qyaWTA68ARpqiFsTjqDeXW2C7APhuubPs1Xj22GHMwRvn8Jps6INSiBUsWxfHNvJojfLH33s01UxytEeZG3HYDM7nkJmzPjamV4943vh8HQdtsIOSsGt/vREk/v8K0CAwEAAaNTMFEwHQYDVR0OBBYEFFVYeltN0fHm2hi+sgbAR32m6zscMB8GA1UdIwQYMBaAFFVYeltN0fHm2hi+sgbAR32m6zscMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAEbymPGpmhZ7aHCCbvE+okFhGAvX+uSrqL3LbCq3d0bWH4Jq4kbRon+I2IRKYWJkXtpRKx4NXQfeQWbKOpYjlMXFLY4sGXsFabxH9o+45xrvIJ8kPLqbCOqdGgMuyVu9gwxJUEVqKtsAxVKM6or7w+3lmy42gV7eBUrc+2fRBNbQrV1q6YZjtJREvzVB6Mtfv5Bi0IXyuG4B6CDDcwxQj9WIw4WufyupJjQSJx9Cact7OeOwiilJpZQXt5/GXSIZ4PTIxw15H37Y0v1EiZQtsN8J79CUTnlwRwBOMuo4LtzqDgwaUvtxozMaJNr/tiJyAzypjwRrFr+MhMGLV8xcPU0=';

export const fixtureReferenceNumber = '20250625-EE-319D7EE000-B67F415CDC-2C';
export const fixtureInvoiceReferenceNumber = '20250625-EE-319D7EE000-B67F415CDD-2D';
export const fixtureChallenge = '20250625-CR-2FBB5C3A3F-6E7E5F1A5D-2A';
export const fixtureKsefNumber = '1234563218-20250625-010000-1AF629-AF';
export const fixtureSellerNip = '1234563218';
export const fixtureValidUntil = '2026-12-31T23:59:59+00:00';
export const fixtureTimestampMs = 1766563200000;

const fixtureHash = crypto.createHash('sha256').update('ksef-contract-fixture').digest('base64');

export const fixtureJson = (body: unknown, status = 200): ContractResponse => ({ status, contentType: 'application/json', body });

export const fixtureProblem = (status: number, title: string): ContractResponse => ({
  status,
  contentType: 'application/problem+json',
  body: {
    title,
    status,
    detail: `${title} (contract fixture)`,
    instance: '/contract-fixture',
    traceId: 'contract-fixture-trace',
    timestamp: '2026-12-24T10:00:00+00:00',
    ...(status === 400 ? { errors: [{ code: 21405, description: 'Validation error', details: ['contract fixture'] }] } : {})
  }
});

export const fixtureTooManyRequests = fixtureJson(
  { status: { code: 429, description: 'Too Many Requests', details: ['contract fixture'] } },
  429
);

export const fixturePublicKeyCertificates = fixtureJson([
  {
    certificate: THROWAWAY_CERTIFICATE_BASE64,
    certificateId: 'Y29udHJhY3QtdG9rZW4=',
    publicKeyId: crypto.createHash('sha256').update('token-key').digest('base64'),
    validFrom: '2025-01-01T00:00:00+00:00',
    validTo: '2035-01-01T00:00:00+00:00',
    usage: ['KsefTokenEncryption']
  },
  {
    certificate: THROWAWAY_CERTIFICATE_BASE64,
    certificateId: 'Y29udHJhY3Qtc3ltbWV0cmlj',
    publicKeyId: crypto.createHash('sha256').update('symmetric-key').digest('base64'),
    validFrom: '2025-01-01T00:00:00+00:00',
    validTo: '2035-01-01T00:00:00+00:00',
    usage: ['SymmetricKeyEncryption']
  }
]);

export const fixtureChallengeResponse = fixtureJson({
  challenge: fixtureChallenge,
  timestamp: '2025-06-25T10:00:00+00:00',
  timestampMs: fixtureTimestampMs,
  clientIp: '203.0.113.10'
});

export const fixtureAuthenticationInitResponse = fixtureJson(
  {
    referenceNumber: fixtureReferenceNumber,
    authenticationToken: { token: 'contract-fixture-authentication-token', validUntil: fixtureValidUntil }
  },
  202
);

export const fixtureAuthenticationStatus = (
  operation: 'GET /auth/{referenceNumber}' | 'GET /auth/rev2/{referenceNumber}',
  statusCode: number,
  description: string
): ContractResponse =>
  fixtureJson({
    startDate: '2025-06-25T10:00:00+00:00',
    ...(operation === 'GET /auth/{referenceNumber}'
      ? {
          authenticationMethod: 'Token',
          authenticationMethodInfo: { category: 'Token', code: 'Token', displayName: 'KSeF token' }
        }
      : {
          authenticationMethodInfo: {
            category: { code: 'Token', rawCode: 'Token', displayName: 'KSeF token' },
            code: 'Token',
            displayName: 'KSeF token'
          }
        }),
    status: { code: statusCode, description }
  });

export const fixtureAuthenticationTokensResponse = fixtureJson({
  accessToken: { token: 'contract-fixture-access-token', validUntil: fixtureValidUntil },
  refreshToken: { token: 'contract-fixture-refresh-token', validUntil: fixtureValidUntil }
});

export const fixtureAuthenticationRefreshResponse = fixtureJson({
  accessToken: { token: 'contract-fixture-refreshed-access-token', validUntil: fixtureValidUntil }
});

export const fixtureOpenSessionResponse = fixtureJson(
  { referenceNumber: fixtureReferenceNumber, validUntil: fixtureValidUntil },
  201
);

export const fixtureSendInvoiceResponse = fixtureJson({ referenceNumber: fixtureInvoiceReferenceNumber }, 202);

export const fixtureCloseSessionResponse: ContractResponse = { status: 204 };

export const fixtureInvoiceStatus = (statusCode: number, description: string, ksefNumber: string | null): ContractResponse =>
  fixtureJson({
    ordinalNumber: 1,
    ksefNumber,
    referenceNumber: fixtureInvoiceReferenceNumber,
    invoiceHash: fixtureHash,
    invoicingDate: '2025-06-25T10:00:00+00:00',
    status: { code: statusCode, description }
  });

export const fixtureInvoiceMetadataResponse = fixtureJson({
  hasMore: false,
  isTruncated: false,
  invoices: [
    {
      ksefNumber: fixtureKsefNumber,
      invoiceNumber: 'FV/1/2025',
      issueDate: '2025-06-25',
      invoicingDate: '2025-06-25T10:00:00+00:00',
      acquisitionDate: '2025-06-25T10:00:05+00:00',
      permanentStorageDate: '2025-06-25T10:00:10+00:00',
      seller: { nip: fixtureSellerNip, name: 'Contract Seller' },
      buyer: { identifier: { type: 'Nip', value: '2345678901' }, name: 'Contract Buyer' },
      netAmount: 100,
      grossAmount: 123,
      vatAmount: 23,
      currency: 'PLN',
      invoicingMode: 'Online',
      invoiceType: 'Vat',
      formCode: { systemCode: 'FA (3)', schemaVersion: '1-0E', value: 'FA' },
      isSelfInvoicing: false,
      hasAttachment: false,
      invoiceHash: fixtureHash
    }
  ]
});

export const fixtureInvoiceXmlResponse: ContractResponse = {
  status: 200,
  contentType: 'application/xml',
  body: '<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"></Faktura>'
};

/**
 * Drives the client's retry waits (setTimeout, Date) with a simulated clock so polling flows finish instantly.
 */
export const settleWithSimulatedWaiting = async <Value>(
  context: { readonly mock: { readonly timers: { enable(options: { apis: ('setTimeout' | 'Date')[] }): void; tick(milliseconds: number): void } } },
  pending: Promise<Value>
): Promise<{ readonly value?: Value; readonly reason?: unknown }> => {
  context.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let finished = false;
  const outcome = pending.then(
    (value) => ({ value }),
    (reason: unknown) => ({ reason })
  );
  void outcome.then(() => {
    finished = true;
  });
  for (let step = 0; step < 60 && !finished; step++) {
    await new Promise((resolve) => setImmediate(resolve));
    context.mock.timers.tick(2000);
  }
  if (!finished) return { reason: new Error('Flow did not settle within 120 simulated seconds') };
  return outcome;
};
