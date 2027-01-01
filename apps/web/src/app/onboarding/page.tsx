import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCompanyKsefSettings } from '../../lib/api';
import { requireAuthSession } from '../../lib/auth';
import { t } from '../../lib/translations';
import { Button } from '../../components/atoms/Button';
import { fallbackUnlessContractViolation } from '../../lib/api-client';

export default async function OnboardingIndexPage() {
  const session = await requireAuthSession('/onboarding');
  const companyId = session.activeCompanyId;

  if (companyId) {
    const hasKsefToken = await getCompanyKsefSettings(companyId)
      .then((settings) => settings.credentials.some((credential) => credential.hasToken))
      .catch(fallbackUnlessContractViolation(false));

    redirect(hasKsefToken ? '/dashboard' : '/onboarding/ksef');
  }
  if (session.activeHouseholdId) {
    redirect('/household');
  }

  // Neither exists yet — this is the first-run entrypoint the plan calls for:
  // let the user pick a side rather than forcing the company wizard on
  // someone who only ever wants household budgeting.
  return (
    <div className="max-w-2xl space-y-6">
      <div className="space-y-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">{t.householdOnboardingChoice.pageEyebrow}</p>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">{t.householdOnboardingChoice.pageTitle}</h1>
        <p className="text-sm text-muted">{t.householdOnboardingChoice.pageDescription}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-3 rounded-card border border-outline bg-surface-panel p-5">
          <h2 className="text-base font-semibold text-foreground">{t.householdOnboardingChoice.companyTitle}</h2>
          <p className="flex-1 text-sm text-muted">{t.householdOnboardingChoice.companyDescription}</p>
          <Link href="/onboarding/company">
            <Button className="w-full">{t.householdOnboardingChoice.companyAction}</Button>
          </Link>
        </div>

        <div className="flex flex-col gap-3 rounded-card border border-outline bg-surface-panel p-5">
          <h2 className="text-base font-semibold text-foreground">{t.householdOnboardingChoice.householdTitle}</h2>
          <p className="flex-1 text-sm text-muted">{t.householdOnboardingChoice.householdDescription}</p>
          <Link href="/household/onboarding/household">
            <Button className="w-full">{t.householdOnboardingChoice.householdAction}</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
