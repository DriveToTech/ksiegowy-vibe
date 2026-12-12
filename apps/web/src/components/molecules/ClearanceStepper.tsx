export interface ClearanceStep {
  label: string;
  meta?: string;
  state: 'current' | 'done' | 'error' | 'pending';
}

const railClasses: Record<ClearanceStep['state'], string> = {
  current: 'bg-primary',
  done: 'bg-success-ink',
  error: 'bg-error-ink',
  pending: 'bg-foreground/15',
};

const labelClasses: Record<ClearanceStep['state'], string> = {
  current: 'text-foreground',
  done: 'text-foreground',
  error: 'text-error-ink',
  pending: 'text-muted',
};

interface ClearanceStepperProps {
  steps: ClearanceStep[];
  /** Visually hidden text appended to the label of a done step, for example ", ukończono". */
  doneSuffix?: string;
  /** Text shown on the phone instead of the rail, for example "Krok 2 z 3 · Przegląd". */
  phoneProgress?: string;
}

export function ClearanceStepper({ steps, doneSuffix, phoneProgress }: ClearanceStepperProps) {
  return (
    <>
      {phoneProgress ? <p className="text-sm font-medium text-foreground sm:hidden">{phoneProgress}</p> : null}
      <ol
        className={`grid grid-cols-2 gap-3 ${steps.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-4'} ${phoneProgress ? 'hidden sm:grid' : ''}`}
      >
        {steps.map((step) => (
          <li key={step.label} aria-current={step.state === 'current' ? 'step' : undefined} className="flex flex-col gap-2">
            <div className={`h-[3px] rounded-full ${railClasses[step.state]}`} />
            <p className={`text-sm font-medium ${labelClasses[step.state]}`}>
              {step.label}
              {step.state === 'done' && doneSuffix ? <span className="sr-only">{doneSuffix}</span> : null}
            </p>
            {step.meta ? <p className="font-mono text-[11px] text-muted">{step.meta}</p> : null}
          </li>
        ))}
      </ol>
    </>
  );
}
