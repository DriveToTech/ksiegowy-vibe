import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientFetch, confirmHouseholdStatement, previewHouseholdStatement } from './api-client';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
}

describe('clientFetch()', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does not set a Content-Type header for a FormData body so the browser adds the multipart boundary', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    await clientFetch('/upload', { method: 'POST', body: new FormData() });

    expect(fetchMock.mock.calls[0][1].headers).toEqual({});
  });

  it('keeps the JSON Content-Type header for a JSON body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    await clientFetch('/upload', { method: 'POST', body: '{}' });

    expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' });
  });
});

describe('previewHouseholdStatement() and confirmHouseholdStatement()', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts the multipart preview with the abort signal and no JSON header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ headers: ['Data'], suggestedMapping: { date: 0 } }));
    vi.stubGlobal('fetch', fetchMock);
    const formData = new FormData();
    const signal = new AbortController().signal;

    await expect(previewHouseholdStatement('household-1', formData, signal)).resolves.toEqual({
      headers: ['Data'],
      suggestedMapping: { date: 0 },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/households/household-1/statement-imports/preview'),
      { credentials: 'include', method: 'POST', body: formData, signal, headers: {} },
    );
  });

  it('posts the confirm body as JSON and throws the error code', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ importBatchId: 'batch-1', createdCount: 1, accountBalance: '10.00' }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'IMPORT_EXPIRED', message: 'IMPORT_EXPIRED' }), { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    const body = { importId: 'import-1', selection: [0] };

    await expect(confirmHouseholdStatement('household-1', body)).resolves.toEqual({
      importBatchId: 'batch-1',
      createdCount: 1,
      accountBalance: '10.00',
    });
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify(body));

    await expect(confirmHouseholdStatement('household-1', body)).rejects.toMatchObject({ code: 'IMPORT_EXPIRED', statusCode: 404 });
  });
});
