import type { ReactNode } from 'react';
import Link from 'next/link';
import { CompanySwitcher } from '../CompanySwitcher';
import { KsefEnvironmentBadge } from '../KsefEnvironmentBadge';
import { ModeSwitch } from '../ModeSwitch';
import { getDashboardSummary } from '../../lib/api';
import type { AuthSession } from '../../lib/auth';
import { advisorText } from '../../lib/advisor-translations';
import { t } from '../../lib/translations';
import { AppHeader } from './AppHeader';
import { DashboardNavigation } from './DashboardNavigation';
import { AdvisorWorkspace, AdvisorPanel, AdvisorTrigger } from '../advisor/AdvisorWorkspace';

const navigationItems = [
  { href: '/dashboard', label: t.nav.overview, mobileLabel: t.nav.mobileOverview, icon: 'overview' as const },
  { href: '/dashboard/advisor', label: advisorText.title, icon: 'advisor' as const },
  { href: '/dashboard/invoices', label: t.nav.outgoingInvoices, mobileLabel: t.nav.mobileOutgoingInvoices, icon: 'outgoing' as const },
  { href: '/dashboard/incoming', label: t.nav.incomingInvoices, mobileLabel: t.nav.mobileIncomingInvoices, icon: 'incoming' as const },
  { href: '/dashboard/contractors', label: t.nav.contractors, mobileLabel: t.nav.mobileContractors, icon: 'contractors' as const },
  { href: '/dashboard/compliance', label: t.nav.compliance, mobileLabel: t.nav.mobileCompliance, icon: 'compliance' as const },
  { href: '/dashboard/settings', label: t.nav.settings, mobileLabel: t.nav.settings, icon: 'settings' as const },
];

const navigationItemFor = (href: string) => navigationItems.find((item) => item.href === href)!;
const mobileNavigationItems = [navigationItemFor('/dashboard'), navigationItemFor('/dashboard/incoming')];
const mobileOutgoingNavigationItems = [navigationItemFor('/dashboard/invoices')];
const mobileMoreNavigationItems = [
  { href: '/dashboard/contractors', label: t.nav.mobileContractors, icon: 'contractors' as const },
  { href: '/dashboard/compliance', label: t.nav.mobileCompliance, icon: 'compliance' as const },
  { href: '/dashboard/settings', label: t.nav.settings, icon: 'settings' as const },
];

interface DashboardShellProps {
  children: ReactNode;
  session: AuthSession;
}

/**
 * The JPK_V7M VAT register is due on the 25th of the month following the
 * reporting period — a fixed statutory rule, not company-specific data.
 */
function jpkDeadlineWidget(now: Date) {
  const currentPeriodDeadline = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 25));
  const nextDeadline = now.getTime() <= currentPeriodDeadline.getTime()
    ? currentPeriodDeadline
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 25));
  const previousDeadline = new Date(Date.UTC(nextDeadline.getUTCFullYear(), nextDeadline.getUTCMonth() - 1, 25));
  const reportedMonth = new Date(Date.UTC(nextDeadline.getUTCFullYear(), nextDeadline.getUTCMonth() - 1, 1));

  const daysLeft = Math.max(0, Math.ceil((nextDeadline.getTime() - now.getTime()) / 86_400_000));
  const cycleLength = nextDeadline.getTime() - previousDeadline.getTime();
  const elapsed = now.getTime() - previousDeadline.getTime();
  const progressPercent = Math.min(100, Math.max(0, Math.round((elapsed / cycleLength) * 100)));

  return {
    monthLabel: reportedMonth.toLocaleDateString('pl-PL', { month: 'long', timeZone: 'UTC' }),
    daysLeft,
    progressPercent,
  };
}

