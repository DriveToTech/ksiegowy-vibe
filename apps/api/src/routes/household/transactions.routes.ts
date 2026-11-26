import type { FastifyPluginAsync } from 'fastify';
import {
  assertStatementSessionCapacity,
  createTransaction,
  createTransfer,
  deleteTransaction,
  getVisibleTransaction,
  listTransactions,
  recategorizeTransaction,
  updateTransaction,
  confirmStatementFile,
  listRecentStatementImports,
  maximumStatementRows,
  previewStatementFile,
  statementAccount,
  StatementImportError,
  HouseholdTransactionServiceError,
  type HouseholdTransaction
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

export const transactionSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    householdId: { type: 'string' },
    accountId: { type: 'string' },
    categoryId: { type: ['string', 'null'] },
    payee: { type: 'string' },
    payerUserId: { type: ['string', 'null'] },
    bankDescription: { type: ['string', 'null'] },
    amount: { type: 'string' },
    date: { type: 'string', format: 'date' },
    tag: { type: ['string', 'null'] },
    note: { type: ['string', 'null'] },
    isRecurring: { type: 'boolean' },
    commitmentId: { type: ['string', 'null'] },
    goalMovementId: { type: ['string', 'null'] },
    categorizationSource: { type: 'string', enum: ['MANUAL', 'RULE', 'IMPORT'] },
    importBatchId: { type: ['string', 'null'] },
    transferGroupId: { type: ['string', 'null'] },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' }
  },
  required: [
    'id', 'householdId', 'accountId', 'categoryId', 'payee', 'payerUserId', 'bankDescription',
    'amount', 'date', 'tag', 'note', 'isRecurring', 'commitmentId', 'goalMovementId', 'categorizationSource',
    'importBatchId', 'transferGroupId', 'createdAt', 'updatedAt'
  ]
} as const;

const householdParamsSchema = {
  type: 'object',
  properties: { householdId: { type: 'string', minLength: 1 } },
  required: ['householdId']
} as const;

const transactionParamsSchema = {
  type: 'object',
  properties: {
    householdId: { type: 'string', minLength: 1 },
    transactionId: { type: 'string', minLength: 1 }
  },
  required: ['householdId', 'transactionId']
} as const;

const listTransactionsQuerySchema = {
  type: 'object',
  properties: {
    accountId: { type: 'string' },
    categoryId: { type: 'string' },
    dateFrom: { type: 'string', format: 'date' },
    dateTo: { type: 'string', format: 'date' },
    tag: { type: 'string' },
    excludeTransfers: { type: 'boolean' },
    search: { type: 'string' },
    direction: { type: 'string', enum: ['in', 'out'] },
    importBatchId: { type: 'string', format: 'uuid' },
    uncategorized: { type: 'boolean' },
    page: { type: 'integer', minimum: 1, default: 1 },
    limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 }
  },
  not: { required: ['categoryId', 'uncategorized'] }
} as const;

const transactionListResponseSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    data: { type: 'array', items: transactionSchema },
    total: { type: 'integer' },
    page: { type: 'integer' },
    limit: { type: 'integer' },
    moneyIn: { type: 'string' },
    moneyOut: { type: 'string' }
  },
  required: ['data', 'total', 'page', 'limit', 'moneyIn', 'moneyOut']
} as const;

const createTransactionBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['accountId', 'payee', 'amount', 'date'],
  properties: {
    accountId: { type: 'string', minLength: 1 },
    payee: { type: 'string', minLength: 1 },
    amount: { type: 'string', minLength: 1 },
    date: { type: 'string', format: 'date' },
    categoryId: { type: 'string' },
    bankDescription: { type: 'string' },
    tag: { type: 'string' },
    note: { type: 'string' },
    isRecurring: { type: 'boolean' }
  }
} as const;

const updateTransactionBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    payee: { type: 'string', minLength: 1 },
    categoryId: { type: ['string', 'null'] },
    tag: { type: ['string', 'null'] },
    note: { type: ['string', 'null'] },
    date: { type: 'string', format: 'date' }
  }
} as const;

const recategorizeBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['categoryId'],
  properties: {
    categoryId: { type: 'string', minLength: 1 },
    applyToFutureFromPayee: { type: 'boolean' },
    ruleMatchType: { type: 'string', enum: ['EXACT', 'SUBSTRING'] }
  }
} as const;

const createTransferBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['fromAccountId', 'toAccountId', 'amount', 'date'],
  properties: {
    fromAccountId: { type: 'string', minLength: 1 },
    toAccountId: { type: 'string', minLength: 1 },
    amount: { type: 'string', minLength: 1 },
    date: { type: 'string', format: 'date' },
    payee: { type: 'string' },
    note: { type: 'string' }
  }
} as const;

// ── Types ────────────────────────────────────────────────────────────────────

interface HouseholdParams { householdId: string }
interface TransactionParams { householdId: string; transactionId: string }

interface ListTransactionsQuery {
  accountId?: string;
  categoryId?: string;
  dateFrom?: string;
  dateTo?: string;
  tag?: string;
  excludeTransfers?: boolean;
  search?: string;
  direction?: 'in' | 'out';
  importBatchId?: string;
  uncategorized?: boolean;
  page?: number;
  limit?: number;
}

interface CreateTransactionBody {
  accountId: string;
  payee: string;
  amount: string;
  date: string;
  categoryId?: string;
  bankDescription?: string;
  tag?: string;
  note?: string;
  isRecurring?: boolean;
}

interface UpdateTransactionBody {
  payee?: string;
  categoryId?: string | null;
  tag?: string | null;
  note?: string | null;
  date?: string;
}

interface RecategorizeBody {
  categoryId: string;
  applyToFutureFromPayee?: boolean;
  ruleMatchType?: 'EXACT' | 'SUBSTRING';
}

