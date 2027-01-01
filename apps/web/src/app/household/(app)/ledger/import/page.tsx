import { getHouseholdAccounts, getHouseholdCategories, getHouseholdStatementImports } from '../../../../../lib/api';
import { fallbackUnlessContractViolation } from '../../../../../lib/api-client';
import { requireAuthSession } from '../../../../../lib/auth';
import { t } from '../../../../../lib/translations';
import { Button } from '../../../../../components/atoms/Button';
import { EmptyState } from '../../../../../components/molecules/EmptyState';
import { PageHeader } from '../../../../../components/molecules/PageHeader';
import { RecentStatementImports } from './RecentStatementImports';
import { StatementFormatsPanel } from './StatementFormatsPanel';
import { StatementImportFlow } from './StatementImportFlow';

export default async function ImportStatementPage() {
  const session = await requireAuthSession('/household/ledger/import');
  const householdId = session.activeHouseholdId as string;

  // The recent imports list is secondary, so its failure shows the empty list instead of an error page.
  const [accounts, categories, recentImports] = await Promise.all([
    getHouseholdAccounts(householdId),
    getHouseholdCategories(householdId),
    getHouseholdStatementImports(householdId, 5).catch(fallbackUnlessContractViolation(null)),
  ]);

  return (
    <div className="flex min-h-full flex-col gap-6">
      <PageHeader
        eyebrow={t.household.ledger.pageEyebrow}
        title={t.household.ledger.importStatement}
        actions={<Button variant="secondary" href="/household/ledger">{t.household.ledger.statementImport.backToLedger}</Button>}
      />
      {accounts.length === 0 ? (
        <EmptyState
          title={t.household.ledger.importStatement}
          description={t.household.ledger.statementImport.noAccounts}
          action={<Button href="/household/settings/accounts">{t.household.ledger.statementImport.accountsLink}</Button>}
        />
      ) : (
        <StatementImportFlow
          householdId={householdId}
          accounts={accounts}
          categories={categories}
          aside={
            <>
              <StatementFormatsPanel />
              <RecentStatementImports recentImports={recentImports ?? []} accounts={accounts} />
            </>
          }
        />
      )}
    </div>
  );
}
