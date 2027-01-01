'use client';

import { RESPONSE_CONTRACT_VIOLATION } from '../../lib/api-client';
import { t } from '../../lib/translations';
import { Button } from '../atoms/Button';
import { ErrorState } from '../molecules/ErrorState';

interface RouteErrorStateProps {
  title?: string;
  error: Error & { digest?: string };
  reset: () => void;
  backHref?: string;
  backLabel?: string;
}

export function RouteErrorState({
  title = 'Nie udało się wczytać widoku',
  error,
  reset,
  backHref = '/dashboard',
  backLabel = 'Wróć do dashboardu',
}: RouteErrorStateProps) {
  // A contract violation message names API fields, which is not for the user.
  const message = error.digest === RESPONSE_CONTRACT_VIOLATION ? t.appError.description : error.message;

  return (
    <div className="space-y-4">
      <ErrorState title={title} message={message || 'Wystąpił nieoczekiwany błąd.'} />
      <div className="flex flex-wrap gap-3 lg:pl-4">
        <Button onClick={reset}>Spróbuj ponownie</Button>
        <Button href={backHref} variant="secondary">{backLabel}</Button>
      </div>
    </div>
  );
}
