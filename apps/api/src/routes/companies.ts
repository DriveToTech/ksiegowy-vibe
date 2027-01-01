import type { FastifyPluginAsync } from 'fastify';
import { companyKsefRoutes } from './companies/company-ksef.js';
import { companyLookupRoutes } from './companies/company-lookup.js';
import { companyProfileRoutes } from './companies/company-profile.js';

export const companiesRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  await fastify.register(companyLookupRoutes);
  await fastify.register(companyProfileRoutes);
  await fastify.register(companyKsefRoutes);
};
