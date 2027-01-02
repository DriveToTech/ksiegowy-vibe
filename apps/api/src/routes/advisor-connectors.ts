import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireExplicitKsefEnvironment } from '../lib/ksef-environment.js';
import { requireAdvisorConnectionManager, requireAdvisorEnabled, requireAdvisorMembership } from '../services/advisor/advisor-access.js';
import { AdvisorError } from '../services/advisor/advisor-contract.js';
import { advisorConnectorConfiguration, listAdvisorConnectorGrants, revokeAdvisorConnectorGrant, saveAdvisorConnectorGrant } from '../services/advisor/advisor-connector.js';

export const advisorConnectorRoutes: FastifyPluginAsync = async (server) => {
  server.get<{ Params: { companyId: string } }>('/connectors', async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const configuration = advisorConnectorConfiguration();
    const grants = await listAdvisorConnectorGrants(server.prisma, membership.id, configuration);
    return { endpoint: configuration?.resource ?? null, clients: Object.keys(configuration?.clients ?? {}), grants };
  });
  server.put<{ Params: { companyId: string; client: string } }>('/connectors/:client', { bodyLimit: 8_000 }, async (request) => {
    requireAdvisorEnabled();
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    requireAdvisorConnectionManager(membership);
    const environment = requireExplicitKsefEnvironment(request);
    const client = z.enum(['CHATGPT', 'CLAUDE']).parse(request.params.client);
    const { days } = z.object({ days: z.number().int().min(1).max(30) }).strict().parse(request.body);
    const configuration = advisorConnectorConfiguration();
    const clientIdentifier = configuration?.clients[client];
    if (!configuration || !clientIdentifier) throw new AdvisorError(503, 'CONNECTOR_UNAVAILABLE', 'The operator must configure OAuth first');
    const policy = membership.company.advisorPolicy;
    if (!policy?.enabled || !policy.allowedConnectors.includes(client)) throw new AdvisorError(403, 'POLICY_DENIED', 'This connector is not enabled for the company');
    const { regranted, expiresAt } = await saveAdvisorConnectorGrant(server.prisma, { membershipId: membership.id, environment }, client,
      { issuer: configuration.issuer, clientIdentifier, days });
    request.log.info({ operation: regranted ? 'advisor.connector.regrant' : 'advisor.connector.grant', membershipId: membership.id, client, environment, outcome: 'granted' }, 'Advisor connector grant saved');
    return { expiresAt };
  });
  server.delete<{ Params: { companyId: string; client: string } }>('/connectors/:client', async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const environment = requireExplicitKsefEnvironment(request);
    const client = z.enum(['CHATGPT', 'CLAUDE']).parse(request.params.client);
    const revocation = await revokeAdvisorConnectorGrant(server.prisma, { membershipId: membership.id, environment }, client);
    request.log.info({ operation: 'advisor.connector.revoke', membershipId: membership.id, client, environment, outcome: revocation.count ? 'revoked' : 'already_inactive' }, 'Advisor connector grant revoked');
    return { revoked: true };
  });
};
