// Live test against the official KSeF TEST environment. Run through `pnpm test:ksef-live` (README "KSeF live tests").
// It uses the public client API only. Never assert on token values directly: a failed assertion would print them.
import { buildFa3Xml, canonicalFa3Fixture } from '@ksiegowy/fa3-xml';
import type { InvoiceData } from '@ksiegowy/types';
import { Builder } from 'builder-pattern';
import { describe, expect, it } from 'vitest';

import { createKsefClient, invoiceRejectionStatusCodes, KsefClientError } from './index.js';

const STATUS_POLL_ATTEMPTS = 40;
const STATUS_POLL_DELAY_MILLISECONDS = 3_000;
const QUERY_WINDOW_MILLISECONDS = 7 * 24 * 60 * 60 * 1000;

const toDate = (timestamp: number): string => new Date(timestamp).toISOString().slice(0, 10);

describe('createKsefClient()', () => {
  it('authenticates, refreshes, submits an FA(3) invoice until accepted and queries incoming invoices', async () => {
    const journey = async (): Promise<void> => {
      const ksefToken = process.env.KSEF_TEST_TOKEN;
      const nip = process.env.KSEF_TEST_NIP;
      if (!ksefToken || !nip) throw new Error('KSEF_TEST_TOKEN and KSEF_TEST_NIP are required.');

      // Deliberately a literal: these tests must never be configurable to reach another environment.
      const client = createKsefClient({ environment: 'test' });
      const today = toDate(Date.now());
      const invoice = Builder<InvoiceData>({ ...canonicalFa3Fixture })
        // KSeF rejects a repeated seller NIP + invoice number as a duplicate.
        .invoiceNumber(`LIVE-CLIENT/${Date.now()}`)
        .issueDate(today)
        .saleDate(today)
        .paymentDueDate(today)
        .seller({ ...canonicalFa3Fixture.seller, nip })
        .build();

      const session = await client.initAuthSession({ ksefToken, nip });
      const accessToken = await client.refreshAuthSession(session.refreshToken);
      // Only the length is compared, so a failure cannot print the token.
      expect(accessToken.length, 'refreshed access token length').toBeGreaterThan(0);

      // Opens an online session, sends the encrypted invoice and closes the session.
      const { sessionRef, invoiceRef } = await client.submitInvoice({ accessToken, xml: buildFa3Xml(invoice) });

      let status = await client.pollInvoiceStatus({ accessToken, sessionRef, invoiceRef });
      for (
        let attempt = 1;
        attempt < STATUS_POLL_ATTEMPTS && !status.ksefReferenceNumber && !invoiceRejectionStatusCodes.has(status.statusCode);
        attempt += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, STATUS_POLL_DELAY_MILLISECONDS));
        status = await client.pollInvoiceStatus({ accessToken, sessionRef, invoiceRef });
      }
      expect(status.statusCode).toBe(200);
      expect(status.ksefReferenceNumber).toEqual(expect.any(String));

      // The submitted invoice is outgoing, so only the response shape can be asserted here.
      const incoming = await client.queryIncomingInvoices({
        accessToken,
        dateFrom: toDate(Date.now() - QUERY_WINDOW_MILLISECONDS),
        dateTo: today
      });
      expect(Array.isArray(incoming.invoiceHeaderList)).toBe(true);
    };

    // KsefClientError carries the raw response body and CI logs are public, so report codes only.
    await journey().catch((error: unknown) => {
      if (!(error instanceof KsefClientError)) throw error;
      throw new Error(`${error.code}: HTTP status ${error.statusCode ?? 'none'}, KSeF status ${error.ksefStatusCode ?? 'none'}`);
    });
  });
});
