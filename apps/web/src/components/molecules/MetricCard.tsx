import type { ReactNode } from 'react';
import { Surface } from '../atoms/Surface';
import { cn } from '../../lib/cn';

interface MetricCardProps {
  label: string;
  value: string;
  hint?: string;
  accent?: 'default' | 'primary' | 'warning';
  icon?: ReactNode;
  /** A smaller card for dense rows of metrics: less padding, tighter label, and on phone a smaller value without the hint. */
  compact?: boolean;
  className?: string;
}

const accentClasses: Record<NonNullable<MetricCardProps['accent']>, string> = {
  default: 'text-foreground',
  primary: 'text-primary-strong',
  warning: 'text-warning-ink',
};

export function MetricCard({
  label,
  value,
  hint,
  accent = 'default',
  icon,
  compact = false,
  className,
}: MetricCardProps) {
  return (
    <Surface tone="inset" className={cn(compact ? 'p-4 max-sm:p-3' : 'p-5', className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <p className={cn('text-xs font-medium uppercase text-muted', compact ? 'tracking-[0.12em] max-sm:text-[10px]' : 'tracking-[0.18em]')}>{label}</p>
          <p className={cn('text-[27px] font-semibold tracking-[-0.03em]', compact && 'max-sm:text-xl', accentClasses[accent])}>
            {value}
          </p>
          {hint ? <p className={cn('text-sm text-muted', compact && 'line-clamp-2 max-sm:hidden')}>{hint}</p> : null}
        </div>
        {icon ? (
          <div className="flex h-11 w-11 items-center justify-center rounded-chip bg-surface-panel text-primary-strong">
            {icon}
          </div>
        ) : null}
      </div>
    </Surface>
  );
}