interface CreateTransferBody {
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  date: string;
  payee?: string;
  note?: string;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const serializeTransaction = (transaction: HouseholdTransaction) => ({
  id: transaction.id,
  householdId: transaction.householdId,
  accountId: transaction.accountId,
  categoryId: transaction.categoryId,
  payee: transaction.payee,
  payerUserId: transaction.payerUserId,
  bankDescription: transaction.bankDescription,
  amount: transaction.amount.toString(),
  date: transaction.date.toISOString().slice(0, 10),
  tag: transaction.tag,
  note: transaction.note,
  isRecurring: transaction.isRecurring,
  commitmentId: transaction.commitmentId,
  goalMovementId: transaction.goalMovementId,
  categorizationSource: transaction.categorizationSource,
  importBatchId: transaction.importBatchId,
  transferGroupId: transaction.transferGroupId,
  createdAt: transaction.createdAt.toISOString(),
  updatedAt: transaction.updatedAt.toISOString()
});

const runTransactionOperation = async <Result>(fastify: Parameters<FastifyPluginAsync>[0], operation: () => Promise<Result>): Promise<Result> => operation().catch((error: unknown) => {
  if (!(error instanceof HouseholdTransactionServiceError)) throw error;
  const statusCode = error.code === 'TRANSACTION_NOT_FOUND' || error.code === 'ACCOUNT_NOT_FOUND' || error.code === 'CATEGORY_NOT_FOUND' ? 404 : error.code === 'VALIDATION_ERROR' ? 400 : 409;
  const httpError = fastify.httpErrors.createError(statusCode, error.message);
  httpError.code = error.code;
  throw httpError;
});

// ── Plugin ───────────────────────────────────────────────────────────────────

export const transactionsRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.get<{ Params: HouseholdParams; Querystring: ListTransactionsQuery }>('/households/:householdId/transactions', {
    onRequest: [fastify.authenticate],
    schema: { params: householdParamsSchema, querystring: listTransactionsQuerySchema, response: { 200: transactionListResponseSchema } }
  }, async (request) => {
    const user = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, request.params.householdId);

    const result = await listTransactions(fastify.householdDatabase, request.params.householdId, user.sub, request.query);
    return { ...result, data: result.data.map(serializeTransaction) };
  });

  fastify.post<{ Params: HouseholdParams; Body: CreateTransactionBody }>('/households/:householdId/transactions', {
    onRequest: [fastify.authenticate],
    schema: { params: householdParamsSchema, body: createTransactionBodySchema, response: { 201: transactionSchema } }
  }, async (request, reply) => {
    const user = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, request.params.householdId);

    const transaction = await runTransactionOperation(fastify, () => createTransaction(fastify.householdDatabase, { householdId: request.params.householdId, userId: user.sub, ...request.body }));
    return reply.code(201).send(serializeTransaction(transaction));
  });

  fastify.post<{ Params: HouseholdParams; Body: CreateTransferBody }>('/households/:householdId/transfers', {
    onRequest: [fastify.authenticate],
    schema: { params: householdParamsSchema, body: createTransferBodySchema, response: { 201: { type: 'array', items: transactionSchema, minItems: 2, maxItems: 2 } } }
  }, async (request, reply) => {
    const user = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, request.params.householdId);

    const transfer = await runTransactionOperation(fastify, () => createTransfer(fastify.householdDatabase, { householdId: request.params.householdId, userId: user.sub, ...request.body }));
    return reply.code(201).send(transfer.map(serializeTransaction));
  });

  fastify.get<{ Params: TransactionParams }>('/households/:householdId/transactions/:transactionId', {
    onRequest: [fastify.authenticate],
    schema: { params: transactionParamsSchema, response: { 200: transactionSchema } }
  }, async (request) => {
    const user = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, request.params.householdId);

    const transaction = await getVisibleTransaction(fastify.householdDatabase, request.params.householdId, user.sub, request.params.transactionId);
    if (!transaction) {
      throw fastify.httpErrors.notFound('Transaction not found');
    }

    return serializeTransaction(transaction);
  });

  fastify.patch<{ Params: TransactionParams; Body: UpdateTransactionBody }>('/households/:householdId/transactions/:transactionId', {
    onRequest: [fastify.authenticate],
    schema: { params: transactionParamsSchema, body: updateTransactionBodySchema, response: { 200: transactionSchema } }
  }, async (request) => {
    const user = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, request.params.householdId);

    const transaction = await runTransactionOperation(fastify, () => updateTransaction(fastify.householdDatabase, request.params.householdId, request.params.transactionId, user.sub, request.body));
    return serializeTransaction(transaction);
  });

  /**
   * PATCH .../recategorize — the only way a categorization rule gets created:
   * explicit opt-in via applyToFutureFromPayee, never automatic.
   */
  fastify.patch<{ Params: TransactionParams; Body: RecategorizeBody }>('/households/:householdId/transactions/:transactionId/recategorize', {
    onRequest: [fastify.authenticate],
    schema: { params: transactionParamsSchema, body: recategorizeBodySchema, response: { 200: transactionSchema } }
  }, async (request) => {
    const user = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, request.params.householdId);

    const transaction = await runTransactionOperation(fastify, () => recategorizeTransaction(fastify.householdDatabase, request.params.householdId, request.params.transactionId, user.sub, request.body));
    return serializeTransaction(transaction);
  });

  fastify.delete<{ Params: TransactionParams }>('/households/:householdId/transactions/:transactionId', {
    onRequest: [fastify.authenticate],
    schema: { params: transactionParamsSchema, response: { 204: { type: 'null' } } }
  }, async (request, reply) => {
    const user = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, request.params.householdId);

    await runTransactionOperation(fastify, () => deleteTransaction(fastify.householdDatabase, request.params.householdId, request.params.transactionId, user.sub));
    return reply.code(204).send();
  });

  const statementOperation = <Result>(operation: () => Promise<Result>) => operation().catch((error: unknown) => {
    // Prisma P2028 is a transaction timeout, P2025 a record that vanished meanwhile. Neither message reaches the client.
    const databaseCode = (error as { code?: unknown } | null)?.code;
    const mapped = error instanceof StatementImportError ? error
      : databaseCode === 'P2028' ? new StatementImportError('IMPORT_TIMEOUT', 503)
      : databaseCode === 'P2025' ? new StatementImportError('IMPORT_EXPIRED', 404)
      : null;
    if (!mapped) throw error;
    throw Object.assign(new Error(mapped.code), { statusCode: mapped.statusCode, code: mapped.code });
  });

  fastify.post<{ Params: HouseholdParams }>('/households/:householdId/statement-imports/preview', {
    onRequest: [fastify.authenticate],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { params: householdParamsSchema, response: { 200: statementPreviewResponseSchema } }
  }, async (request) => statementOperation(async () => {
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

  fastify.get<{ Params: HouseholdParams; Querystring: { limit: number } }>('/households/:householdId/statement-imports', {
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
  }, async (request) => {
    const { householdId } = request.params;
    const { sub: userId } = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, householdId);
    return { data: await listRecentStatementImports(fastify.householdDatabase, householdId, userId, request.query.limit) };
  });

  fastify.post<{
    Params: HouseholdParams;
    Body: { importId: string; selection: number[]; assignments?: { index: number; categoryId: string | null }[] };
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
  }, async (request) => statementOperation(async () => {
    const { householdId } = request.params;
    const { sub: userId } = request.user as AccessTokenPayload;
    await requireHouseholdMembership(fastify, request, householdId);
    return confirmStatementFile(fastify.householdDatabase, householdId, userId, request.body.importId, request.body.selection, request.body.assignments);
  }));
};
