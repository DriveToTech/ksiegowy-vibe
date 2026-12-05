import type { ReactNode } from 'react';

interface StatementImportFooterProps {
  hint: ReactNode;
  children: ReactNode;
}

/**
 * The action bar pinned to the bottom of the household scroller on every step.
 * On phone it stays within one hint line and one row of actions, with the primary action filling the row.
 */
export function StatementImportFooter({ hint, children }: StatementImportFooterProps) {
  return (
    <footer className="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-outline bg-background py-2.5 sm:flex-row sm:items-center sm:gap-3 sm:py-3 lg:col-span-2 lg:row-start-2">
      <div className="min-w-0 text-sm text-foreground-secondary sm:flex-1">{hint}</div>
      <div className="flex shrink-0 gap-3 max-sm:[&>:last-child]:flex-1">{children}</div>
    </footer>
  );
}
