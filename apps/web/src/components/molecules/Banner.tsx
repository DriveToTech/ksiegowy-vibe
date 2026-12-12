import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

type BannerTone = 'error' | 'success' | 'warning' | 'info';

interface BannerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'role'> {
  children: ReactNode;
  tone: BannerTone;
  role?: 'alert' | 'status';
  // `accent` is a raised card with a 3px tone-coloured left border instead of a tone-filled box.
  variant?: 'fill' | 'accent';
  // Decorative tone icon shown before the content, in the tone's ink colour.
  icon?: ReactNode;
}

const toneClasses: Record<BannerTone, string> = {
  error: 'border-error-ink/30 bg-error',
  success: 'border-success-ink/30 bg-success',
  warning: 'border-warning-ink/30 bg-warning',
  info: 'border-neutral-status-ink/30 bg-neutral-status',
};

const accentClasses: Record<BannerTone, string> = {
  error: 'border-l-error-ink',
  success: 'border-l-success-ink',
  warning: 'border-l-warning-ink',
  info: 'border-l-primary',
};

const iconClasses: Record<BannerTone, string> = {
  error: 'text-error-ink',
  success: 'text-success-ink',
  warning: 'text-warning-ink',
  info: 'text-primary',
};

const defaultRole: Record<BannerTone, 'alert' | 'status'> = {
  error: 'alert',
  warning: 'alert',
  success: 'status',
  info: 'status',
};

export function Banner({ children, className, tone, role, variant = 'fill', icon, ...props }: BannerProps) {
  return (
    <div
      role={role ?? defaultRole[tone]}
      className={cn(
        'rounded-inset border px-4 py-3 text-sm text-foreground-secondary',
        variant === 'accent' ? cn('border-outline border-l-[3px] bg-surface-raised', accentClasses[tone]) : toneClasses[tone],
        icon ? 'flex gap-3' : null,
        className,
      )}
      {...props}
    >
      {icon ? (
        <>
          <span aria-hidden="true" className={cn('mt-0.5 shrink-0 [&>svg]:size-5', iconClasses[tone])}>{icon}</span>
          <div className="min-w-0 flex-1">{children}</div>
        </>
      ) : children}
    </div>
  );
}
