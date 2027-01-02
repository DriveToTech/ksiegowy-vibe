import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireExplicitKsefEnvironment } from '../lib/ksef-environment.js';
import { AdvisorError } from '../services/advisor/advisor-contract.js';
import { requireAdvisorEnabled, requireAdvisorMembership } from '../services/advisor/advisor-access.js';
import { advisorInsightViewSchema, dismissAdvisorInsight, findAdvisorInsight } from '../services/advisor/advisor-insights.js';

export const advisorInsightRoutes: FastifyPluginAsync = async (server) => {
  server.get<{ Params: { companyId: string }; Querystring: { view?: string; contractorId?: string } }>('/insights', async (request) => {
    // Rollback switch: no insight is shown while the operator has disabled the advisor.
    if (process.env['ADVISOR_ENABLED'] !== 'true') return null;
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const environment = requireExplicitKsefEnvironment(request);
    const { view, contractorId } = z.object({ view: advisorInsightViewSchema, contractorId: z.string().min(1).max(100).optional() }).strict().parse(request.query);
    if (view === 'contractors' && !contractorId) throw new AdvisorError(400, 'INVALID_REQUEST', 'Contractor is required');
    if (view !== 'contractors' && contractorId) throw new AdvisorError(400, 'INVALID_REQUEST', 'Contractor is not supported in this view');
    return findAdvisorInsight(server.prisma, { membershipId: membership.id, companyId: request.params.companyId, environment }, view, contractorId);
  });

  server.post<{ Params: { companyId: string; key: string } }>('/insights/:key/dismiss', async (request) => {
    requireAdvisorEnabled();
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const environment = requireExplicitKsefEnvironment(request);
    await dismissAdvisorInsight(server.prisma, { membershipId: membership.id, companyId: request.params.companyId, environment }, request.params.key);
    return { dismissed: true };
  });
};
