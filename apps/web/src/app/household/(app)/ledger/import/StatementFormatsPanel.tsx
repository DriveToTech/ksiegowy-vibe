import { Surface } from '../../../../../components/atoms/Surface';
import { t } from '../../../../../lib/translations';

const labels = t.household.ledger.statementImport.formats;

/** The static "What we can read" panel. */
export function StatementFormatsPanel() {
  return (
    <Surface className="space-y-2 p-5">
      <h2 className="text-base font-semibold text-foreground">{labels.title}</h2>
      <ul className="divide-y divide-outline border-t border-outline text-sm text-foreground-secondary">
        {[labels.csv, labels.pdf].map((format) => (
          <li key={format.label} className="py-3">
            <strong className="font-semibold text-foreground">{format.label}</strong> – {format.text}
          </li>
        ))}
        <li className="pt-3">{labels.banks}</li>
      </ul>
    </Surface>
  );
}
