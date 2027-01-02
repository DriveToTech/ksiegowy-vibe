import { PassThrough } from 'node:stream';
import type { FastifyPluginAsync } from 'fastify';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { advisorAnswerTimeoutSeconds, type AdvisorStreamError } from '@ksiegowy/types';
import { requireExplicitKsefEnvironment } from '../lib/ksef-environment.js';
import { advisorSettingsRoutes } from './advisor-settings.js';
import { advisorConnectorRoutes } from './advisor-connectors.js';
import { advisorInsightRoutes } from './advisor-insights.js';
import { AdvisorError, advisorProviderSchema, advisorScopeSchema } from '../services/advisor/advisor-contract.js';
import { requireAdvisorEnabled, requireAdvisorMembership, requireAdvisorOrigin, requireAdvisorPolicy, readAdvisorConnection } from '../services/advisor/advisor-access.js';
import { answerAdvisorQuestion } from '../services/advisor/advisor.service.js';
import { claimAdvisorTurn, createAdvisorConversation, deleteAdvisorConversation, finishUnansweredAdvisorTurn, isAdvisorTurnStale, listAdvisorConversations,
  openAdvisorTurn, readAdvisorConversationHistory, requireAdvisorConversation } from '../services/advisor/advisor-conversations.js';

interface ConversationParameters { companyId: string; conversationId: string }
const messageSchema = z.object({ requestId: z.uuid(), question: z.string().trim().min(1).max(4000), scope: advisorScopeSchema, replyToTurnId: z.cuid().optional() }).strict();

