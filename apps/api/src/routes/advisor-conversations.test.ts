import { Builder } from 'builder-pattern';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { loadAuthConfig } from '../lib/auth-config.js';
import type * as AdvisorService from '../services/advisor/advisor.service.js';

const { answerAdvisorQuestion } = vi.hoisted(() => ({ answerAdvisorQuestion: vi.fn() }));
vi.mock('../services/advisor/advisor.service.js', async (importOriginal) => ({ ...await importOriginal<typeof AdvisorService>(), answerAdvisorQuestion }));

const requestId = 'bb4d11b1-b939-49a7-95bb-800dd590b4f1';
const scope = { questionKind: 'records', period: '2026-09', includeRecords: false };
const headers = { origin: 'http://localhost:3000', 'x-ksef-environment': 'TEST' };
const summarySelect = { id: true, title: true, provider: true, model: true, createdAt: true };

let application: FastifyInstance | undefined;
beforeEach(() => {
  vi.stubEnv('ADVISOR_ENABLED', 'true');
  vi.stubEnv('CORS_ORIGIN', 'http://localhost:3000');
  answerAdvisorQuestion.mockReset();
});
afterEach(async () => { await application?.close(); vi.unstubAllEnvs(); });

async function startApplication(models: object) {
  const database = Builder<PrismaClient>()
    .companyMembership({ findUnique: vi.fn().mockResolvedValue({ id: 'membership', companyId: 'company', role: 'ADMIN',
      company: { advisorPolicy: { enabled: true, allowedProviders: ['OPENAI'], retentionDays: 30 } } }) } as never)
    .build();
  Object.assign(database, models);
  application = await buildApp({ logger: false, prismaClient: database, householdDatabaseClient: {} as never,
    authConfig: loadAuthConfig({ NODE_ENV: 'test', JWT_SECRET: 'access-test-secret', JWT_REFRESH_SECRET: 'refresh-test-secret' }) });
  await application.ready();
  const token = (application.jwt as unknown as { access: { sign: (payload: object) => string } }).access.sign({ sub: 'user', email: 'user@example.com', companies: [] });
  const send = (method: 'GET' | 'POST' | 'DELETE', path: string, payload?: object) => application!.inject({ method,
    url: `/companies/company/advisor${path}`, cookies: { auth_token: token }, headers, ...(payload ? { payload } : {}) });
  return send;
}

const transactionRunner = (transaction: object) => vi.fn().mockImplementation((operation: (client: unknown) => Promise<unknown>) => operation(transaction));

