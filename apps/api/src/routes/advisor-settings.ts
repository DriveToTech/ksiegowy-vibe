import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AdvisorError, advisorProviderSchema, advisorScopeSchema } from '../services/advisor/advisor-contract.js';
import { readAdvisorConnection, requireAdvisorConnectionManager, requireAdvisorMembership, requireAdvisorPolicy, reserveAdvisorModelPreview, reserveAdvisorProviderRequest } from '../services/advisor/advisor-access.js';
import { discoverAdvisorModels, generateAdvisorResponse } from '../services/advisor/advisor-provider.js';
import { loadAdvisorSources, selectAdvisorSources } from '../services/advisor/advisor-sources.js';
import { deleteAdvisorConnection, listAdvisorConnections, markAdvisorConnectionTested, saveAdvisorConnection, saveAdvisorPolicy } from '../services/advisor/advisor-settings.js';

const connectionBodySchema = z.object({ model: z.string().trim().min(1).max(200), credential: z.string().trim().min(1).max(4096).optional() }).strict();

export const advisorSettingsRoutes: FastifyPluginAsync = async (server) => {
  server.get<{ Params: { companyId: string }; Querystring: { period?: string } }>('/settings', async (request) => {
    const period = request.query.period === undefined ? undefined : advisorScopeSchema.shape.period.parse(request.query.period);
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const [connections, corpus] = await Promise.all([
      listAdvisorConnections(server.prisma, membership.id),
      loadAdvisorSources(),
    ]);
    const policy = membership.company.advisorPolicy;
    return { enabled: policy?.enabled ?? false, operatorEnabled: process.env['ADVISOR_ENABLED'] === 'true', canManagePolicy: membership.role === 'ADMIN',
      canManageConnections: membership.role !== 'VIEWER',
      allowedProviders: policy?.allowedProviders ?? [], retentionDays: policy?.retentionDays ?? 30,
      allowedConnectors: policy?.allowedConnectors ?? [],
      ollamaAvailable: Boolean(process.env['ADVISOR_OLLAMA_URL']), reviewedSourceCount: corpus.sources.length,
      ...(period ? { taxSourceCoverage: { period, covered: selectAdvisorSources(corpus.sources, period).length > 0, sourceVersion: corpus.version } } : {}),
      connections: connections.map((connection) => ({ provider: connection.provider, model: connection.model,
        hasCredential: Boolean(connection.credentialEncrypted), testedAt: connection.testedAt?.toISOString() ?? null })) };
  });

  server.patch<{ Params: { companyId: string } }>('/policy', { bodyLimit: 8_000 }, async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    if (membership.role !== 'ADMIN') throw new AdvisorError(403, 'ACCESS_DENIED', 'Administrator role is required');
    const body = z.object({ enabled: z.boolean(), allowedProviders: z.array(advisorProviderSchema).max(4), allowedConnectors: z.array(z.enum(['CHATGPT', 'CLAUDE'])).max(2).default([]), retentionDays: z.number().int().min(1).max(30) }).strict().parse(request.body);
    await saveAdvisorPolicy(server.prisma, membership.companyId, body);
    return { saved: true };
  });

  server.put<{ Params: { companyId: string; provider: string } }>('/connections/:provider', { bodyLimit: 8_000 }, async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    requireAdvisorConnectionManager(membership);
    const provider = advisorProviderSchema.parse(request.params.provider);
    const body = connectionBodySchema.parse(request.body);
    requireAdvisorPolicy(membership, provider);
    await saveAdvisorConnection(server.prisma, membership.id, provider, body);
    return { saved: true };
  });

  server.delete<{ Params: { companyId: string; provider: string } }>('/connections/:provider', async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const provider = advisorProviderSchema.parse(request.params.provider);
    await deleteAdvisorConnection(server.prisma, membership.id, provider);
    return { deleted: true };
  });

  server.post<{ Params: { companyId: string; provider: string } }>('/connections/:provider/test', async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const provider = advisorProviderSchema.parse(request.params.provider);
    requireAdvisorPolicy(membership, provider);
    const connection = await readAdvisorConnection(request, membership.id, provider);
    await reserveAdvisorProviderRequest(request, connection.id);
    await generateAdvisorResponse(connection, 'Synthetic connectivity test. No records or legal sources. Return needs_clarification and ask for a question.', AbortSignal.timeout(30_000));
    const testedAt = new Date();
    requireAdvisorPolicy(await requireAdvisorMembership(request, request.params.companyId), provider);
    await markAdvisorConnectionTested(server.prisma, connection, testedAt);
    return { testedAt: testedAt.toISOString() };
  });

  server.get<{ Params: { companyId: string; provider: string } }>('/connections/:provider/models', async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    requireAdvisorConnectionManager(membership);
    const provider = advisorProviderSchema.parse(request.params.provider);
    requireAdvisorPolicy(membership, provider);
    const connection = await readAdvisorConnection(request, membership.id, provider);
    await reserveAdvisorProviderRequest(request, connection.id);
    return { models: await discoverAdvisorModels(connection) };
  });

  // Transient discovery before a connection exists: the submitted key is never stored or logged.
  server.post<{ Params: { companyId: string; provider: string } }>('/connections/:provider/model-preview', { bodyLimit: 8_000 }, async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    requireAdvisorConnectionManager(membership);
    const provider = advisorProviderSchema.parse(request.params.provider);
    const { credential } = z.object({ credential: z.string().trim().min(1).max(4096).optional() }).strict().parse(request.body ?? {});
    requireAdvisorPolicy(membership, provider);
    if (provider !== 'OLLAMA' && !credential) throw new AdvisorError(400, 'CREDENTIAL_REQUIRED', 'API credential is required');
    await reserveAdvisorModelPreview(request, membership.companyId, provider);
    return { models: await discoverAdvisorModels({ provider, model: '', credential: provider === 'OLLAMA' ? '' : credential ?? '' }) };
  });
};
