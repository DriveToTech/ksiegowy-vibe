import type { VatRate } from '@ksiegowy/types/invoice';
import { formatMoney, parseDecimalValue } from '../../lib/format';

const VAT_RATES: VatRate[] = ['23', '8', '5', '0', 'zw', 'np', 'oo'];

const VAT_RATE_LABELS: Record<VatRate, string> = {
  '23': '23%',
  '8': '8%',
  '5': '5%',
  '0': '0%',
  zw: 'zw.',
  np: 'np.',
  oo: 'oo.',
};

interface LineInput {
  quantity: string;
  unitNetPrice: string;
  vatRate: VatRate;
}

interface VatBreakdownTableProps {
  lines: LineInput[];
  totals: { net: number; vat: number; gross: number };
}

function vatMultiplier(rate: VatRate): number {
  if (rate === 'zw' || rate === 'np' || rate === 'oo') return 0;
  return parseInt(rate, 10) / 100;
}

function calcLine(line: LineInput): { net: number; vat: number; gross: number } {
  const qty = parseDecimalValue(line.quantity) ?? 0;
  const price = parseDecimalValue(line.unitNetPrice) ?? 0;
  const net = Math.round(qty * price * 100) / 100;
  const vat = Math.round(net * vatMultiplier(line.vatRate) * 100) / 100;
  return { net, vat, gross: Math.round((net + vat) * 100) / 100 };
}

function groupByVatRate(lines: LineInput[]): Array<{ rate: VatRate; net: number; vat: number; gross: number }> {
  const map = new Map<VatRate, { net: number; vat: number; gross: number }>();
  for (const line of lines) {
    const { net, vat, gross } = calcLine(line);
    if (net === 0 && vat === 0 && gross === 0) continue;
    const existing = map.get(line.vatRate) ?? { net: 0, vat: 0, gross: 0 };
    map.set(line.vatRate, {
      net: Math.round((existing.net + net) * 100) / 100,
      vat: Math.round((existing.vat + vat) * 100) / 100,
      gross: Math.round((existing.gross + gross) * 100) / 100,
    });
  }
  return VAT_RATES.filter((r) => map.has(r)).map((r) => ({ rate: r, ...map.get(r)! }));
}

interface VatAmountsProps {
  label: string;
  net: number;
  vat: number;
  gross: number;
  isTotal?: boolean;
}

function VatAmounts({ label, net, vat, gross, isTotal = false }: VatAmountsProps) {
  const valueClassName = `tabular-nums ${isTotal ? 'font-semibold text-foreground' : 'text-muted'}`;
  return (
    <dl className="space-y-1 py-2 text-sm">
      <dt className="font-semibold text-foreground">{label}</dt>
      {[
        ['Suma netto', net],
        ['Suma VAT', vat],
        ['Suma brutto', gross],
      ].map(([amountLabel, amount]) => (
        <div key={amountLabel} className="flex items-baseline justify-between gap-3">
          <dt className="text-muted">{amountLabel}</dt>
          <dd className={valueClassName}>{formatMoney(amount as number)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function VatBreakdownTable({ lines, totals }: VatBreakdownTableProps) {
  const breakdown = groupByVatRate(lines);

  return (
    <div>
      <div className="mb-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">Stawka VAT</div>
      {breakdown.length === 0 ? (
        <p className="py-2 text-sm text-muted">Brak pozycji</p>
      ) : (
        <div className="divide-y divide-outline">
          {breakdown.map(({ rate, net, vat, gross }) => (
            <VatAmounts key={rate} label={VAT_RATE_LABELS[rate]} net={net} vat={vat} gross={gross} />
          ))}
        </div>
      )}
      <div className="mt-2 border-t border-outline pt-3">
        <VatAmounts label="Razem" net={totals.net} vat={totals.vat} gross={totals.gross} isTotal />
      </div>

      <div className="mt-5 space-y-1.5 border-t border-outline pt-4 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-muted">Kwota do zapłaty</span>
          <span className="font-semibold tabular-nums text-foreground">{formatMoney(totals.gross)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-muted">Zapłacono</span>
          <span className="tabular-nums text-muted">{formatMoney(0)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-muted">Pozostaje do zapłaty</span>
          <span className="font-semibold tabular-nums text-foreground">{formatMoney(totals.gross)}</span>
        </div>
      </div>
    </div>
  );
}
