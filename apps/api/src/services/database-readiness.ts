import type { FastifyInstance } from 'fastify';

/** Rejects when either database does not answer. */
export const checkDatabaseReadiness = (
  prisma: FastifyInstance['prisma'],
  householdDatabase: FastifyInstance['householdDatabase']
) => Promise.all([
  prisma.$queryRaw`SELECT 1`,
  householdDatabase.$queryRaw`SELECT 1`
]);
