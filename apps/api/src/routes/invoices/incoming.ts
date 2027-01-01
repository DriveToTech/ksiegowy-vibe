import type { FastifyPluginAsync } from 'fastify';
import { incomingInvoiceCatalogRoutes } from './incoming-catalog.js';
import { incomingInvoiceKsefSyncRoutes } from './incoming-ksef-sync.js';
import { incomingInvoiceOcrStatusRoutes } from './incoming-ocr-status.js';
import { incomingInvoiceReviewRoutes } from './incoming-review.js';
import { incomingInvoiceUploadRoutes } from './incoming-upload.js';

export const incomingInvoiceRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  await fastify.register(incomingInvoiceUploadRoutes);
  await fastify.register(incomingInvoiceCatalogRoutes);
  await fastify.register(incomingInvoiceOcrStatusRoutes);
  await fastify.register(incomingInvoiceReviewRoutes);
  await fastify.register(incomingInvoiceKsefSyncRoutes);
};
