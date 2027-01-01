import type { PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { CompanyService } from './company.service.js';

const buildService = (company: object) => new CompanyService({ company } as unknown as PrismaClient, {} as unknown as FastifyBaseLogger);

describe('CompanyService', () => {
  describe('getCompany()', () => {
    it('throws 404 for a missing company', async () => {
      const service = buildService({ findUnique: vi.fn(async () => null) });

      await expect(service.getCompany('company-1')).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('createCompany()', () => {
    it('does not create a company with a taken NIP', async () => {
      const create = vi.fn();
      const service = buildService({ findUnique: vi.fn(async () => ({ id: 'company-1' })), create });

      await expect(service.createCompany('user-1', { name: 'Example', nip: '5252248481', addressLine1: 'Main 1' }))
        .rejects.toMatchObject({ statusCode: 409 });
      expect(create).not.toHaveBeenCalled();
    });
  });

  describe('updateCompany()', () => {
    it.each([{}, { invoiceNumberPattern: 'FV' }])('does not write %o', async (body) => {
      const update = vi.fn();

      await expect(buildService({ update }).updateCompany('company-1', body)).rejects.toMatchObject({ statusCode: 400 });
      expect(update).not.toHaveBeenCalled();
    });
  });
});
