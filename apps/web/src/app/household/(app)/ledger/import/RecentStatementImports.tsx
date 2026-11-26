import { Surface } from '../../../../../components/atoms/Surface';
import type { HouseholdAccount, RecentStatementImport } from '../../../../../lib/api-types';
import { formatAccountNumberMask, formatDate } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';

const labels = t.household.ledger.statementImport.recentImports;

interface RecentStatementImportsProps {
  recentImports: RecentStatementImport[];
  accounts: HouseholdAccount[];
}

/** The recent imports list. The account name and mask come from the accounts list, never from the import. */
export function RecentStatementImports({ recentImports, accounts }: RecentStatementImportsProps) {
  const accountsById = new Map(accounts.map((account) => [account.id, account]));

  return (
    <Surface className="space-y-3 p-5">
      <h2 className="text-base font-semibold text-foreground">{labels.title}</h2>
      {recentImports.length === 0 ? (
        <p className="text-sm text-foreground-secondary">{labels.empty}</p>
      ) : (
        <ul className="space-y-3">
          {recentImports.map((recentImport) => {
            const account = accountsById.get(recentImport.accountId);
            const accountLabel = [account?.name, formatAccountNumberMask(account?.accountNumberMask ?? null)].filter(Boolean).join(' ');
            const month = new Date(`${recentImport.periodStart}T00:00:00`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
            return (
              <li key={recentImport.importId} className="space-y-1 text-sm">
                <p className="break-words font-medium text-foreground">{labels.period(month, accountLabel)}</p>
                <p className="text-foreground-secondary">
                  {labels.summary(
                    recentImport.createdCount + recentImport.linkedCount,
                    recentImport.rowCount - recentImport.createdCount - recentImport.linkedCount,
                    formatDate(recentImport.confirmedAt),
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
