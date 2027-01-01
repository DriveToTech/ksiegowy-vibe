import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type {
  CompanyKsefDefaultEnvironmentBody,
  CompanyKsefSettings,
  CompanyKsefSettingsBody,
  CompanyKsefTokenBody,
} from '@ksiegowy/types';
import { KSEF_ENVIRONMENTS, requireExplicitKsefEnvironment } from '../../lib/ksef-environment.js';
import { CompanyKsefSettingsService } from '../../services/company-ksef-settings.service.js';
import { companyParamsSchema, type CompanyParams } from './company-params.js';

const companyKsefCredentialParamsSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1 },
    environment: { type: 'string', enum: KSEF_ENVIRONMENTS }
  },
  required: ['id', 'environment']
} as const;

const companyKsefSettingsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    defaultEnvironment: { type: 'string', enum: KSEF_ENVIRONMENTS },
    credentials: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          environment: { type: 'string', enum: KSEF_ENVIRONMENTS },
          hasToken: { type: 'boolean' }
        },
        required: ['environment', 'hasToken']
      }
    }
  },
  required: ['defaultEnvironment', 'credentials']
} as const;

interface CompanyKsefCredentialParams {
  id: string;
  environment: 'TEST' | 'PRODUCTION';
}

const readEncryptionKey = (fastify: Parameters<FastifyPluginAsync>[0]): string => {
  const encryptionKey = process.env['ENCRYPTION_KEY'];

  if (!encryptionKey) {
    throw fastify.httpErrors.internalServerError('ENCRYPTION_KEY is not configured');
  }

  return encryptionKey;
};

const requireMatchingKsefEnvironment = (
  request: FastifyRequest,
  expectedEnvironment: 'TEST' | 'PRODUCTION',
): void => {
  const selectedEnvironment = requireExplicitKsefEnvironment(request);

  if (selectedEnvironment !== expectedEnvironment) {
    throw request.server.httpErrors.badRequest(
      `x-ksef-environment must match the requested environment ${expectedEnvironment}`
    );
  }
};

export const companyKsefRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const settingsService = new CompanyKsefSettingsService(fastify.prisma);

  /**
   * GET /companies/:id/ksef-settings
   * Returns the default KSeF environment and per-environment token presence.
   * Requires company membership. Token values are never returned.
   */
  fastify.get<{ Params: CompanyParams }>('/companies/:id/ksef-settings', {
    onRequest: [fastify.authenticate],
    preHandler: [fastify.requireCompanyRole('VIEWER', 'id')],
    schema: {
      params: companyParamsSchema,
      response: {
        200: companyKsefSettingsSchema
      }
    }
  }, async (request): Promise<CompanyKsefSettings> => {
    return settingsService.getSettings(request.params.id);
  });

  /**
   * PUT /companies/:id/ksef-credentials/:environment
   * Saves the KSeF API token for one environment.
   * Requires ADMIN role.
   */
  fastify.put<{ Params: CompanyKsefCredentialParams; Body: CompanyKsefTokenBody }>(
    '/companies/:id/ksef-credentials/:environment',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ADMIN', 'id')],
      schema: {
        params: companyKsefCredentialParamsSchema,
        body: {
          type: 'object',
          required: ['ksefToken'],
          additionalProperties: false,
          properties: {
            ksefToken: { type: 'string', minLength: 1 }
          }
        },
        response: { 204: { type: 'null' } }
      }
    },
    async (request, reply) => {
      const { id, environment } = request.params;

      requireMatchingKsefEnvironment(request, environment);

      await settingsService.saveToken({
        companyId: id,
        environment,
        ksefToken: request.body.ksefToken,
        encryptionKey: readEncryptionKey(fastify),
      });

      return reply.code(204).send();
    }
  );

  /**
   * PATCH /companies/:id/ksef-default-environment
   * Updates the company default KSeF environment without overwriting other environment credentials.
   * Requires ADMIN role.
   */
  fastify.patch<{ Params: CompanyParams; Body: CompanyKsefDefaultEnvironmentBody }>(
    '/companies/:id/ksef-default-environment',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ADMIN', 'id')],
      schema: {
        params: companyParamsSchema,
        body: {
          type: 'object',
          required: ['defaultEnvironment'],
          additionalProperties: false,
          properties: {
            defaultEnvironment: { type: 'string', enum: KSEF_ENVIRONMENTS }
          }
        },
        response: { 204: { type: 'null' } }
      }
    },
    async (request, reply) => {
      const { id } = request.params;
      const { defaultEnvironment } = request.body;

      requireMatchingKsefEnvironment(request, defaultEnvironment);

      await settingsService.setDefaultEnvironment(id, defaultEnvironment);

      return reply.code(204).send();
    }
  );

  /**
   * PATCH /companies/:id/ksef-settings
   * Compatibility endpoint for the current UI.
   * Saves the KSeF API token for the selected environment and makes it the company default.
   * Requires ADMIN role.
   */
  fastify.patch<{ Params: CompanyParams; Body: CompanyKsefSettingsBody }>(
    '/companies/:id/ksef-settings',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ADMIN', 'id')],
      schema: {
        params: companyParamsSchema,
        body: {
          type: 'object',
          required: ['ksefToken', 'ksefEnv'],
          additionalProperties: false,
          properties: {
            ksefToken: { type: 'string', minLength: 1 },
            ksefEnv: { type: 'string', enum: ['TEST', 'PRODUCTION'] }
          }
        },
        response: { 204: { type: 'null' } }
      }
    },
    async (request, reply) => {
      const { id } = request.params;

      requireMatchingKsefEnvironment(request, request.body.ksefEnv);

      await settingsService.saveTokenAsDefault({
        companyId: id,
        environment: request.body.ksefEnv,
        ksefToken: request.body.ksefToken,
        encryptionKey: readEncryptionKey(fastify),
      });

      return reply.code(204).send();
    }
  );
};