export async function DashboardShell({ children, session }: DashboardShellProps) {
  const companyId = session.activeCompanyId;

  const summary = companyId && session.activeKsefEnvironment
    // Only feeds the sidebar badges of every /dashboard page, so even a contract violation just hides them.
    // The overview page reads the summary itself and shows the error page.
    ? await getDashboardSummary(companyId, session.activeKsefEnvironment).catch(() => null)
    : null;
  const outgoingTotal = summary?.totalInvoices ?? null;
  const incomingNeedsAction = summary?.attention.incoming ?? null;
  const recentRejected = summary?.attention.rejected ?? null;

  const items = navigationItems.map((item) => {
    if (item.href === '/dashboard/invoices' && outgoingTotal !== null) {
      return { ...item, badge: String(outgoingTotal) };
    }
    if (item.href === '/dashboard/incoming' && incomingNeedsAction) {
      return { ...item, badge: `${incomingNeedsAction} nowe`, badgeTone: 'warning' as const };
    }
    return item;
  });

  const jpk = jpkDeadlineWidget(new Date());

  return (
    <AdvisorWorkspace companyId={session.activeCompanyId} environment={session.activeKsefEnvironment}>
    <div className="flex min-h-0 flex-1 flex-col bg-background text-foreground lg:p-6">
      <div className="mx-auto flex w-full max-w-[1600px] min-h-0 flex-1 flex-col lg:overflow-hidden lg:rounded-frame lg:border lg:border-outline lg:shadow-frame lg:bg-background">
        <AppHeader
          user={session.user}
          switcher={<CompanySwitcher companies={session.companies} activeCompanyId={session.activeCompanyId} compact />}
          ksefBadge={session.activeKsefEnvironment ? <KsefEnvironmentBadge environment={session.activeKsefEnvironment} /> : null}
          modeSwitch={<ModeSwitch activeMode={session.activeMode} />}
        />

        <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[226px_minmax(0,1fr)] xl:has-[[data-advisor-docked]]:grid-cols-[226px_minmax(0,1fr)_400px] lg:has-[[data-invoice-focus-layout]]:grid-cols-[minmax(0,1fr)] xl:has-[[data-invoice-focus-layout]]:has-[[data-advisor-docked]]:grid-cols-[minmax(0,1fr)_400px] lg:[&:has([data-invoice-focus-layout])>[data-dashboard-rail]]:hidden lg:overflow-hidden">
          <aside data-dashboard-rail className="hidden lg:flex lg:min-h-0 lg:flex-col lg:gap-[22px] lg:overflow-y-auto lg:border-r lg:border-outline lg:bg-chrome lg:p-[18px_14px]">
            <nav aria-label="Nawigacja dashboardu" className="flex flex-col gap-0.5">
              <DashboardNavigation items={items} />
            </nav>

            {companyId && recentRejected ? (
              <div className="flex flex-col gap-2 rounded-inset border border-outline bg-foreground/5 p-[14px]">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">{t.dashboardRail.rejectedEyebrow}</p>
                <p className="text-xl font-semibold tracking-[-0.02em] text-foreground">{t.dashboardRail.rejectedCount(recentRejected)}</p>
                <p className="text-xs leading-[1.45] text-muted">{t.dashboardRail.rejectedDescription}</p>
                <Link href="/dashboard/invoices" className="inline-flex min-h-11 items-center pt-0.5 text-xs font-semibold text-primary">
                  {t.dashboardRail.rejectedLink}
                </Link>
              </div>
            ) : null}

            <div className="mt-auto flex flex-col gap-[7px] rounded-inset border border-outline bg-foreground/5 p-[14px]">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">{t.dashboardRail.jpkEyebrow(jpk.monthLabel)}</p>
              <p className="text-xl font-semibold tracking-[-0.02em] text-foreground">{t.dashboardRail.jpkDueIn(jpk.daysLeft)}</p>
              <div className="h-[3px] rounded-full bg-foreground/10">
                <div
                  className="h-full rounded-full bg-[image:var(--brand-gradient)]"
                  style={{ width: `${jpk.progressPercent}%` }}
                />
              </div>
            </div>
          </aside>

          <main id="dashboard-content" tabIndex={-1} className="min-h-0 min-w-0 flex-1 space-y-6 overflow-x-hidden overflow-y-auto p-4 pb-[calc(90px+env(safe-area-inset-bottom))] sm:p-6 lg:p-[22px_26px_26px] lg:pb-[26px]">
            {children}
          </main>
          <AdvisorPanel />
        </div>

        <div className="h-[calc(90px+env(safe-area-inset-bottom))] shrink-0 bg-chrome pb-[env(safe-area-inset-bottom)] lg:hidden">
          <nav
            aria-label="Mobilna nawigacja dashboardu"
            className="box-border flex h-[90px] w-full items-center border-t border-outline bg-chrome px-[18px] pt-3 pb-6"
          >
            <DashboardNavigation items={mobileNavigationItems} mobile />
            <AdvisorTrigger mobile />
            <DashboardNavigation items={mobileOutgoingNavigationItems} mobile moreItems={mobileMoreNavigationItems} />
          </nav>
        </div>
      </div>
    </div>
    </AdvisorWorkspace>
  );
}
