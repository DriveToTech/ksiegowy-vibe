import type { KsefEnvironment, Prisma, PrismaClient } from '@prisma/client';
import { encrypt } from '@ksiegowy/shared-utils';
import type { CompanyKsefSettings } from '@ksiegowy/types';
import { CompanyDomainError } from '../lib/company-domain-error.js';
import { KSEF_ENVIRONMENTS } from '../lib/ksef-environment.js';

interface KsefTokenInput {
  companyId: string;
  environment: KsefEnvironment;
  ksefToken: string;
  encryptionKey: string;
}

export class CompanyKsefSettingsService {
  public constructor(private readonly prisma: PrismaClient) {}

  /** The default KSeF environment and per-environment token presence. Token values are never returned. */
  public async getSettings(companyId: string): Promise<CompanyKsefSettings> {
    const [company, credentials] = await Promise.all([
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { ksefEnv: true }
      }),
      this.prisma.companyKsefCredential.findMany({
        where: { companyId },
        select: { environment: true }
      })
    ]);

    if (!company) {
      throw new CompanyDomainError(404, 'Company not found');
    }

    const environmentsWithToken = new Set(credentials.map((credential) => credential.environment));

    return {
      defaultEnvironment: company.ksefEnv,
      credentials: KSEF_ENVIRONMENTS.map((environment) => ({
        environment,
        hasToken: environmentsWithToken.has(environment)
      }))
    };
  }

  /** Saves the token of one environment; the company copy changes only when that environment is the default. */
  public async saveToken({ companyId, environment, ksefToken, encryptionKey }: KsefTokenInput): Promise<void> {
    const { enc, iv } = encrypt(ksefToken, encryptionKey);

    await this.prisma.$transaction(async (transactionClient: Prisma.TransactionClient) => {
      await transactionClient.companyKsefCredential.upsert({
        where: { companyId_environment: { companyId, environment } },
        create: { companyId, environment, tokenEnc: enc, tokenIv: iv },
        update: { tokenEnc: enc, tokenIv: iv }
      });

      const company = await transactionClient.company.findUnique({
        where: { id: companyId },
        select: { ksefEnv: true }
      });

      if (!company) {
        throw new CompanyDomainError(404, 'Company not found');
      }

      if (company.ksefEnv === environment) {
        await transactionClient.company.update({
          where: { id: companyId },
          data: { ksefTokenEnc: enc, ksefTokenIv: iv }
        });
      }

      await transactionClient.ksefSession.deleteMany({ where: { companyId, environment } });
    });
  }

  /** Saves the token of one environment and makes that environment the company default. */
  public async saveTokenAsDefault({ companyId, environment, ksefToken, encryptionKey }: KsefTokenInput): Promise<void> {
    const { enc, iv } = encrypt(ksefToken, encryptionKey);

    await this.prisma.$transaction(async (transactionClient: Prisma.TransactionClient) => {
      await transactionClient.companyKsefCredential.upsert({
        where: { companyId_environment: { companyId, environment } },
        create: {
          companyId,
          environment,
          tokenEnc: enc,
          tokenIv: iv,
        },
        update: { tokenEnc: enc, tokenIv: iv }
      });

      await transactionClient.company.update({
        where: { id: companyId },
        data: { ksefTokenEnc: enc, ksefTokenIv: iv, ksefEnv: environment }
      });

      await transactionClient.ksefSession.deleteMany({
        where: { companyId, environment }
      });
    });
  }

  /** Changes the default environment without overwriting the credentials of other environments. */
  public async setDefaultEnvironment(companyId: string, defaultEnvironment: KsefEnvironment): Promise<void> {
    const credential = await this.prisma.companyKsefCredential.findUnique({
      where: { companyId_environment: { companyId, environment: defaultEnvironment } },
      select: { tokenEnc: true, tokenIv: true }
    });

    const updatedCompany = await this.prisma.company.update({
      where: { id: companyId },
      data: {
        ksefEnv: defaultEnvironment,
        ksefTokenEnc: credential?.tokenEnc ?? null,
        ksefTokenIv: credential?.tokenIv ?? null,
      }
    });

    if (!updatedCompany) {
      throw new CompanyDomainError(404, 'Company not found');
    }
  }
}
