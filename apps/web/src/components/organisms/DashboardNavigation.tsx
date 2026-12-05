'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { cn } from '../../lib/cn';
import { t } from '../../lib/translations';
import { NativeDialog } from '../atoms/NativeDialog';
import { AppIcon } from '../icons/AppIcon';

interface NavigationItem {
  href: string;
  label: string;
  mobileLabel?: string;
  icon: 'overview' | 'outgoing' | 'incoming' | 'contractors' | 'compliance' | 'settings' | 'more' | 'advisor' | 'householdHome' | 'householdLedger' | 'householdBudget' | 'householdCommitments' | 'householdGoals' | 'householdMore' | 'householdInvesting' | 'householdReports';
  badge?: string;
  badgeTone?: 'muted' | 'warning';
}

interface DashboardNavigationProps {
  items: NavigationItem[];
  mobile?: boolean;
  moreItems?: NavigationItem[];
  rootHref?: string;
}

function isActivePath(pathname: string, href: string, rootHref: string): boolean {
  if (href === rootHref) {
    return pathname === href;
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DashboardNavigation({ items, mobile = false, moreItems = [], rootHref = '/dashboard' }: DashboardNavigationProps) {
  const pathname = usePathname();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const isMoreActive = moreItems.some((item) => isActivePath(pathname, item.href, rootHref));

  return (
    <>
      {items.map((item) => {
        const isActive = isActivePath(pathname, item.href, rootHref);

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-label={mobile ? item.mobileLabel ?? item.label : undefined}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              mobile
                ? rootHref === '/dashboard' ? 'min-h-11 min-w-0 flex-1 whitespace-nowrap px-0 py-2.5 text-center text-[11.5px] font-medium leading-none transition'
                  : 'flex min-h-16 min-w-[44px] flex-col items-center justify-center gap-1 rounded-inset px-1 py-2 text-center text-[10px] font-medium leading-tight transition'
                : 'min-h-11 rounded-control border border-transparent px-4 py-2 text-sm font-medium transition',
              isActive
                ? mobile
                  ? 'text-primary-strong'
                  : 'bg-[image:var(--nav-active)] border-[var(--nav-active-border)] text-foreground'
                : mobile
                  ? 'text-muted hover:text-foreground-secondary'
                  : 'text-muted hover:bg-foreground/5 hover:text-foreground-secondary',
            )}
          >
            {mobile ? (
              <>
                {rootHref !== '/dashboard' && item.icon !== 'advisor' ? <AppIcon name={item.icon} className="h-4 w-4 shrink-0" /> : null}
                <span className="w-full truncate">{item.mobileLabel ?? item.label}</span>
              </>
            ) : (
              <span className="flex min-w-0 items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-3">
                  {item.icon === 'advisor'
                    ? <span aria-hidden="true" className="size-4 shrink-0 rounded-[5px] bg-[image:var(--primary-gradient)]" />
                    : <AppIcon name={item.icon} className="h-4 w-4 shrink-0" />}
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge ? (
                  <span className={cn('font-mono text-[11px]', item.badgeTone === 'warning' ? 'text-warning-ink' : 'text-muted')}>
                    {item.badge}
                  </span>
                ) : null}
              </span>
            )}
          </Link>
        );
      })}
      {mobile && moreItems.length > 0 ? (
        <>
          <button
            type="button"
            aria-label={t.nav.more}
            aria-controls="dashboard-more-sheet"
            aria-expanded={isMoreOpen}
            aria-current={isMoreActive ? 'page' : undefined}
            onClick={() => setIsMoreOpen(true)}
            className={cn(
              'min-h-11 min-w-0 flex-1 whitespace-nowrap px-0 py-2.5 text-center text-[11.5px] font-medium leading-none transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              isMoreActive
                ? 'text-primary-strong'
                : 'text-muted hover:text-foreground-secondary',
            )}
          >
            {t.nav.more}
          </button>

          <NativeDialog
            id="dashboard-more-sheet"
            open={isMoreOpen}
            onClose={() => setIsMoreOpen(false)}
            title={t.nav.more}
            bottomSheet
            className="m-0 mt-auto max-h-[80dvh] w-full max-w-none rounded-b-none"
          >
            <nav aria-label={t.nav.more} className="grid gap-2">
              {moreItems.map((item) => {
                const isActive = isActivePath(pathname, item.href, rootHref);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => setIsMoreOpen(false)}
                    className={cn(
                      'flex min-h-11 items-center gap-3 rounded-control border px-4 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                      isActive
                        ? 'border-[var(--nav-active-border)] bg-[image:var(--nav-active)] text-foreground'
                        : 'border-transparent text-muted hover:bg-foreground/5 hover:text-foreground-secondary',
                    )}
                  >
                    {item.icon === 'advisor' ? null : <AppIcon name={item.icon} className="h-5 w-5 shrink-0" />}
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </NativeDialog>
        </>
      ) : null}
    </>
  );
}
