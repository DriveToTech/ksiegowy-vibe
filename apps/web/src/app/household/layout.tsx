import type { ReactNode } from 'react';

/**
 * Marks every /household route for the personal accent tokens (globals.css
 * selects html:has([data-mode='personal'])). It must live in this segment, not
 * on <html>: client-side navigation never re-renders the root layout, so a mode
 * written there stays stale until a full reload. This layout mounts and unmounts
 * with the route. `contents` keeps the wrapper out of the page layout.
 */
export default function HouseholdSegmentLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div data-mode="personal" className="contents">
      {children}
    </div>
  );
}
