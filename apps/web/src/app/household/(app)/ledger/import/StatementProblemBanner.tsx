'use client';

import { useId, type Ref } from 'react';
import { Banner } from '../../../../../components/molecules/Banner';
import { Button } from '../../../../../components/atoms/Button';
import { AppIcon } from '../../../../../components/icons/AppIcon';
import { t } from '../../../../../lib/translations';
import type { StatementProblemAction, StatementProblemCode } from './statement-import-state';

const labels = t.household.ledger.statementImport;
const actionLabels: Record<StatementProblemAction, string> = {
  replaceFile: labels.replaceFile,
  chooseAnotherFile: labels.chooseAnotherFile,
  useCsv: labels.useCsv,
  tryAgain: labels.tryAgain,
  readAgain: labels.readAgain,
  backToStepOne: labels.backToStepOne,
  backToLedger: labels.backToLedger,
};

interface StatementProblemBannerProps {
  code: StatementProblemCode;
  tone: 'error' | 'warning';
  title: string;
  body: string;
  actions: StatementProblemAction[];
  onAction: (action: StatementProblemAction) => void;
  /** Lets the flow move focus here after a failure. */
  bannerRef?: Ref<HTMLDivElement>;
}

/** The banner for client rejections, preview failures and commit failures. Every text comes from the code map. */
export function StatementProblemBanner({ code, tone, title, body, actions, onAction, bannerRef }: StatementProblemBannerProps) {
  const bannerId = useId();

  return (
    <div ref={bannerRef} tabIndex={-1} data-statement-problem-banner className="outline-none">
      <Banner id={bannerId} tone={tone} icon={<AppIcon name={code === 'IMPORT_EXPIRED' ? 'clock' : tone === 'error' ? 'alert' : 'warning'} />}>
        <p className="font-semibold text-foreground">{title}</p>
        <p className="mt-1">{body}</p>
        {actions.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-3">
            {actions.map((action, position) => (
              <Button
                key={action}
                variant={position === 0 ? 'primary' : 'secondary'}
                aria-describedby={position === 0 ? bannerId : undefined}
                data-statement-problem-action={action}
                className="max-sm:w-full"
                onClick={() => onAction(action)}
              >
                {actionLabels[action]}
              </Button>
            ))}
          </div>
        ) : null}
      </Banner>
    </div>
  );
}
