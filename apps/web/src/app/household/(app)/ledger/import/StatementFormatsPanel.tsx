import { Surface } from '../../../../../components/atoms/Surface';
import { t } from '../../../../../lib/translations';

const labels = t.household.ledger.statementImport.formats;

/** The static "What we can read" panel. */
export function StatementFormatsPanel() {
  return (
    <Surface className="space-y-3 p-5">
      <h2 className="text-base font-semibold text-foreground">{labels.title}</h2>
      <ul className="space-y-2 text-sm text-foreground-secondary">
        <li>{labels.csv}</li>
        <li>{labels.pdf}</li>
        <li>{labels.banks}</li>
      </ul>
    </Surface>
  );
}
