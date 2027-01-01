import type { FastifyPluginAsync } from 'fastify';
import type {
  ConfirmStatementImportBody,
  RecentStatementImportList,
  RecentStatementImportQuery,
  StatementImportReceipt,
  StatementPreview,
  StatementPreviewHeaders,
} from '@ksiegowy/types';
import {
  assertStatementSessionCapacity,
  confirmStatementFile,
  listRecentStatementImports,
  maximumStatementRows,
  previewStatementFile,
  statementAccount,
  StatementImportError
} from '@ksiegowy/household-service';
import type { AccessTokenPayload } from '../../lib/auth-config.js';
import { requireHouseholdMembership } from './household-membership-guard.js';
import { readStatementCsv, readStatementPdf, suggestStatementColumnMapping } from './statement-file.js';

// ── Schemas ──────────────────────────────────────────────────────────────────

const statementPreviewRowSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['index', 'date', 'amount', 'payee', 'bankDescription', 'status', 'issue', 'suggestedCategoryId', 'matchedCommitmentName', 'matchedCategoryId'],
  properties: {
    index: { type: 'integer' },
    date: { type: 'string' },
    amount: { type: 'string' },
    payee: { type: 'string' },
    bankDescription: { type: ['string', 'null'] },
    status: { type: 'string', enum: ['INVALID', 'ALREADY_IN_LEDGER', 'MATCHES_COMMITMENT', 'RULE', 'NEW', 'NEEDS_CATEGORY'] },
    // Deprecated: derived from status until the web client reads status.
    issue: { type: ['string', 'null'], enum: ['INVALID_ROW', 'POSSIBLE_DUPLICATE', null] },
    suggestedCategoryId: { type: ['string', 'null'] },
    matchedCommitmentName: { type: ['string', 'null'] },
    matchedCategoryId: { type: ['string', 'null'] }
  }
} as const;

// A single object with optional properties instead of oneOf: with oneOf, fast-json-stringify fails with a 500 on any
// undeclared field instead of removing it. The headers response and the rows response never share properties.
const statementPreviewResponseSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    headers: { type: 'array', items: { type: 'string' } },
    suggestedMapping: {
      type: 'object',
      additionalProperties: false,
      properties: {
        date: { type: 'integer' },
        amount: { type: 'integer' },
        payee: { type: 'integer' },
        description: { type: 'integer' },
        currency: { type: 'integer' }
      }
    },
    importId: { type: 'string' },
    currency: { type: 'string' },
    accountBalance: { type: 'string' },
    reconciliation: {
      type: ['object', 'null'],
      additionalProperties: false,
      properties: { openingBalance: { type: 'string' }, closingBalance: { type: 'string' } }
    },
    rows: { type: 'array', items: statementPreviewRowSchema }
  }
} as const;

const householdParamsSchema = {
  type: 'object',
  properties: { householdId: { type: 'string', minLength: 1 } },
  required: ['householdId']
} as const;

// ── Types ────────────────────────────────────────────────────────────────────

interface HouseholdParams { householdId: string }

// ── Plugin ───────────────────────────────────────────────────────────────────

