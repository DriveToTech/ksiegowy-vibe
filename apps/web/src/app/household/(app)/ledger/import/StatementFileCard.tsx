import type { ReactNode } from 'react';
import { AppIcon } from '../../../../../components/icons/AppIcon';

interface StatementFileCardProps {
  fileName: string;
  meta: ReactNode;
  action?: ReactNode;
}

/** The chosen statement: a file tile, the name with its size, type and account, and an optional action on the right. */
export function StatementFileCard({ fileName, meta, action }: StatementFileCardProps) {
  return (
    <div className="flex items-center gap-3 text-left">
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-inset border border-primary-border bg-primary-soft text-primary">
        <AppIcon name="file" className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p title={fileName} className="truncate font-semibold text-foreground">{fileName}</p>
        <p className="break-words text-sm text-foreground-secondary">{meta}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
