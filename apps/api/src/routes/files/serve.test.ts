import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as LocalFileSystem from '../../services/storage/local-fs.js';
import { readFile } from '../../services/storage/local-fs.js';
import { buildMembershipLookup, buildTestApplication, companyAId, companyBId, signAccessToken } from '../tenant-isolation-fixtures.js';

vi.mock('../../services/storage/local-fs.js', async () => ({
  ...(await vi.importActual<typeof LocalFileSystem>('../../services/storage/local-fs.js')),
  readFile: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

describe('GET /files/:fileId', () => {
  it('returns 401 without a token before reading the file record', async () => {
    const findUnique = vi.fn();
    const application = await buildTestApplication({ fileRecord: { findUnique } });

    const response = await application.inject({ method: 'GET', url: '/files/file-1' });

    expect(response.statusCode).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 when the file record is missing', async () => {
    const application = await buildTestApplication({ fileRecord: { findUnique: vi.fn(async () => null) } });

    const response = await application.inject({ method: 'GET', url: '/files/file-1', cookies: { auth_token: signAccessToken(application) } });

    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe('File not found');
    await application.close();
  });

  it('returns 404 and never reads bytes for a file owned by a company the user is not a member of', async () => {
    const application = await buildTestApplication({
      fileRecord: { findUnique: vi.fn(async () => ({ id: 'file-1', companyId: companyBId, invoice: null, incomingInvoice: null })) },
      companyMembership: { findUnique: buildMembershipLookup('ADMIN') }
    });

    const response = await application.inject({ method: 'GET', url: '/files/file-1', cookies: { auth_token: signAccessToken(application) } });

    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe('File not found');
    expect(readFile).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 and never reads bytes when the parent invoice belongs to another company', async () => {
    const application = await buildTestApplication({
      fileRecord: {
        findUnique: vi.fn(async () => ({ id: 'file-1', companyId: companyAId, invoice: { companyId: companyBId, environment: 'TEST' }, incomingInvoice: null }))
      },
      companyMembership: { findUnique: buildMembershipLookup('VIEWER') }
    });

    const response = await application.inject({
      method: 'GET',
      url: '/files/file-1',
      headers: { 'x-ksef-environment': 'TEST' },
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(404);
    expect(readFile).not.toHaveBeenCalled();
    await application.close();
  });

  it('returns 404 and never reads bytes when the parent invoice belongs to the other KSeF environment', async () => {
    const application = await buildTestApplication({
      fileRecord: {
        findUnique: vi.fn(async () => ({ id: 'file-1', companyId: companyAId, invoice: null, incomingInvoice: { companyId: companyAId, environment: 'PRODUCTION' } }))
      },
      companyMembership: { findUnique: buildMembershipLookup('VIEWER') }
    });

    const response = await application.inject({
      method: 'GET',
      url: '/files/file-1',
      headers: { 'x-ksef-environment': 'TEST' },
      cookies: { auth_token: signAccessToken(application) }
    });

    expect(response.statusCode).toBe(404);
    expect(readFile).not.toHaveBeenCalled();
    await application.close();
  });

  it('maps a storage ownership rejection (403) to 404 so existence is not leaked', async () => {
    vi.mocked(readFile).mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { statusCode: 403 }));
    const application = await buildTestApplication({
      fileRecord: { findUnique: vi.fn(async () => ({ id: 'file-1', companyId: companyAId, invoice: null, incomingInvoice: null })) },
      companyMembership: { findUnique: buildMembershipLookup('VIEWER') }
    });

    const response = await application.inject({ method: 'GET', url: '/files/file-1', cookies: { auth_token: signAccessToken(application) } });

    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe('File not found');
    await application.close();
  });

  it('streams the file to a VIEWER of the owning company with private no-store headers', async () => {
    vi.mocked(readFile).mockResolvedValueOnce({
      record: { relativePath: 'company-a/outgoing/2026/01/abc.pdf', mimeType: 'application/pdf', type: 'outgoing_pdf' },
      data: Buffer.from('%PDF-1.7')
    } as never);
    const findUnique = vi.fn(async () => ({ id: 'file-1', companyId: companyAId, invoice: null, incomingInvoice: null }));
    const application = await buildTestApplication({ fileRecord: { findUnique }, companyMembership: { findUnique: buildMembershipLookup('VIEWER') } });

    const response = await application.inject({ method: 'GET', url: '/files/file-1', cookies: { auth_token: signAccessToken(application) } });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('%PDF-1.7');
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.headers['content-disposition']).toBe('inline; filename="abc.pdf"');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'file-1' },
      include: { invoice: { select: { companyId: true, environment: true } }, incomingInvoice: { select: { companyId: true, environment: true } } }
    });
    expect(readFile).toHaveBeenLastCalledWith(expect.anything(), 'file-1', companyAId, undefined);
    await application.close();
  });
});
