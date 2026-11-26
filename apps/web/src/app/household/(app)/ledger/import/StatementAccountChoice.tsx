'use client';

import type { HouseholdAccount } from '../../../../../lib/api-types';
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
      <div className="grid gap-3 sm:grid-cols-2">
        {accounts.map((account) => {
          const accountNumber = formatAccountNumberMask(account.accountNumberMask);
          return (
            <label
              key={account.id}
              className="flex min-h-11 cursor-pointer items-start gap-3 rounded-inset border border-outline bg-surface-panel p-4 has-[:checked]:border-primary has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70"
            >
              <input
                type="radio"
                name="statement-account"
                className="mt-1"
                value={account.id}
                checked={account.id === accountId}
                onChange={() => onChoose(account.id)}
              />
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block break-words font-medium text-foreground">{account.name}</span>
                <span className="block text-sm text-foreground-secondary">
                  {t.household.accountPicker.typeLabels[account.type]}
                  {accountNumber ? ` · ${accountNumber}` : null}
                </span>
                <span className="block text-sm tabular-nums text-foreground-secondary">{formatMoney(account.balance)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
