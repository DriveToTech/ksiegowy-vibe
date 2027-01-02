import type { PrismaClient } from '@prisma/client';
import { encrypt } from '@ksiegowy/shared-utils';
import type { AdvisorProvider } from '@ksiegowy/types';
import { AdvisorError } from './advisor-contract.js';
import { requireOllamaEndpoint } from './advisor-provider.js';

/** The encrypted credential is read only to report its presence and never leaves this function. */
export async function listAdvisorConnections(database: PrismaClient, membershipId: string) {
  const connections = await database.advisorConnection.findMany({ where: { membershipId }, select: { provider: true, model: true, credentialEncrypted: true, testedAt: true } });
  return connections.map((connection) => ({ provider: connection.provider, model: connection.model,
    hasCredential: Boolean(connection.credentialEncrypted), testedAt: connection.testedAt?.toISOString() ?? null }));
}

export async function saveAdvisorPolicy(database: PrismaClient, companyId: string, policy: {
  enabled: boolean; allowedProviders: AdvisorProvider[]; allowedConnectors: ('CHATGPT' | 'CLAUDE')[]; retentionDays: number;
}) {
  // Apply shorter retention to existing history too; extensions never restore deleted data.
  await database.$transaction([
    database.companyAdvisorPolicy.upsert({ where: { companyId }, create: { companyId, ...policy }, update: policy }),
    database.$executeRaw`UPDATE "AdvisorConversation" AS conversation
      SET "expiresAt" = LEAST(conversation."expiresAt", conversation."createdAt" + ${policy.retentionDays} * INTERVAL '1 day')
      FROM "CompanyMembership" AS membership
      WHERE conversation."membershipId" = membership."id" AND membership."companyId" = ${companyId}`,
  ]);
}

export async function saveAdvisorConnection(database: PrismaClient, membershipId: string, provider: AdvisorProvider, connection: { model: string; credential?: string | undefined }) {
  const identifier = { membershipId_provider: { membershipId, provider } };
  const existing = await database.advisorConnection.findUnique({ where: identifier });
  if (provider !== 'OLLAMA' && !connection.credential && !existing?.credentialEncrypted) throw new AdvisorError(400, 'CREDENTIAL_REQUIRED', 'API credential is required');
  if (provider === 'OLLAMA') requireOllamaEndpoint();
  const encrypted = connection.credential ? encrypt(connection.credential, process.env['ENCRYPTION_KEY'] ?? '') : null;
  const data = { model: connection.model, testedAt: null,
    ...(encrypted ? { credentialEncrypted: encrypted.enc, credentialNonce: encrypted.iv } : {}) };
  await database.advisorConnection.upsert({ where: identifier, create: { membershipId, provider, ...data }, update: data });
}

export function deleteAdvisorConnection(database: PrismaClient, membershipId: string, provider: AdvisorProvider) {
  return database.advisorConnection.deleteMany({ where: { membershipId, provider } });
}

/** Stamps the test time only if the model and credential are still the tested ones. */
export function markAdvisorConnectionTested(database: PrismaClient, connection: { id: string; model: string; credentialEncrypted: string | null }, testedAt: Date) {
  return database.advisorConnection.updateMany({ where: { id: connection.id, model: connection.model, credentialEncrypted: connection.credentialEncrypted }, data: { testedAt } });
}
