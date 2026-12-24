import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { KsefClientError } from '@ksiegowy/ksef-client';
import { describe, expect, it } from 'vitest';
import { errorHandlerPlugin } from '../plugins/error-handler.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

const readProductionSources = (directory: string): string => readdirSync(directory, { withFileTypes: true, recursive: true })
  .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.'))
  .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), 'utf8'))
  .join('\n');

describe('web error message contract', () => {
  it('keeps every server message fragment matched by InvoiceActions.tsx in the API, KSeF client or FA(3) sources', () => {
    const webSource = readFileSync(
      path.join(repositoryRoot, 'apps/web/src/app/dashboard/invoices/[id]/InvoiceActions.tsx'),
      'utf8',
    );
    const matchedFragments = [...webSource.matchAll(/message\.includes\('([^']+)'\)/g)].map((match) => match[1]!);
    const serverSources = [
      readProductionSources(path.join(repositoryRoot, 'apps/api/src')),
      readProductionSources(path.join(repositoryRoot, 'packages/ksef-client/src')),
      readProductionSources(path.join(repositoryRoot, 'packages/fa3-xml/src')),
    ].join('\n');

    expect(matchedFragments).toEqual([
      'issuance is already in progress',
      'issuance was stale and reset to DRAFT',
      'manual artifact recovery is required',
      'KSeF submission failed',
      'no KSeF token configured',
      'Invoice totals do not match',
      'FA(3) XML validation failed',
      'issuance is already in progress',
      'issuance was stale and reset to DRAFT',
      'manual artifact recovery is required',
      'failed before receiving a response',
      'Check network connectivity',
      'no KSeF token configured',
      'Invoice totals do not match',
      'FA(3) XML validation failed',
      'KSeF submission failed:',
      'issuance was stale and reset to DRAFT',
    ]);
    const missingFragments = [...new Set(matchedFragments)].filter((fragment) => !serverSources.includes(fragment));
    expect(missingFragments).toEqual([]);
  });

  it('delivers the network fragments the web matches through the real error handler', async () => {
    const application = Fastify({ logger: false });
    await application.register((await import('@fastify/sensible')).default);
    await application.register(errorHandlerPlugin);
    application.get('/fail', async () => {
      throw new KsefClientError({
        message: 'KSeF send invoice request failed before receiving a response; environment=TEST; endpoint=https://x.example/y; details=Check network connectivity.',
        code: 'NETWORK_ERROR',
        environment: 'TEST',
      });
    });

    const response = await application.inject({ method: 'GET', url: '/fail' });

    expect(response.json().message).toContain('failed before receiving a response');
  });
});
