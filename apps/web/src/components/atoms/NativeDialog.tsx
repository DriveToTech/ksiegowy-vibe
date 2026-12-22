'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { AppIcon } from '../icons/AppIcon';
import { Button } from './Button';

interface NativeDialogProps {
  open: boolean;
  title: string;
  description?: string;
  id?: string;
  className?: string;
  bottomSheet?: boolean;
  // Bottom-sheet look: 26px top radius and a grabber, on phones only (`mobile`) or at every width (`always`).
  sheet?: 'mobile' | 'always';
  // `side` docks the dialog to the right edge (400px, full height); `bare` renders children without padding or visible title.
  placement?: 'center' | 'side';
  layout?: 'padded' | 'bare';
  // Opt-in 44px close button beside the title in the padded layout, named by this label.
  closeLabel?: string;
  children: ReactNode;
  onClose: () => void;
}

export function NativeDialog({
  open,
  title,
  description,
  id,
  className,
  bottomSheet = false,
  sheet,
  placement = 'center',
  layout = 'padded',
  closeLabel,
  children,
  onClose,
}: NativeDialogProps) {
  const dialogReference = useRef<HTMLDialogElement>(null);
  const previouslyFocusedElement = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogReference.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        previouslyFocusedElement.current = document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
        dialog.showModal();
      }

      const cancelControl = dialog.querySelector<HTMLElement>('[data-dialog-initial-focus]:not(:disabled)') ?? dialog.querySelector<HTMLElement>('[data-dialog-cancel]');
      const firstControl = cancelControl ?? dialog.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
      );
      (firstControl ?? dialog).focus();

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Tab') return;

        const focusableElements = Array.from(dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
        ));
        if (focusableElements.length === 0) {
          event.preventDefault();
          dialog.focus();
          return;
        }

        const firstFocusableElement = focusableElements[0];
        const lastFocusableElement = focusableElements[focusableElements.length - 1];
        if (event.shiftKey && document.activeElement === firstFocusableElement) {
          event.preventDefault();
          lastFocusableElement.focus();
        } else if (!event.shiftKey && document.activeElement === lastFocusableElement) {
          event.preventDefault();
          firstFocusableElement.focus();
        }
      };

      dialog.addEventListener('keydown', handleKeyDown);
      return () => dialog.removeEventListener('keydown', handleKeyDown);
    }

    if (dialog.open) dialog.close();
    const previouslyFocused = previouslyFocusedElement.current;
    previouslyFocusedElement.current = null;
    if (previouslyFocused?.isConnected) previouslyFocused.focus();
  }, [open]);

  useEffect(() => () => {
    const dialog = dialogReference.current;
    if (dialog?.open) dialog.close();

    const previouslyFocused = previouslyFocusedElement.current;
    previouslyFocusedElement.current = null;
    if (previouslyFocused?.isConnected) previouslyFocused.focus();
  }, []);

  return (
    <dialog
      ref={dialogReference}
      id={id}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      aria-modal="true"
      tabIndex={-1}
      className={cn(
        placement === 'side'
          ? 'mb-0 ml-auto mr-0 mt-0 h-dvh max-h-none w-full max-w-[400px] overflow-hidden rounded-l-[20px] rounded-r-none border border-r-0 border-outline-strong bg-surface-panel p-0 pb-[env(safe-area-inset-bottom)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] text-foreground'
          : 'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-card border border-outline-strong bg-surface-panel p-0 text-foreground',
        '[&::backdrop]:bg-scrim',
        sheet === 'mobile' && 'max-sm:mb-0 max-sm:mt-auto max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:rounded-t-[26px]',
        sheet === 'always' && 'mb-0 mt-auto w-full rounded-b-none rounded-t-[26px]',
        className,
      )}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
    {layout === 'bare' ? (
      <>
        {sheet && <div aria-hidden="true" className={cn('mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-outline-control', sheet === 'mobile' && 'sm:hidden')} />}
        <h2 id={titleId} className="sr-only">{title}</h2>
        {children}
      </>
    ) : (
        <div className={cn(
          'space-y-5 p-5 sm:p-6',
          (bottomSheet || sheet) && 'pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))]',
        )}>
        {sheet && <div aria-hidden="true" className={cn('mx-auto -mt-2 h-1 w-10 rounded-full bg-outline-control', sheet === 'mobile' && 'sm:hidden')} />}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 id={titleId} className="text-xl font-semibold tracking-tight text-foreground">{title}</h2>
            {description ? <p id={descriptionId} className="text-sm text-muted">{description}</p> : null}
          </div>
          {closeLabel ? (
            <Button variant="secondary" aria-label={closeLabel} onClick={onClose} className="w-11 shrink-0 lg:h-11">
              <AppIcon name="close" aria-hidden="true" className="size-5 shrink-0" />
            </Button>
          ) : null}
        </div>
        {children}
      </div>
    )}
    </dialog>
  );
}
