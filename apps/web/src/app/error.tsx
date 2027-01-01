'use client';

import { Button } from '../components/atoms/Button';
import { ErrorState } from '../components/molecules/ErrorState';
import { t } from '../lib/translations';

// Catches what the section boundaries cannot: errors from /, /login and the
// dashboard and onboarding layouts, including a broken /auth/me contract.
// Never redirects to sign-in, which would loop.
export default function AppError({ retry }: { retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-xl p-4 sm:p-6">
      <ErrorState
        title={t.appError.title}
        message={t.appError.description}
        action={<Button onClick={() => retry()}>{t.appError.retry}</Button>}
      />
    </main>
  );
}