export const statementImportsRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  const statementOperation = <Result>(operation: () => Promise<Result>) => operation().catch((error: unknown) => {
    // Prisma P2028 is a transaction timeout, P2025 a record that vanished meanwhile. Neither message reaches the client.
    const databaseCode = (error as { code?: unknown } | null)?.code;
    const mapped = error instanceof StatementImportError ? error
      : databaseCode === 'P2028' ? new StatementImportError('IMPORT_TIMEOUT', 503)
      : databaseCode === 'P2025' ? new StatementImportError('IMPORT_EXPIRED', 404)
      : null;
    if (!mapped) throw error;
    throw fastify.httpErrors.createError(mapped.statusCode, mapped.code, { code: mapped.code });
  });

  fastify.post<{ Params: HouseholdParams }>('/households/:householdId/statement-imports/preview', {
    onRequest: [fastify.authenticate],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { params: householdParamsSchema, response: { 200: statementPreviewResponseSchema } }
  }, async (request): Promise<StatementPreview | StatementPreviewHeaders> => statementOperation(async () => {
    const { householdId } = request.params;
    const { sub: userId } = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, householdId);
    const fields = new Map<string, string>();
    let file: Buffer | undefined;
    let fileName = '';
    for await (const part of request.parts({ limits: { files: 1, fields: 7, fileSize: 5 * 1024 * 1024, fieldSize: 100 } })) {
      if (part.type === 'file') {
        file = await part.toBuffer();
        fileName = part.filename.toLowerCase();
      } else if (typeof part.value === 'string' && !part.valueTruncated && !fields.has(part.fieldname)) {
        fields.set(part.fieldname, part.value);
      } else {
        throw new StatementImportError('INVALID_STATEMENT_REQUEST');
      }
    }
    const accountId = fields.get('accountId');
    if (!file?.length || !accountId) throw new StatementImportError('INVALID_STATEMENT_REQUEST');
    const scope = { householdId, accountId, userId };
    const database = fastify.householdDatabase;
    await statementAccount(database, householdId, userId, accountId);
    await assertStatementSessionCapacity(database, userId, accountId);
    if (fileName.endsWith('.pdf')) return previewStatementFile(database, scope, await readStatementPdf(file));
    if (!fileName.endsWith('.csv')) throw new StatementImportError('UNSUPPORTED_STATEMENT_TYPE');
    const { headers, rows } = readStatementCsv(file, fields.get('separator') ?? ',');
    if (rows.length > maximumStatementRows) throw new StatementImportError('STATEMENT_ROW_COUNT');
    if (!fields.has('date')) return { headers, suggestedMapping: suggestStatementColumnMapping(headers) };
    const indices = ['date', 'amount', 'payee', 'description', 'currency'].map((field) => {
      const value = fields.get(field);
      if (value === undefined && field === 'description') return -1;
      if (value === undefined && field === 'currency') {
        return headers.findIndex((header) => /^(?:waluta|currency)$/i.test(header.trim()));
      }
      if (!value || !/^\d+$/.test(value) || Number(value) >= headers.length) {
        throw new StatementImportError('INVALID_COLUMN_MAPPING');
      }
      return Number(value);
    });
    const mappedColumns = indices.filter((index) => index >= 0);
    if (new Set(mappedColumns).size !== mappedColumns.length) throw new StatementImportError('INVALID_COLUMN_MAPPING');
    const statementRows = rows.filter((row) => row.some((value) => value.trim()));
    const currencyColumn = indices[4]!;
    const currencies = new Set(currencyColumn >= 0
      ? statementRows.map((row) => row[currencyColumn]?.trim().toUpperCase() ?? '')
      : []);
    const [sourceCurrency] = currencies;
    if (currencies.size > 1 || (currencyColumn >= 0 && !/^[A-Z]{3}$/.test(sourceCurrency ?? ''))) {
      throw new StatementImportError('CURRENCY_MISMATCH');
    }
    return previewStatementFile(database, scope, {
      ...(sourceCurrency && { currency: sourceCurrency }),
      rows: statementRows.map((row) => ({
        date: row[indices[0]!] ?? '',
        amount: row[indices[1]!] ?? '',
        payee: row[indices[2]!] ?? '',
        bankDescription: row[indices[3]!] ?? null
      }))
    });
  }));

  fastify.get<{ Params: HouseholdParams; Querystring: RecentStatementImportQuery }>('/households/:householdId/statement-imports', {
    onRequest: [fastify.authenticate],
    schema: {
      params: householdParamsSchema,
      querystring: {
        type: 'object',
        additionalProperties: false,
        properties: { limit: { type: 'integer', minimum: 1, maximum: 20, default: 5 } }
      },
      response: {
        200: {
          type: 'object',
          additionalProperties: false,
          required: ['data'],
          properties: {
            data: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  importId: { type: 'string' },
                  accountId: { type: 'string' },
                  confirmedAt: { type: 'string' },
                  periodStart: { type: 'string' },
                  periodEnd: { type: 'string' },
                  rowCount: { type: 'integer' },
                  createdCount: { type: 'integer' },
                  linkedCount: { type: 'integer' },
                  uncategorizedCount: { type: 'integer' }
                }
              }
            }
          }
        }
      }
    }
  }, async (request): Promise<RecentStatementImportList> => {
    const { householdId } = request.params;
    const { sub: userId } = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, householdId);
    return { data: await listRecentStatementImports(fastify.householdDatabase, householdId, userId, request.query.limit) };
  });

  fastify.post<{
    Params: HouseholdParams;
    Body: ConfirmStatementImportBody;
  }>('/households/:householdId/statement-imports/confirm', {
    onRequest: [fastify.authenticate],
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: {
      params: householdParamsSchema,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['importId', 'selection'],
        properties: {
          importId: { type: 'string', format: 'uuid' },
          selection: { type: 'array', minItems: 1, maxItems: maximumStatementRows, items: { type: 'integer', minimum: 0 } },
          assignments: {
            type: 'array',
            maxItems: maximumStatementRows,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['index', 'categoryId'],
              properties: {
                index: { type: 'integer', minimum: 0 },
                categoryId: { type: ['string', 'null'], minLength: 1, maxLength: 64 }
              }
            }
          }
        }
      },
      response: {
        200: {
          type: 'object',
          additionalProperties: false,
          properties: {
            importBatchId: { type: 'string' },
            createdCount: { type: 'integer' },
            linkedCount: { type: 'integer' },
            skippedCount: { type: 'integer' },
            uncategorizedCount: { type: 'integer' },
            accountBalance: { type: 'string' },
            periodStart: { type: 'string' },
            periodEnd: { type: 'string' }
          }
        }
      }
    }
  }, async (request): Promise<StatementImportReceipt> => statementOperation(async () => {
    const { householdId } = request.params;
    const { sub: userId } = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, householdId);
    return confirmStatementFile(fastify.householdDatabase, householdId, userId, request.body.importId, request.body.selection, request.body.assignments);
  }));
};
