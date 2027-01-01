import type { KsefEnvironment, PrismaClient } from '@prisma/client';
import { createKsefClient } from '@ksiegowy/ksef-client';
import { decrypt, encrypt } from '@ksiegowy/shared-utils';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';

const SESSION_TTL_BUFFER_MS = 5 * 60 * 1000; // 5 minutes

export const toKsefClientEnvironment = (
  companyKsefEnvironment: KsefEnvironment
): 'test' | 'production' => {
  return companyKsefEnvironment === 'PRODUCTION' ? 'production' : 'test';
};

export const loadCompanyKsefAuthConfiguration = async (
  prisma: PrismaClient,
  companyId: string,
  encryptionKey: string,
  selectedEnvironment: KsefEnvironment,
): Promise<{
  nip: string;
  selectedEnvironment: KsefEnvironment;
  ksefToken: string;
}> => {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: {
      nip: true,
      ksefEnv: true,
      ksefTokenEnc: true,
      ksefTokenIv: true,
      ksefCredentials: {
        where: { environment: selectedEnvironment },
        select: { tokenEnc: true, tokenIv: true },
      },
    },
  });

  if (!company) {
    throw new Error(`Company ${companyId} not found`);
  }

  const selectedCredential = company.ksefCredentials[0] ?? null;
  const selectedEnvironmentToken = selectedCredential
    ? decrypt(selectedCredential.tokenEnc, selectedCredential.tokenIv, encryptionKey)
    : null;
  const legacyToken = company.ksefEnv === selectedEnvironment && company.ksefTokenEnc && company.ksefTokenIv
    ? decrypt(company.ksefTokenEnc, company.ksefTokenIv, encryptionKey)
    : null;
  const environmentVariableToken = selectedEnvironment === 'TEST'
    ? process.env['KSEF_AUTH_TOKEN'] ?? null
    : null;
  const ksefToken = selectedEnvironmentToken ?? legacyToken ?? environmentVariableToken;

  if (!ksefToken) {
    throw new InvoiceDomainError('KSEF_TOKEN_MISSING', `Company ${companyId} has no KSeF token configured for ${selectedEnvironment}`);
  }

  return {
    nip: company.nip,
    selectedEnvironment,
    ksefToken,
  };
};

/**
 * Returns a valid KSeF access token for the company.
 * The KsefSession table stores the encrypted refreshToken (v2).
 * - If a valid unexpired refreshToken exists, uses it to get a fresh accessToken.
 * - Otherwise, does a full re-authentication.
 */
export const getOrCreateKsefSession = async (
  prisma: PrismaClient,
  companyId: string,
  encryptionKey: string,
  selectedEnvironment: KsefEnvironment,
): Promise<string> => {
  const existing = await prisma.ksefSession.findUnique({
    where: {
      companyId_environment: {
        companyId,
        environment: selectedEnvironment,
      },
    },
  });

  if (existing) {
    const expiresWithBuffer = new Date(existing.expiresAt.getTime() - SESSION_TTL_BUFFER_MS);
    if (expiresWithBuffer > new Date()) {
      const refreshToken = decrypt(existing.tokenEnc, existing.tokenIv, encryptionKey);
      await prisma.ksefSession.update({
        where: {
          companyId_environment: {
            companyId,
            environment: selectedEnvironment,
          },
        },
        data: { lastUsedAt: new Date() }
      });

      const environment = toKsefClientEnvironment(selectedEnvironment);
      const client = createKsefClient({ environment });
      return client.refreshAuthSession(refreshToken);
    }
  }

  return initKsefSession(prisma, companyId, encryptionKey, selectedEnvironment);
};

/**
 * Performs full KSeF authentication using the company's encrypted API token.
 * Stores the refreshToken (encrypted) in the DB with its expiry.
 * Returns the accessToken for immediate use.
 */
export const initKsefSession = async (
  prisma: PrismaClient,
  companyId: string,
  encryptionKey: string,
  selectedEnvironment: KsefEnvironment,
): Promise<string> => {
  const companyKsefAuthConfiguration = await loadCompanyKsefAuthConfiguration(
    prisma,
    companyId,
    encryptionKey,
    selectedEnvironment,
  );
  const environment = toKsefClientEnvironment(companyKsefAuthConfiguration.selectedEnvironment);

  const client = createKsefClient({ environment });
  const authResult = await client.initAuthSession({
    ksefToken: companyKsefAuthConfiguration.ksefToken,
    nip: companyKsefAuthConfiguration.nip,
  });

  const refreshTokenExpiry = new Date(authResult.refreshTokenValidUntil);
  const { enc, iv } = encrypt(authResult.refreshToken, encryptionKey);

  await prisma.ksefSession.upsert({
    where: {
      companyId_environment: {
        companyId,
        environment: companyKsefAuthConfiguration.selectedEnvironment,
      },
    },
    create: {
      companyId,
      environment: companyKsefAuthConfiguration.selectedEnvironment,
      tokenEnc: enc,
      tokenIv: iv,
      expiresAt: refreshTokenExpiry,
      lastUsedAt: new Date()
    },
    update: { tokenEnc: enc, tokenIv: iv, expiresAt: refreshTokenExpiry, lastUsedAt: new Date() }
  });

  return authResult.accessToken;
};
