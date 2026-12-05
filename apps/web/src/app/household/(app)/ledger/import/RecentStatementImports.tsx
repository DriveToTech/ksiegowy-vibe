import { Surface } from '../../../../../components/atoms/Surface';
import type { HouseholdAccount, RecentStatementImport } from '../../../../../lib/api-types';
import { formatAccountNumberMask } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';

const labels = t.household.ledger.statementImport.recentImports;

interface RecentStatementImportsProps {
  recentImports: RecentStatementImport[];
  accounts: HouseholdAccount[];
}

/** The recent imports list. The account name and mask come from the accounts list, never from the import. */
export function RecentStatementImports({ recentImports, accounts }: RecentStatementImportsProps) {
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const currentYear = new Date().getFullYear();

  return (
    <Surface className="space-y-2 p-5">
      <h2 className="text-base font-semibold text-foreground">{labels.title}</h2>
      {recentImports.length === 0 ? (
        <p className="text-sm text-foreground-secondary">{labels.empty}</p>
      ) : (
        <ul className="divide-y divide-outline border-t border-outline">
          {recentImports.map((recentImport) => {
            const account = accountsById.get(recentImport.accountId);
            const accountLabel = [account?.name, formatAccountNumberMask(account?.accountNumberMask ?? null)].filter(Boolean).join(' ');
            const month = new Date(`${recentImport.periodStart}T00:00:00`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
            const confirmedAt = new Date(recentImport.confirmedAt);
            // The year is shown only for an import from another year.
            const confirmedDate = confirmedAt.toLocaleDateString(
              'pl-PL',
              confirmedAt.getFullYear() === currentYear ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' },
            );
            return (
              <li key={recentImport.importId} className="space-y-0.5 py-3 text-sm last:pb-0">
                <p className="break-words text-foreground-secondary">{labels.period(month, accountLabel)}</p>
                <p className="font-medium text-foreground">
                  {labels.summary(
                    recentImport.createdCount + recentImport.linkedCount,
                    recentImport.rowCount - recentImport.createdCount - recentImport.linkedCount,
                    confirmedDate,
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
