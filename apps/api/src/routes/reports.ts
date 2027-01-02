import type { FastifyPluginAsync } from 'fastify';
import { resolveEffectiveKsefEnvironment } from '../lib/ksef-environment.js';
import { listVatRegisterRows } from '../services/vat-register.service.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Escapes a field for CSV: wraps in quotes, doubles any internal quotes. */
const csvField = (value: string | null | undefined): string => {
  const str = value ?? '';
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const csvRow = (fields: (string | null | undefined)[]): string =>
  fields.map(csvField).join(',');

// ── Schemas ──────────────────────────────────────────────────────────────────

const companyParamsSchema = {
  type: 'object',
  properties: { companyId: { type: 'string', minLength: 1 } },
  required: ['companyId']
} as const;

const vatRegisterQuerySchema = {
  type: 'object',
  properties: {
    from: { type: 'string', pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$' },
    to: { type: 'string', pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$' },
    format: { type: 'string', enum: ['json', 'csv'], default: 'json' }
  }
} as const;

// ── Types ────────────────────────────────────────────────────────────────────

interface CompanyParams { companyId: string }
interface VatRegisterQuery {
  from?: string;    // YYYY-MM
  to?: string;      // YYYY-MM
  format?: 'json' | 'csv';
}

// ── Plugin ───────────────────────────────────────────────────────────────────

export const reportsRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  /**
   * GET /companies/:companyId/reports/vat-register
   * Returns issued invoices in the given date range with per-invoice VAT breakdown.
   * Query params: from=YYYY-MM, to=YYYY-MM, format=json|csv
   */
  fastify.get<{ Params: CompanyParams; Querystring: VatRegisterQuery }>(
    '/companies/:companyId/reports/vat-register',
    {
      onRequest: [fastify.authenticate],
      preHandler: [fastify.requireCompanyRole('VIEWER')],
      schema: {
        params: companyParamsSchema,
        querystring: vatRegisterQuerySchema
      }
    },
    async (request, reply) => {
      const { companyId } = request.params;
      const { from, to, format = 'json' } = request.query;
      const selectedEnvironment = await resolveEffectiveKsefEnvironment(request, fastify.prisma, companyId);

      const rows = await listVatRegisterRows(fastify.prisma, { companyId, environment: selectedEnvironment, from, to });

      if (format === 'csv') {
        const BOM = '\uFEFF'; // UTF-8 BOM for Excel
        const headers = csvRow([
          'Nr faktury', 'Data wystawienia', 'Nabywca', 'NIP nabywcy',
          'Netto', 'VAT', 'Brutto', 'Nr ref. KSeF',
          'Stawka VAT', 'Netto (stawka)', 'VAT (stawka)'
        ]);

        const lines: string[] = [BOM + headers];

        for (const row of rows) {
          if (row.vatBreakdown.length === 0) {
            lines.push(csvRow([
              row.invoiceNumber, row.issueDate, row.buyerName, row.buyerNip,
              row.totalNet, row.totalVat, row.totalGross, row.ksefReference,
              '', '', ''
            ]));
          } else {
            row.vatBreakdown.forEach((b, i) => {
              lines.push(csvRow([
                i === 0 ? row.invoiceNumber : '',
                i === 0 ? row.issueDate : '',
                i === 0 ? row.buyerName : '',
                i === 0 ? row.buyerNip : '',
                i === 0 ? row.totalNet : '',
                i === 0 ? row.totalVat : '',
                i === 0 ? row.totalGross : '',
                i === 0 ? row.ksefReference : '',
                b.vatRate, b.netAmount, b.vatAmount
              ]));
            });
          }
        }

        const filename = `rejestr-vat-${from ?? 'all'}-${to ?? 'all'}.csv`;
        return reply
          .header('Content-Type', 'text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="${filename}"`)
          .send(lines.join('\r\n'));
      }

      return { data: rows, total: rows.length, from: from ?? null, to: to ?? null };
    }
  );
};
