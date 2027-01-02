import { Surface } from '../../../../../components/atoms/Surface';
import type { HouseholdAccount } from '@ksiegowy/types/household-ledger';
import type { RecentStatementImport } from '@ksiegowy/types/household-statement-import';
import { formatAccountNumberMask, formatDate } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';

const labels = t.household.ledger.statementImport.recentImports;

interface RecentStatementImportsProps {
  recentImports: RecentStatementImport[];
  accounts: HouseholdAccount[];
}

/**
 * The recent imports list. The account name and mask come from the accounts list, never from the import.
 * A non-breaking space keeps the mask on the line of the account name; the year is shown only for another year.
 */
export function RecentStatementImports({ recentImports, accounts }: RecentStatementImportsProps) {
  const accountsById = new Map(accounts.map((account) => [account.id, account]));

  return (
    <Surface className="space-y-2 p-5">
      <h2 className="text-base font-semibold text-foreground">{labels.title}</h2>
      {recentImports.length === 0 ? (
        <p className="text-sm text-foreground-secondary">{labels.empty}</p>
      ) : (
        <ul className="divide-y divide-outline border-t border-outline">
          {recentImports.map((recentImport) => {
            const account = accountsById.get(recentImport.accountId);
            const accountLabel = [account?.name, formatAccountNumberMask(account?.accountNumberMask ?? null)].filter(Boolean).join('\u00a0');
            const month = new Date(`${recentImport.periodStart}T00:00:00`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
            // confirmedAt is an instant, so it becomes the household's Warsaw calendar day before formatting.
            const confirmedDay = new Date(recentImport.confirmedAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
            return (
              <li key={recentImport.importId} className="space-y-0.5 py-3 text-sm last:pb-0">
                <p className="break-words text-foreground-secondary">{labels.period(month, accountLabel)}</p>
                <p className="font-medium text-foreground">
                  {labels.summary(
                    recentImport.createdCount + recentImport.linkedCount,
                    recentImport.rowCount - recentImport.createdCount - recentImport.linkedCount,
                    formatDate(confirmedDay, { omitCurrentYear: true }),
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Surface>
  );
}