describe('advisorRoutes()', () => {
  describe('GET /conversations', () => {
    it('lists unexpired conversations of the membership and environment, newest first', async () => {
      const findMany = vi.fn().mockResolvedValue([{ id: 'conversation' }]);
      const send = await startApplication({ advisorConversation: { findMany } });
      expect((await send('GET', '/conversations')).json()).toEqual([{ id: 'conversation' }]);
      expect(findMany).toHaveBeenCalledWith({ where: { membershipId: 'membership', environment: 'TEST', expiresAt: { gt: expect.any(Date) } },
        orderBy: { createdAt: 'desc' }, take: 50, select: summarySelect });
    });

    it('asks for the migration when the table is missing', async () => {
      const error = new Prisma.PrismaClientKnownRequestError('missing', { code: 'P2021', clientVersion: 'test' });
      const send = await startApplication({ advisorConversation: { findMany: vi.fn().mockRejectedValue(error) } });
      const response = await send('GET', '/conversations');
      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({ code: 'ADVISOR_MIGRATION_REQUIRED', message: 'Apply the tax advisor database migration first' });
    });
  });

  describe('POST /conversations', () => {
    const connection = { findUnique: vi.fn().mockResolvedValue({ id: 'connection', provider: 'OPENAI', model: 'configured-model', credentialEncrypted: null, credentialNonce: null }) };

    it('creates a conversation pinned to the connection model with the policy retention', async () => {
      const create = vi.fn().mockResolvedValue({ id: 'conversation' });
      const count = vi.fn().mockResolvedValue(99);
      const send = await startApplication({ advisorConnection: connection, advisorConversation: { count, create } });
      const before = Date.now();
      expect((await send('POST', '/conversations', { provider: 'OPENAI', title: 'Title' })).json()).toEqual({ id: 'conversation' });
      expect(count).toHaveBeenCalledWith({ where: { membershipId: 'membership' } });
      expect(create).toHaveBeenCalledWith({ data: { membershipId: 'membership', environment: 'TEST', provider: 'OPENAI', model: 'configured-model',
        title: 'Title', expiresAt: expect.any(Date) }, select: summarySelect });
      expect(create.mock.calls[0]![0].data.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 30 * 86_400_000);
    });

    it('refuses more than 100 conversations', async () => {
      const create = vi.fn();
      const send = await startApplication({ advisorConnection: connection, advisorConversation: { count: vi.fn().mockResolvedValue(100), create } });
      const response = await send('POST', '/conversations', { provider: 'OPENAI', title: 'Title' });
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({ code: 'HISTORY_LIMIT', message: 'Delete an older conversation before creating another' });
      expect(create).not.toHaveBeenCalled();
    });
  });

  describe('GET /conversations/:conversationId', () => {
    it('returns turns oldest first and reports stale pending turns as failed', async () => {
      const findFirst = vi.fn().mockResolvedValue({ id: 'conversation', turns: [
        { id: 'stale', status: 'PENDING', createdAt: new Date(Date.now() - 600_000) },
        { id: 'fresh', status: 'PENDING', createdAt: new Date() },
      ] });
      const send = await startApplication({ advisorConversation: { findFirst } });
      const response = await send('GET', '/conversations/conversation');
      expect(response.json().turns.map((turn: { status: string }) => turn.status)).toEqual(['FAILED', 'PENDING']);
      expect(findFirst).toHaveBeenCalledWith({ where: { id: 'conversation', membershipId: 'membership', environment: 'TEST', expiresAt: { gt: expect.any(Date) } },
        select: { ...summarySelect, turns: { orderBy: { createdAt: 'asc' }, take: 100,
          select: { id: true, question: true, status: true, answer: true, replyToTurnId: true, createdAt: true } } } });
    });
  });

  describe('DELETE /conversations/:conversationId', () => {
    it('deletes only within the membership and environment', async () => {
      const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
      const send = await startApplication({ advisorConversation: { deleteMany } });
      expect((await send('DELETE', '/conversations/conversation')).json()).toEqual({ deleted: true });
      expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'conversation', membershipId: 'membership', environment: 'TEST' } });
    });
  });

  describe('POST /conversations/:conversationId/messages', () => {
    const message = { requestId, question: 'Question', scope };
    const conversation = { id: 'conversation', provider: 'OPENAI', model: 'configured-model' };
    const path = '/conversations/conversation/messages';

    it('hides a conversation outside the membership and environment', async () => {
      const findFirst = vi.fn().mockResolvedValue(null);
      const send = await startApplication({ advisorConversation: { findFirst } });
      const response = await send('POST', path, message);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ code: 'CONVERSATION_NOT_FOUND', message: 'Conversation not found' });
      expect(findFirst).toHaveBeenCalledWith({ where: { id: 'conversation', membershipId: 'membership', environment: 'TEST', expiresAt: { gt: expect.any(Date) } } });
    });

    it('locks the membership, expires stale turns, creates and claims the turn, and marks it failed when generation fails', async () => {
      const lock = vi.fn().mockResolvedValue([]);
      const advisorTurn = { findUnique: vi.fn().mockResolvedValue(null), updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        count: vi.fn().mockResolvedValue(0), create: vi.fn().mockResolvedValue({ id: 'turn', status: 'PENDING', createdAt: new Date(), answer: null }) };
      const updateMany = vi.fn().mockResolvedValue({ count: 1 });
      const send = await startApplication({ advisorConversation: { findFirst: vi.fn().mockResolvedValue(conversation) },
        advisorTurn: { updateMany }, $transaction: transactionRunner({ $queryRaw: lock, advisorTurn }) });
      answerAdvisorQuestion.mockRejectedValue(new Error('failure'));
      expect((await send('POST', path, message)).body).toContain('event: error');
      expect(lock.mock.calls[0]).toEqual([['SELECT "id" FROM "CompanyMembership" WHERE "id" = ', ' FOR UPDATE'], 'membership']);
      expect(advisorTurn.findUnique).toHaveBeenCalledWith({ where: { conversationId_requestId: { conversationId: 'conversation', requestId } } });
      const memberScope = { conversation: { membershipId: 'membership' } };
      expect(advisorTurn.updateMany).toHaveBeenCalledWith({ where: { ...memberScope, status: 'PENDING', createdAt: { lt: expect.any(Date) } },
        data: { status: 'FAILED', finishedAt: expect.any(Date) } });
      expect(advisorTurn.count.mock.calls).toEqual([
        [{ where: { ...memberScope, status: 'PENDING' } }],
        [{ where: { ...memberScope, createdAt: { gt: expect.any(Date) } } }],
        [{ where: { conversationId: 'conversation' } }],
      ]);
      expect(advisorTurn.create).toHaveBeenCalledWith({ data: { conversationId: 'conversation', requestId, question: 'Question', scope, replyToTurnId: null } });
      expect(updateMany.mock.calls).toEqual([
        [{ where: { id: 'turn', status: 'PENDING', startedAt: null }, data: { startedAt: expect.any(Date) } }],
        [{ where: { id: 'turn', status: 'PENDING' }, data: { status: 'FAILED', finishedAt: expect.any(Date) } }],
      ]);
    });

    it('limits the request rate', async () => {
      const advisorTurn = { findUnique: vi.fn().mockResolvedValue(null), updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        count: vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(6).mockResolvedValueOnce(0), create: vi.fn() };
      const send = await startApplication({ advisorConversation: { findFirst: vi.fn().mockResolvedValue(conversation) },
        $transaction: transactionRunner({ $queryRaw: vi.fn(), advisorTurn }) });
      const response = await send('POST', path, message);
      expect(response.statusCode).toBe(429);
      expect(response.json()).toEqual({ code: 'RATE_LIMITED', message: 'Conversation or request limit reached' });
      expect(advisorTurn.create).not.toHaveBeenCalled();
    });

    it('fails a stale pending duplicate instead of generating again', async () => {
      const stored = { id: 'turn', question: 'Question', scope, replyToTurnId: null, status: 'PENDING', createdAt: new Date(Date.now() - 600_000) };
      const update = vi.fn().mockResolvedValue({ ...stored, status: 'FAILED', answer: null });
      const send = await startApplication({ advisorConversation: { findFirst: vi.fn().mockResolvedValue(conversation) },
        $transaction: transactionRunner({ $queryRaw: vi.fn(), advisorTurn: { findUnique: vi.fn().mockResolvedValue(stored), update } }) });
      expect((await send('POST', path, message)).json()).toEqual({ status: 'FAILED', answer: null });
      expect(update).toHaveBeenCalledWith({ where: { id: 'turn' }, data: { status: 'FAILED', finishedAt: expect.any(Date) } });
      expect(answerAdvisorQuestion).not.toHaveBeenCalled();
    });

    it('refuses a pending turn another request already claimed', async () => {
      const stored = { id: 'turn', question: 'Question', scope, replyToTurnId: null, status: 'PENDING', createdAt: new Date() };
      const send = await startApplication({ advisorConversation: { findFirst: vi.fn().mockResolvedValue(conversation) },
        advisorTurn: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
        $transaction: transactionRunner({ $queryRaw: vi.fn(), advisorTurn: { findUnique: vi.fn().mockResolvedValue(stored) } }) });
      const response = await send('POST', path, message);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({ code: 'REQUEST_IN_PROGRESS', message: 'This request is already running' });
      expect(answerAdvisorQuestion).not.toHaveBeenCalled();
    });
  });
});
