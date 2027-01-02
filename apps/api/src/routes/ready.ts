import type { FastifyPluginAsync } from 'fastify';
import { checkDatabaseReadiness } from '../services/database-readiness.js';

const readyRouteSchema = {
  response: {
    200: {
      type: 'object',
      additionalProperties: false,
      properties: {
        status: { type: 'string' },
        database: { type: 'string' },
        timestamp: { type: 'string', format: 'date-time' }
      },
      required: ['status', 'database', 'timestamp']
    }
  }
} as const;

export const readyRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.get('/ready', { schema: readyRouteSchema }, async (request, reply) => {
    const databaseError = await checkDatabaseReadiness(fastify.prisma, fastify.householdDatabase)
      .then(() => null)
      .catch((error: unknown) => ({ error }));

    if (databaseError) {
      request.log.error(databaseError, 'Database readiness check failed');
      return reply.serviceUnavailable('Database unavailable');
    }

    return {
      status: 'ok',
      database: 'ok',
      timestamp: new Date().toISOString()
    };
  });
};
