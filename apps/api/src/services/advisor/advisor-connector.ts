import { jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import type { PrismaClient, AdvisorConnectorClient, KsefEnvironment } from '@prisma/client';
import { advisorGrantRetentionDays, AdvisorError } from './advisor-contract.js';

const secureAddress = z.url().refine((value) => {
  const address = new URL(value);
  return address.protocol === 'https:' && !address.username && !address.password && !address.search && !address.hash;
});

export function advisorConnectorConfiguration() {
  if (!process.env['ADVISOR_MCP_PUBLIC_URL']) return null;
  const resource = secureAddress.parse(process.env['ADVISOR_MCP_PUBLIC_URL']);
  if (!resource.endsWith('/advisor/mcp')) throw new Error('ADVISOR_MCP_PUBLIC_URL must end with /advisor/mcp');
  const issuer = secureAddress.parse(process.env['ADVISOR_OAUTH_ISSUER']);
  const keySet = secureAddress.parse(process.env['ADVISOR_OAUTH_JWKS_URL']);
  const clients: Partial<Record<AdvisorConnectorClient, string>> = {};
  for (const client of ['CHATGPT', 'CLAUDE'] as const) {
    const identifier = process.env[`ADVISOR_OAUTH_${client}_CLIENT_ID`];
    if (identifier) clients[client] = z.string().trim().min(1).max(200).parse(identifier);
  }
  if (clients.CHATGPT && clients.CHATGPT === clients.CLAUDE) throw new Error('Advisor OAuth clients must have distinct identifiers');
  return { resource, issuer, keySet, clients, metadata: `${resource.slice(0, -'/advisor/mcp'.length)}/.well-known/oauth-protected-resource/advisor/mcp` };
}

export async function verifyAdvisorConnectorToken(token: string, configuration: NonNullable<ReturnType<typeof advisorConnectorConfiguration>>, keys: JWTVerifyGetKey) {
  const { payload } = await jwtVerify(token, keys, { issuer: configuration.issuer, audience: configuration.resource,
    algorithms: ['RS256', 'ES256'], requiredClaims: ['sub', 'iat', 'exp', 'scope', 'ksiegowy_user_id'], maxTokenAge: '15m', clockTolerance: 5 });
  // This mapping is provisioned by the issuer administrator, never a user-editable profile claim.
  const claims = z.object({ sub: z.string().min(1), ksiegowy_user_id: z.string().min(1).max(200), scope: z.string(),
    azp: z.string().optional(), client_id: z.string().optional() }).parse(payload);
  if (!claims.scope.split(' ').includes('advisor:read')) throw new AdvisorError(403, 'INSUFFICIENT_SCOPE', 'Read-only advisor scope is required');
  if (claims.azp && claims.client_id && claims.azp !== claims.client_id) throw new AdvisorError(403, 'ACCESS_DENIED', 'OAuth client claims disagree');
  const identifier = claims.client_id ?? claims.azp;
  const client = (Object.keys(configuration.clients) as AdvisorConnectorClient[]).find((candidate) => configuration.clients[candidate] === identifier);
  if (!client || !identifier) throw new AdvisorError(403, 'ACCESS_DENIED', 'OAuth client is not allowed');
  return { userId: claims.ksiegowy_user_id, client, clientIdentifier: identifier, issuer: configuration.issuer };
}

export async function requireAdvisorConnectorGrant(database: PrismaClient, identity: Awaited<ReturnType<typeof verifyAdvisorConnectorToken>>, companyId: string, environment: KsefEnvironment) {
  if (process.env['ADVISOR_ENABLED'] !== 'true') throw new AdvisorError(503, 'ADVISOR_DISABLED', 'Advisor is disabled');
  const grant = await database.advisorConnectorGrant.findFirst({ where: { environment, client: identity.client,
    issuer: identity.issuer, clientIdentifier: identity.clientIdentifier, revokedAt: null, expiresAt: { gt: new Date() },
    membership: { companyId, userId: identity.userId, company: { advisorPolicy: { enabled: true, allowedConnectors: { has: identity.client } } } } },
    select: { id: true } });
  if (!grant) throw new AdvisorError(403, 'CONNECTOR_CONSENT_REQUIRED', 'An active company and environment grant is required');
  return grant.id;
}

export const advisorConnectorCallsPerMinute = 60;

// ponytail: per-process fixed window, multi-instance deployments need a shared store (for example Redis).
const connectorCallWindows = new Map<string, { startedAt: number; count: number }>();

/** Returns 0 when the call is allowed, otherwise the number of seconds until the grant window resets. */
export function reserveAdvisorConnectorCall(grantId: string, now = Date.now()) {
  for (const [key, window] of connectorCallWindows) if (now - window.startedAt >= 60_000) connectorCallWindows.delete(key);
  const window = connectorCallWindows.get(grantId) ?? { startedAt: now, count: 0 };
  connectorCallWindows.set(grantId, window);
  if (window.count >= advisorConnectorCallsPerMinute) return Math.ceil((window.startedAt + 60_000 - now) / 1000);
  window.count += 1;
  return 0;
}

interface GrantOwner { membershipId: string; environment: KsefEnvironment }

/** Revoked and expired grants stay visible until the retention window ends; cleanup deletes them afterwards. */
export async function listAdvisorConnectorGrants(database: PrismaClient, membershipId: string, configuration: ReturnType<typeof advisorConnectorConfiguration>) {
  const now = new Date();
  const retentionStart = new Date(now.getTime() - advisorGrantRetentionDays * 86_400_000);
  const grants = await database.advisorConnectorGrant.findMany({ where: { membershipId, issuer: configuration?.issuer ?? '',
    AND: [
      { OR: Object.entries(configuration?.clients ?? {}).map(([client, clientIdentifier]) => ({ client: z.enum(['CHATGPT', 'CLAUDE']).parse(client), clientIdentifier })) },
      { OR: [{ revokedAt: null, expiresAt: { gt: retentionStart } }, { revokedAt: { gt: retentionStart } }] },
    ] },
    select: { client: true, environment: true, expiresAt: true, lastUsedAt: true, revokedAt: true } });
  return grants.map((grant) => ({ client: grant.client, environment: grant.environment, expiresAt: grant.expiresAt, lastUsedAt: grant.lastUsedAt, revokedAt: grant.revokedAt,
    status: grant.revokedAt ? 'REVOKED' : grant.expiresAt <= now ? 'EXPIRED' : grant.lastUsedAt ? 'ACTIVE' : 'WAITING' }));
}

export async function saveAdvisorConnectorGrant(database: PrismaClient, owner: GrantOwner, client: AdvisorConnectorClient,
  grant: { issuer: string; clientIdentifier: string; days: number }) {
  const data = { issuer: grant.issuer, clientIdentifier: grant.clientIdentifier, expiresAt: new Date(Date.now() + grant.days * 86_400_000), lastUsedAt: null, revokedAt: null };
  const identifier = { membershipId_environment_client: { membershipId: owner.membershipId, environment: owner.environment, client } };
  const existing = await database.advisorConnectorGrant.findUnique({ where: identifier, select: { id: true } });
  await database.advisorConnectorGrant.upsert({ where: identifier, create: { membershipId: owner.membershipId, environment: owner.environment, client, ...data }, update: data });
  return { regranted: Boolean(existing), expiresAt: data.expiresAt };
}

export function revokeAdvisorConnectorGrant(database: PrismaClient, owner: GrantOwner, client: AdvisorConnectorClient) {
  return database.advisorConnectorGrant.updateMany({ where: { membershipId: owner.membershipId, environment: owner.environment, client, revokedAt: null }, data: { revokedAt: new Date() } });
}

/** Records use at most once per minute and never resurrects a revoked or expired grant. */
export function recordAdvisorConnectorUse(database: PrismaClient, grantId: string) {
  const now = new Date();
  return database.advisorConnectorGrant.updateMany({ where: { id: grantId, revokedAt: null, expiresAt: { gt: now },
    OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(now.getTime() - 60_000) } }] }, data: { lastUsedAt: now } });
}