export const advisorRoutes: FastifyPluginAsync = async (server) => {
  const activeRequests = new Set<AbortController>();
  server.addHook('onRequest', server.authenticate);
  server.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireAdvisorOrigin(request);
  });
  server.addHook('preHandler', async (request) => {
    if (request.routeOptions.url?.includes('/conversations')) requireAdvisorEnabled();
  });
  server.setErrorHandler((error, request, reply) => {
    if (error instanceof z.ZodError) return reply.code(400).send({ code: 'INVALID_REQUEST', message: 'Invalid advisor request' });
    if (error instanceof AdvisorError) {
      if (error.retryAfterSeconds) reply.header('Retry-After', String(error.retryAfterSeconds));
      if (error.code.startsWith('PROVIDER_')) request.log.warn({ operation: 'advisor', requestId: request.id, code: error.code, upstreamStatus: error.upstreamStatus, upstreamErrorType: error.upstreamErrorType }, 'Advisor provider failed');
      return reply.code(error.statusCode).send({ code: error.code, message: error.message });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2021') {
      return reply.code(503).send({ code: 'ADVISOR_MIGRATION_REQUIRED', message: 'Apply the tax advisor database migration first' });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return reply.code(409).send({ code: 'REQUEST_IN_PROGRESS', message: 'An advisor request is already running' });
    }
    const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;
    request.log.error({ operation: 'advisor', requestId: request.id, statusCode }, 'Advisor request failed');
    return reply.code(statusCode >= 400 && statusCode <= 599 ? statusCode : 500).send({ code: 'ADVISOR_ERROR', message: 'Advisor request failed' });
  });
  server.addHook('onClose', async () => { for (const controller of activeRequests) controller.abort(); });
  await server.register(advisorSettingsRoutes);
  await server.register(advisorConnectorRoutes);
  await server.register(advisorInsightRoutes);

  server.get<{ Params: { companyId: string } }>('/conversations', async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const environment = requireExplicitKsefEnvironment(request);
    return listAdvisorConversations(server.prisma, { membershipId: membership.id, environment });
  });
  server.post<{ Params: { companyId: string } }>('/conversations', async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const environment = requireExplicitKsefEnvironment(request);
    const body = z.object({ provider: advisorProviderSchema, title: z.string().trim().min(1).max(120) }).strict().parse(request.body);
    const policy = requireAdvisorPolicy(membership, body.provider);
    const connection = await readAdvisorConnection(request, membership.id, body.provider);
    return createAdvisorConversation(server.prisma, { membershipId: membership.id, environment, provider: body.provider,
      model: connection.model, title: body.title, retentionDays: policy.retentionDays });
  });
  server.get<{ Params: ConversationParameters }>('/conversations/:conversationId', async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const environment = requireExplicitKsefEnvironment(request);
    return readAdvisorConversationHistory(server.prisma, { membershipId: membership.id, environment }, request.params.conversationId);
  });
  server.delete<{ Params: ConversationParameters }>('/conversations/:conversationId', async (request) => {
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const environment = requireExplicitKsefEnvironment(request);
    await deleteAdvisorConversation(server.prisma, { membershipId: membership.id, environment }, request.params.conversationId);
    return { deleted: true };
  });
  server.post<{ Params: ConversationParameters }>('/conversations/:conversationId/messages', { bodyLimit: 12_000 }, async (request, reply) => {
    const body = messageSchema.parse(request.body);
    const membership = await requireAdvisorMembership(request, request.params.companyId);
    const environment = requireExplicitKsefEnvironment(request);
    const conversation = await requireAdvisorConversation(server.prisma, { membershipId: membership.id, environment }, request.params.conversationId);
    requireAdvisorPolicy(membership, conversation.provider);
    const turn = await openAdvisorTurn(server.prisma, { membershipId: membership.id, conversationId: conversation.id, ...body });
    if (turn.status !== 'PENDING' || isAdvisorTurnStale(turn)) {
      return reply.send({ status: turn.status, answer: turn.answer });
    }
    await claimAdvisorTurn(server.prisma, turn.id);
    const controller = new AbortController();
    activeRequests.add(controller);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(advisorAnswerTimeoutSeconds * 1000)]);
    const stream = new PassThrough();
    const emit = (event: string, data: unknown) => { if (!stream.destroyed) stream.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
    reply.raw.on('close', () => controller.abort());
    reply.header('Content-Type', 'text/event-stream').header('X-Accel-Buffering', 'no');
    emit('status', { stage: 'preparing' });
    const heartbeat = setInterval(() => emit('status', { stage: 'working' }), 10_000);
    request.log.info({ operation: 'advisor.answer', conversationId: conversation.id, requestId: request.id }, 'Advisor generation started');
    void answerAdvisorQuestion(request, { companyId: request.params.companyId, conversationId: conversation.id, turnId: turn.id,
      scope: body.scope, question: body.question, replyToTurnId: body.replyToTurnId, signal }).then((answer) => {
      emit('answer', answer);
      request.log.info({ operation: 'advisor.answer', conversationId: conversation.id, requestId: request.id }, 'Advisor generation completed');
    }).catch(async (error: unknown) => {
      await finishUnansweredAdvisorTurn(server.prisma, turn.id, controller.signal.aborted ? 'CANCELLED' : 'FAILED').catch(() => undefined);
      // Cancel and the route deadline are interruptions; any other unclassified failure is internal (provider calls are classified at their source).
      const code = signal.aborted ? 'REQUEST_INTERRUPTED' : error instanceof AdvisorError ? error.code : 'ADVISOR_ERROR';
      const upstreamStatus = error instanceof AdvisorError ? error.upstreamStatus : undefined;
      const upstreamErrorType = error instanceof AdvisorError ? error.upstreamErrorType : undefined;
      request.log[code.startsWith('PROVIDER_') || code === 'OLLAMA_UNREACHABLE' ? 'warn' : 'error']({ operation: 'advisor.answer', provider: conversation.provider, model: conversation.model,
        membershipId: membership.id, companyId: request.params.companyId, conversationId: conversation.id, requestId: request.id, code, upstreamStatus, upstreamErrorType }, 'Advisor generation failed');
      const streamError: AdvisorStreamError = { code, message: signal.aborted ? 'Request interrupted' : error instanceof AdvisorError ? error.message : 'Advisor generation failed',
        ...(!signal.aborted && error instanceof AdvisorError && error.retryAfterSeconds ? { retryAfterSeconds: error.retryAfterSeconds } : {}) };
      emit('error', streamError);
    }).finally(() => { clearInterval(heartbeat); activeRequests.delete(controller); emit('done', {}); stream.end(); });
    return reply.send(stream);
  });
};
