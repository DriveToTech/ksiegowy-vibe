import type { FastifyPluginAsync } from 'fastify';
import { resolveEffectiveKsefEnvironment } from '../../lib/ksef-environment.js';
import type { IncomingOcrStatusEvent } from '@ksiegowy/types';
import { IncomingInvoiceQueryService } from '../../services/incoming-invoice-query.service.js';
import type { InvoiceParams } from './incoming-schemas.js';

export const incomingInvoiceOcrStatusRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const queryService = new IncomingInvoiceQueryService(fastify.prisma);

  /**
   * GET /companies/:companyId/incoming/:id/ocr-status (SSE)
   * Streams OCR status updates via Server-Sent Events until a terminal status is reached.
   */
  fastify.get<{ Params: InvoiceParams }>(
    '/companies/:companyId/incoming/:id/ocr-status',
    { onRequest: [fastify.authenticate], preHandler: [fastify.requireCompanyRole('VIEWER')] },
    async (request, reply) => {
      const { companyId, id } = request.params;
      const selectedEnvironment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);

      reply.raw.setHeader('Content-Type', 'text/event-stream');
      reply.raw.setHeader('Cache-Control', 'no-cache');
      reply.raw.setHeader('Connection', 'keep-alive');
      reply.raw.setHeader('X-Accel-Buffering', 'no');
      reply.raw.flushHeaders();

      const TERMINAL = new Set(['OCR_DONE', 'OCR_FAILED', 'CONFIRMED', 'REJECTED']);

      const sendEvent = (data: IncomingOcrStatusEvent) => {
        reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
      };

      let closed = false;
      request.raw.on('close', () => { closed = true; });

      // Keep-alive ping every 25s
      const ping = setInterval(() => { if (!closed) reply.raw.write(': ping\n\n'); }, 25_000);

      const poll = async (): Promise<void> => {
        if (closed) return;

        const invoice = await queryService.findOcrStatus({ companyId, invoiceId: id, environment: selectedEnvironment });

        if (!invoice) {
          sendEvent({ error: 'Not found' });
          clearInterval(ping);
          reply.raw.end();
          return;
        }

        sendEvent({ status: invoice.status, ocrError: invoice.ocrError, ocrModel: invoice.ocrModel });

        if (TERMINAL.has(invoice.status)) {
          clearInterval(ping);
          reply.raw.end();
          return;
        }

        setTimeout(() => { void poll(); }, 2_000);
      };

      await poll();

      reply.hijack();
      return reply;
    }
  );
};
