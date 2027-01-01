import type { FastifyPluginAsync } from 'fastify';
import { requireExplicitKsefEnvironment } from '../../lib/ksef-environment.js';
import { IncomingInvoiceUploadService } from '../../services/incoming-invoice-upload.service.js';
import { serializeListItem } from './incoming-response.js';
import type { CompanyIdParams } from './incoming-schemas.js';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/tiff',
]);

const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB

export const incomingInvoiceUploadRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const uploadService = new IncomingInvoiceUploadService(fastify.prisma, fastify.log, process.env['STORAGE_BASE_PATH'] ?? './storage');

  /**
   * POST /companies/:companyId/incoming
   * Upload a contractor invoice (PDF or image). Starts OCR pipeline fire-and-forget.
   */
  fastify.post<{ Params: CompanyIdParams }>(
    '/companies/:companyId/incoming',
    { onRequest: [fastify.authenticate], preHandler: [fastify.requireCompanyRole('ACCOUNTANT')] },
    async (request, reply) => {
      const { companyId } = request.params;
      const environment = requireExplicitKsefEnvironment(request);

      const data = await (request as unknown as { file(): Promise<{ filename: string; mimetype: string; toBuffer(): Promise<Buffer> }> }).file();
      if (!data) throw fastify.httpErrors.badRequest('No file uploaded');

      if (!ALLOWED_MIME_TYPES.has(data.mimetype)) {
        throw fastify.httpErrors.unsupportedMediaType(
          `Unsupported file type: ${data.mimetype}. Allowed: PDF, JPEG, PNG, WebP, TIFF`
        );
      }

      const buffer = await data.toBuffer();
      if (buffer.length > MAX_FILE_SIZE) {
        throw fastify.httpErrors.payloadTooLarge('File exceeds 20 MB limit');
      }

      const incoming = await uploadService.uploadInvoice({ companyId, environment, mimeType: data.mimetype, data: buffer });

      return reply.code(201).send(serializeListItem({ ...incoming, totalGross: null }));
    }
  );
};
