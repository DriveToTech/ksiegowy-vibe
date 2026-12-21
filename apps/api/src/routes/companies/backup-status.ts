import type { FastifyPluginAsync } from 'fastify';
import { getCompanyBackupStatus } from '../../services/backup/company-backup-policy.js';

interface CompanyIdParams {
  companyId: string;
}

const companyIdParamsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    companyId: { type: 'string', minLength: 1 },
  },
  required: ['companyId'],
} as const;

const backupStatusResponseSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    companyId: { type: 'string' },
    evaluatedAt: { type: 'string', format: 'date-time' },
    overallStatus: { type: 'string', enum: ['HEALTHY', 'DEGRADED', 'CRITICAL', 'UNKNOWN'] },
    platformPostgresql: {
      type: 'object',
      additionalProperties: false,
      properties: {
        status: { type: 'string', enum: ['FRESH', 'STALE', 'MISSING', 'INCOMPLETE', 'UNAVAILABLE'] },
        severity: { type: 'string', enum: ['INFO', 'WARNING', 'ERROR', 'UNKNOWN'] },
        isPlatformManaged: { type: 'boolean', const: true },
        summary: { type: 'string' },
        latestArtifactTimestamp: { type: ['string', 'null'] },
        latestArtifactCreatedAt: { type: ['string', 'null'], format: 'date-time' },
        latestArtifactAgeHours: { type: ['integer', 'null'] },
        maxAllowedAgeHours: { type: 'integer' },
        checkedAt: { type: 'string', format: 'date-time' },
        reasonCode: {
          type: 'string',
          enum: ['OK', 'ARTIFACT_TOO_OLD', 'ARTIFACT_NOT_FOUND', 'ARTIFACT_SET_INCOMPLETE', 'SOURCE_UNAVAILABLE'],
        },
      },
      required: [
        'status',
        'severity',
        'isPlatformManaged',
        'summary',
        'latestArtifactTimestamp',
        'latestArtifactCreatedAt',
        'latestArtifactAgeHours',
        'maxAllowedAgeHours',
        'checkedAt',
        'reasonCode',
      ],
    },
    companyGoogleDrive: {
      type: 'object',
      additionalProperties: false,
      properties: {
        connectionStatus: { type: 'string', enum: ['CONNECTED', 'DISCONNECTED', 'REAUTHORIZATION_REQUIRED'] },
        lastBackupAt: { type: ['string', 'null'], format: 'date-time' },
        isPolicyAutomationEnabled: { type: 'boolean' },
        summary: { type: 'string' },
      },
      required: ['connectionStatus', 'lastBackupAt', 'isPolicyAutomationEnabled', 'summary'],
    },
  },
  required: ['companyId', 'evaluatedAt', 'overallStatus', 'platformPostgresql', 'companyGoogleDrive'],
} as const;

export const companyBackupStatusRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.get<{ Params: CompanyIdParams }>(
    '/companies/:companyId/backup-status',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('ADMIN')],
      schema: {
        params: companyIdParamsSchema,
        response: {
          200: backupStatusResponseSchema,
        },
      },
    },
    async (request) => {
      const { companyId } = request.params;
      return getCompanyBackupStatus(fastify.prisma, companyId);
    }
  );
};
