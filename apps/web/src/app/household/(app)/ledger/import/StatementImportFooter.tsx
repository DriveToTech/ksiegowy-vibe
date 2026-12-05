import type { ReactNode } from 'react';

interface StatementImportFooterProps {
  hint: ReactNode;
  children: ReactNode;
}

/**
 * The action bar pinned to the bottom of the household scroller on every step.
 * `mt-auto` pins it to the bottom of a flex column (phone step 1, review, done); in the desktop step 1 grid row 2 is `auto`.
 * `data-sticky-footer` hides the shell's end spacer, so the bar sits flush at the end of the scroll.
 * On phone it stays within one hint line and one row of actions, with the primary action filling the row.
 */
export function StatementImportFooter({ hint, children }: StatementImportFooterProps) {
  return (
    <footer data-sticky-footer className="sticky bottom-0 mt-auto z-10 flex flex-col gap-2 border-t border-outline bg-background py-2.5 sm:flex-row sm:items-center sm:gap-3 sm:py-3 lg:col-span-2 lg:row-start-2">
      <div className="min-w-0 text-sm text-foreground-secondary sm:flex-1">{hint}</div>
      <div className="flex shrink-0 gap-3 max-sm:[&>:last-child]:flex-1">{children}</div>
    </footer>
  );
}
