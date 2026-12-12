'use client';

import { cn } from '../../lib/cn';

interface SegmentedControlOption<Value extends string> {
  value: Value;
  label: string;
}

interface SegmentedControlProps<Value extends string> {
  label: string;
  options: ReadonlyArray<SegmentedControlOption<Value>>;
  value: Value;
  onChange: (value: Value) => void;
  className?: string;
}

/** A row of toggle buttons where exactly one is pressed: a filter or a view switch, not a form field. */
export function SegmentedControl<Value extends string>({ label, options, value, onChange, className }: SegmentedControlProps<Value>) {
  return (
    <div role="group" aria-label={label} className={cn('flex max-w-full gap-0.5 overflow-x-auto rounded-control border border-outline bg-surface-raised p-0.5', className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'min-h-11 shrink-0 whitespace-nowrap rounded-[7px] border px-3.5 text-sm font-medium transition lg:min-h-8',
            value === option.value ? 'border-[var(--nav-active-border)] bg-[image:var(--nav-active)] font-semibold text-foreground' : 'border-transparent text-muted',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
