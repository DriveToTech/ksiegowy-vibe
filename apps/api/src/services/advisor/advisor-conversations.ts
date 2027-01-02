import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import { advisorAnswerTimeoutSeconds, type AdvisorProvider, type AdvisorScope } from '@ksiegowy/types';
import { AdvisorError, advisorScopeSchema } from './advisor-contract.js';
import { requireAdvisorReplyTarget } from './advisor.service.js';

// Generation aborts at the answer timeout; a turn still PENDING a minute later has lost its worker.
const stalePendingTurnMilliseconds = (advisorAnswerTimeoutSeconds + 60) * 1000;

export function isAdvisorTurnStale(turn: { createdAt: Date }) {
  return turn.createdAt.getTime() < Date.now() - stalePendingTurnMilliseconds;
}

const conversationSummary = { id: true, title: true, provider: true, model: true, createdAt: true } as const;

interface ConversationOwner { membershipId: string; environment: KsefEnvironment }

export function listAdvisorConversations(database: PrismaClient, owner: ConversationOwner) {
  return database.advisorConversation.findMany({ where: { membershipId: owner.membershipId, environment: owner.environment, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' }, take: 50, select: conversationSummary });
}

export async function createAdvisorConversation(database: PrismaClient, conversation: ConversationOwner & {
  provider: AdvisorProvider; model: string; title: string; retentionDays: number;
}) {
  const { retentionDays, ...data } = conversation;
  const count = await database.advisorConversation.count({ where: { membershipId: conversation.membershipId } });
  if (count >= 100) throw new AdvisorError(409, 'HISTORY_LIMIT', 'Delete an older conversation before creating another');
  return database.advisorConversation.create({ data: { ...data, expiresAt: new Date(Date.now() + retentionDays * 86_400_000) }, select: conversationSummary });
}

export async function requireAdvisorConversation(database: PrismaClient, owner: ConversationOwner, conversationId: string) {
  const conversation = await database.advisorConversation.findFirst({ where: { id: conversationId, membershipId: owner.membershipId, environment: owner.environment, expiresAt: { gt: new Date() } } });
  if (!conversation) throw new AdvisorError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
  return conversation;
}

export async function readAdvisorConversationHistory(database: PrismaClient, owner: ConversationOwner, conversationId: string) {
  const conversation = await database.advisorConversation.findFirst({ where: { id: conversationId, membershipId: owner.membershipId, environment: owner.environment, expiresAt: { gt: new Date() } },
    select: { ...conversationSummary,
      turns: { orderBy: { createdAt: 'asc' }, take: 100, select: { id: true, question: true, status: true, answer: true, replyToTurnId: true, createdAt: true } } } });
  if (!conversation) throw new AdvisorError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
  return { ...conversation, turns: conversation.turns.map((turn) => ({ ...turn,
    status: turn.status === 'PENDING' && isAdvisorTurnStale(turn) ? 'FAILED' : turn.status })) };
}

export function deleteAdvisorConversation(database: PrismaClient, owner: ConversationOwner, conversationId: string) {
  return database.advisorConversation.deleteMany({ where: { id: conversationId, membershipId: owner.membershipId, environment: owner.environment } });
}

/** Returns the turn already stored for the request identifier, or creates a pending one within the rate limits. */
export function openAdvisorTurn(database: PrismaClient, request: {
  membershipId: string; conversationId: string; requestId: string; question: string; scope: AdvisorScope; replyToTurnId?: string | undefined;
}) {
  const { membershipId, conversationId, requestId, question, scope, replyToTurnId } = request;
  return database.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT "id" FROM "CompanyMembership" WHERE "id" = ${membershipId} FOR UPDATE`;
    const existing = await transaction.advisorTurn.findUnique({ where: { conversationId_requestId: { conversationId, requestId } } });
    if (existing) {
      const storedScope = advisorScopeSchema.parse(existing.scope);
      if (existing.question !== question || Object.entries(scope).some(([key, value]) => storedScope[key as keyof typeof storedScope] !== value)
        || Object.keys(storedScope).length !== Object.keys(scope).length
        || (existing.replyToTurnId ?? undefined) !== replyToTurnId) throw new AdvisorError(409, 'REQUEST_CONFLICT', 'Request identifier was already used for different input');
      if (existing.status === 'PENDING' && isAdvisorTurnStale(existing)) {
        return transaction.advisorTurn.update({ where: { id: existing.id }, data: { status: 'FAILED', finishedAt: new Date() } });
      }
      return existing;
    }
    if (replyToTurnId) await requireAdvisorReplyTarget(transaction, conversationId, replyToTurnId);
    const memberScope = { conversation: { membershipId } };
    await transaction.advisorTurn.updateMany({ where: { ...memberScope, status: 'PENDING', createdAt: { lt: new Date(Date.now() - stalePendingTurnMilliseconds) } }, data: { status: 'FAILED', finishedAt: new Date() } });
    const pending = await transaction.advisorTurn.count({ where: { ...memberScope, status: 'PENDING' } });
    const recent = await transaction.advisorTurn.count({ where: { ...memberScope, createdAt: { gt: new Date(Date.now() - 60_000) } } });
    const count = await transaction.advisorTurn.count({ where: { conversationId } });
    if (pending || recent >= 6 || count >= 100) throw new AdvisorError(429, 'RATE_LIMITED', 'Conversation or request limit reached');
    return transaction.advisorTurn.create({ data: { conversationId, requestId, question, scope: { ...scope }, replyToTurnId: replyToTurnId ?? null } });
  });
}

/** Atomically claims a pending turn so concurrent retries cannot call the provider twice. */
export async function claimAdvisorTurn(database: PrismaClient, turnId: string) {
  const generationClaim = await database.advisorTurn.updateMany({ where: { id: turnId, status: 'PENDING', startedAt: null }, data: { startedAt: new Date() } });
  if (!generationClaim.count) throw new AdvisorError(409, 'REQUEST_IN_PROGRESS', 'This request is already running');
}

export function finishUnansweredAdvisorTurn(database: PrismaClient, turnId: string, status: 'CANCELLED' | 'FAILED') {
  return database.advisorTurn.updateMany({ where: { id: turnId, status: 'PENDING' }, data: { status, finishedAt: new Date() } });
}
