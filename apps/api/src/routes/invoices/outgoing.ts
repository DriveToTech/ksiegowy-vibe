import type { FastifyPluginAsync } from 'fastify';
import { outgoingInvoiceCatalogRoutes } from './outgoing-catalog.js';
import { outgoingInvoiceCorrectionRoutes } from './outgoing-correction.js';
import { outgoingInvoiceDeliveryRoutes } from './outgoing-delivery.js';
import { outgoingInvoiceDraftRoutes } from './outgoing-draft.js';
import { outgoingInvoiceIssuanceRoutes } from './outgoing-issuance.js';
import { outgoingInvoiceKsefRoutes } from './outgoing-ksef.js';
import { outgoingInvoicePaymentRoutes } from './outgoing-payment.js';

export const outgoingInvoiceRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  await fastify.register(outgoingInvoiceCatalogRoutes);
  await fastify.register(outgoingInvoiceDraftRoutes);
  await fastify.register(outgoingInvoiceIssuanceRoutes);
  await fastify.register(outgoingInvoiceDeliveryRoutes);
  await fastify.register(outgoingInvoiceKsefRoutes);
  await fastify.register(outgoingInvoiceCorrectionRoutes);
  await fastify.register(outgoingInvoicePaymentRoutes);
};
