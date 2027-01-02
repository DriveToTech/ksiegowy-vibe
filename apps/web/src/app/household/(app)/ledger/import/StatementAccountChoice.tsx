'use client';

import type { HouseholdAccount } from '@ksiegowy/types/household-ledger';
import { formatAccountNumberMask, formatMoney } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';

interface StatementAccountChoiceProps {
  accounts: HouseholdAccount[];
  accountId: string;
  disabled: boolean;
  onChoose: (accountId: string) => void;
}

/** The account cards as a native radio group. The account number is shown only through its last four digits. */
export function StatementAccountChoice({ accounts, accountId, disabled, onChoose }: StatementAccountChoiceProps) {
  return (
    <fieldset disabled={disabled} className="space-y-3">
      <legend className="text-base font-semibold text-foreground">{t.household.ledger.statementImport.accountQuestion}</legend>
      <div className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
        {accounts.map((account) => {
          const accountNumber = formatAccountNumberMask(account.accountNumberMask);
          const balance = formatMoney(account.balance);
          // Phone: radio on the left, balance on the right of the row. From `sm`: balance under the name, radio top right.
          return (
            <label
              key={account.id}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-card border border-outline bg-surface-panel p-4 has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70 sm:items-start"
            >
              <input
                type="radio"
                name="statement-account"
                className="size-4 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-outline-control outline-none checked:border-[5px] checked:border-primary sm:order-last sm:mt-0.5"
                value={account.id}
                checked={account.id === accountId}
                onChange={() => onChoose(account.id)}
              />
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block break-words font-semibold text-foreground">{account.name}</span>
                <span className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
                  {t.household.accountPicker.typeLabels[account.type]}
                  {accountNumber ? ` · ${accountNumber}` : null}
                </span>
                <span className="hidden pt-1 text-[17px] font-semibold tabular-nums text-foreground sm:block">{balance}</span>
              </span>
              <span className="shrink-0 text-[15px] font-semibold tabular-nums text-foreground sm:hidden">{balance}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
