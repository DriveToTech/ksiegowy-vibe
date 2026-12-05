'use client';

import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';
import { Button } from '../../../../../components/atoms/Button';
import { AppIcon } from '../../../../../components/icons/AppIcon';
import { cn } from '../../../../../lib/cn';
import { formatFileSize } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';
import { StatementFileCard } from './StatementFileCard';
import { StatementProblemBanner } from './StatementProblemBanner';
import { statementImportProblem, type ChooseProblem, type StatementProblemAction } from './statement-import-state';

const labels = t.household.ledger.statementImport;

interface StatementDropZoneProps {
  file: File | null;
  accountName: string;
  isParsing: boolean;
  problem: ChooseProblem | null;
  /** The CSV column mapping, shown under the file card when the server asks for the columns. */
  columnMapping?: ReactNode;
  onFilesChosen: (files: File[]) => void;
  onReplaceRequested: () => void;
  onCancelReading: () => void;
  /** Actions that are not about the file picker: try again and back to the ledger. */
  onProblemAction: (action: StatementProblemAction) => void;
}

/**
 * Step 1's file area. It owns every file state, so a problem is always shown here: empty, file chosen,
 * refused in the browser, reading, CSV columns and a failed preview.
 */
export function StatementDropZone({
  file,
  accountName,
  isParsing,
  problem,
  columnMapping,
  onFilesChosen,
  onReplaceRequested,
  onCancelReading,
  onProblemAction,
}: StatementDropZoneProps) {
  const zoneReference = useRef<HTMLDivElement>(null);
  const inputReference = useRef<HTMLInputElement>(null);
  const cancelReadingReference = useRef<HTMLButtonElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const rejectionMessageId = useId();
  const rejectionHintId = useId();

  // After any problem, focus moves to its first action ("Choose another file", "Use CSV" or "Try again"). A problem
  // without actions is fixed in the columns, so the first required column takes focus, or else "Replace file".
  // The column mapping's own effect runs first; when nothing is missing it does nothing, and this one wins.
  // A required column sits below the banner, so on phone the banner is scrolled into view first and the column is
  // focused without scrolling it away again.
  useEffect(() => {
    if (!problem) return;
    const zone = zoneReference.current;
    const problemAction = zone?.querySelector<HTMLElement>('[data-statement-problem-action]');
    const requiredColumn = zone?.querySelector<HTMLElement>('select[aria-required]');
    if (problemAction || !requiredColumn) {
      (problemAction ?? zone?.querySelector<HTMLElement>('[data-statement-replace-file]'))?.focus();
      return;
    }
    zone?.querySelector('[data-statement-problem-banner]')?.scrollIntoView({ block: 'start' });
    requiredColumn.focus({ preventScroll: true });
  }, [problem]);
  // While reading, cancelling is the only action left, so focus does not fall to the page.
  useEffect(() => {
    if (isParsing) cancelReadingReference.current?.focus();
  }, [isParsing]);

  const openFilePicker = (accept: string) => {
    if (!inputReference.current) return;
    inputReference.current.accept = accept;
    inputReference.current.click();
  };

  const handleProblemAction = (action: StatementProblemAction) => {
    if (action === 'useCsv') return openFilePicker('.csv');
    if (action === 'chooseAnotherFile') return openFilePicker('.pdf,.csv');
    if (action === 'replaceFile') {
      onReplaceRequested();
      return openFilePicker('.pdf,.csv');
    }
    onProblemAction(action);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    onFilesChosen(Array.from(event.target.files ?? []));
    event.target.value = '';
    event.target.accept = '.pdf,.csv';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingOver(false);
    if (!isParsing) onFilesChosen(Array.from(event.dataTransfer.files));
  };

  const previewProblem = problem?.kind === 'previewFailure' ? statementImportProblem(problem.code) : null;
  const fileMeta = file ? labels.fileCard(formatFileSize(file.size), file.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'CSV', accountName) : '';
  // The card offers "Replace file" unless the banner already offers a way to another file.
  const problemOffersFile = previewProblem?.actions.some((action) => action === 'replaceFile' || action === 'chooseAnotherFile' || action === 'useCsv') ?? false;
  const replaceButton = (
    <Button variant="secondary" size="sm" data-statement-replace-file onClick={() => handleProblemAction('replaceFile')}>
      {labels.replaceFile}
    </Button>
  );

  let zoneTone = isDraggingOver ? 'border-dashed border-primary bg-primary-soft' : 'border-dashed border-outline-control';
  if (isParsing) zoneTone = 'border-dashed border-primary-border';
  else if (problem?.kind === 'clientRejection' || previewProblem?.tone === 'error') zoneTone = 'border-dashed border-error-ink/60 bg-danger-fill';
  else if (previewProblem?.tone === 'warning') zoneTone = 'border-dashed border-warning-ink/60';
  else if (columnMapping) zoneTone = 'border-outline bg-surface-panel';

  let content: ReactNode;
  if (isParsing && file) {
    content = (
      <div className="space-y-4">
        <StatementFileCard
          fileName={file.name}
          meta={fileMeta}
          action={
            <Button ref={cancelReadingReference} variant="secondary" size="sm" onClick={onCancelReading}>
              {labels.parsing.cancel}
            </Button>
          }
        />
        <p role="status" className="sr-only">{labels.parsing.status}</p>
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className="size-4 shrink-0 rounded-full border-2 border-primary border-t-transparent motion-safe:animate-spin" />
          <h2 className="text-sm font-semibold text-foreground">{labels.parsing.title}</h2>
        </div>
        {/* Indeterminate: one request, so there is no real progress to report. A static 40% fill with reduced motion. */}
        <div role="progressbar" aria-label={labels.parsing.progress} className="h-1 overflow-hidden rounded-full bg-skeleton">
          <div className="h-full w-2/5 rounded-full bg-[image:var(--brand-gradient)] motion-safe:animate-indeterminate" />
        </div>
        <p className="text-sm text-foreground-secondary">{labels.parsing.body}</p>
      </div>
    );
  } else if (problem?.kind === 'clientRejection') {
    const messages = {
      FILE_TOO_LARGE: labels.clientRejection.FILE_TOO_LARGE(problem.fileName, formatFileSize(problem.fileSize)),
      UNSUPPORTED_TYPE: labels.clientRejection.UNSUPPORTED_TYPE(problem.fileName),
      MULTIPLE_FILES: labels.clientRejection.MULTIPLE_FILES,
    };
    content = (
      <div className="flex flex-col items-center gap-3 text-center">
        <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-inset border border-error-border bg-error text-error-ink">
          <AppIcon name="fileError" className="size-6" />
        </span>
        <div role="alert" className="space-y-1.5">
          <p className="text-lg font-semibold text-foreground">{labels.clientRejection.title}</p>
          <p id={rejectionMessageId} className="flex items-start justify-center gap-2 text-sm text-error-ink">
            <AppIcon name="alert" aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{messages[problem.reason]}</span>
          </p>
          <p id={rejectionHintId} className="text-sm text-foreground-secondary">{labels.clientRejection.hints[problem.reason]}</p>
        </div>
        <Button aria-describedby={`${rejectionMessageId} ${rejectionHintId}`} data-statement-problem-action="chooseAnotherFile" onClick={() => handleProblemAction('chooseAnotherFile')}>
          {labels.chooseAnotherFile}
        </Button>
      </div>
    );
  } else if (file) {
    content = (
      <div className="space-y-4">
        {previewProblem ? (
          <StatementProblemBanner
            code={previewProblem.code}
            tone={previewProblem.tone}
            title={previewProblem.title}
            body={`${previewProblem.body} ${labels.nothingSaved}`}
            actions={previewProblem.actions}
            onAction={handleProblemAction}
          />
        ) : null}
        <StatementFileCard fileName={file.name} meta={fileMeta} action={problemOffersFile ? undefined : replaceButton} />
        {columnMapping}
      </div>
    );
  } else {
    content = (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-inset border border-primary-border bg-primary-soft text-primary">
          <AppIcon name="upload" className="size-6" />
        </span>
        <p className="text-lg font-semibold text-foreground">
          <span className="hidden sm:inline">{labels.dropZone.title}</span>
          <span className="sm:hidden">{labels.dropZone.phoneTitle}</span>
        </p>
        <p className="text-sm text-foreground-secondary">
          <span className="hidden sm:inline">{labels.dropZone.hint}</span>
          <span className="sm:hidden">{labels.dropZone.phoneHint}</span>
        </p>
        <Button onClick={() => openFilePicker('.pdf,.csv')}>
          <span className="hidden sm:inline">{labels.dropZone.choose}</span>
          <span className="sm:hidden">{labels.dropZone.phoneChoose}</span>
        </Button>
        {/* With no file the footer asks for one, so this is the only "nothing saved" line on the screen. */}
        <p className="text-sm text-foreground-secondary">{labels.nothingSavedUntilConfirm}</p>
      </div>
    );
  }

  return (
    <div
      ref={zoneReference}
      onDragOver={(event) => {
        event.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={handleDrop}
      className={cn('rounded-card border-[1.5px] p-5 sm:p-6', zoneTone)}
    >
      <input ref={inputReference} type="file" accept=".pdf,.csv" className="hidden" tabIndex={-1} aria-hidden="true" onChange={handleInputChange} />
      {content}
    </div>
  );
}
