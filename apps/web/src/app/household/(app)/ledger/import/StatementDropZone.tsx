'use client';

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Button } from '../../../../../components/atoms/Button';
import { Surface } from '../../../../../components/atoms/Surface';
import { formatFileSize } from '../../../../../lib/format';
import { t } from '../../../../../lib/translations';
import { StatementProblemBanner } from './StatementProblemBanner';
import { statementImportProblem, type ChooseProblem, type StatementProblemAction } from './statement-import-state';

const labels = t.household.ledger.statementImport;

interface StatementDropZoneProps {
  file: File | null;
  accountName: string;
  isParsing: boolean;
  problem: ChooseProblem | null;
  onFilesChosen: (files: File[]) => void;
  onReplaceRequested: () => void;
  onCancelReading: () => void;
  /** Actions that are not about the file picker: try again and back to the ledger. */
  onProblemAction: (action: StatementProblemAction) => void;
}

function problemDisplay(problem: ChooseProblem) {
  if (problem.kind === 'previewFailure') {
    const { tone, title, body, actions } = statementImportProblem(problem.code);
    return { tone, title, body: `${body} ${labels.nothingSaved}`, actions };
  }
  const bodies = {
    FILE_TOO_LARGE: labels.clientRejection.FILE_TOO_LARGE(problem.fileName, formatFileSize(problem.fileSize)),
    UNSUPPORTED_TYPE: labels.clientRejection.UNSUPPORTED_TYPE(problem.fileName),
    MULTIPLE_FILES: labels.clientRejection.MULTIPLE_FILES,
  };
  return { tone: 'error' as const, title: labels.clientRejection.title, body: bodies[problem.reason], actions: ['chooseAnotherFile' as const] };
}

export function StatementDropZone({
  file,
  accountName,
  isParsing,
  problem,
  onFilesChosen,
  onReplaceRequested,
  onCancelReading,
  onProblemAction,
}: StatementDropZoneProps) {
  const inputReference = useRef<HTMLInputElement>(null);
  const bannerReference = useRef<HTMLDivElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // After a client rejection, focus moves to "Choose another file".
  useEffect(() => {
    if (problem?.kind !== 'clientRejection') return;
    bannerReference.current?.querySelector<HTMLElement>('[data-statement-problem-action="chooseAnotherFile"]')?.focus();
  }, [problem]);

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

  if (isParsing) {
    return (
      <Surface tone="inset" className="space-y-3 p-6 text-center">
        <span aria-hidden="true" className="mx-auto block h-6 w-6 rounded-full border-2 border-primary border-t-transparent motion-safe:animate-spin" />
        <p role="status" className="sr-only">{labels.parsing.status}</p>
        <h2 className="text-lg font-semibold text-foreground">{labels.parsing.title}</h2>
        <p className="text-sm text-foreground-secondary">{labels.parsing.body}</p>
        <Button variant="secondary" onClick={onCancelReading}>{labels.parsing.cancel}</Button>
      </Surface>
    );
  }

  const display = problem ? problemDisplay(problem) : null;
  const fileType = file?.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'CSV';

  return (
    <div className="space-y-4">
      {display ? <StatementProblemBanner {...display} bannerRef={bannerReference} onAction={handleProblemAction} /> : null}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={handleDrop}
        className={`rounded-card border-2 border-dashed p-6 text-center ${isDraggingOver ? 'border-primary bg-primary-soft' : 'border-outline-control bg-surface-raised'}`}
      >
        <input ref={inputReference} type="file" accept=".pdf,.csv" className="hidden" tabIndex={-1} aria-hidden="true" onChange={handleInputChange} />
        {file ? (
          <div className="space-y-3">
            <p className="break-words font-medium text-foreground">{file.name}</p>
            <p className="text-sm text-foreground-secondary">{labels.fileCard(formatFileSize(file.size), fileType, accountName)}</p>
            <Button variant="secondary" onClick={() => handleProblemAction('replaceFile')}>{labels.replaceFile}</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="font-semibold text-foreground">
              <span className="hidden sm:inline">{labels.dropZone.title}</span>
              <span className="sm:hidden">{labels.dropZone.phoneTitle}</span>
            </p>
            <p className="text-sm text-foreground-secondary">
              <span className="hidden sm:inline">{labels.dropZone.hint}</span>
              <span className="sm:hidden">{labels.dropZone.phoneHint}</span>
            </p>
            <Button variant="secondary" onClick={() => openFilePicker('.pdf,.csv')}>
              <span className="hidden sm:inline">{labels.dropZone.choose}</span>
              <span className="sm:hidden">{labels.dropZone.phoneChoose}</span>
            </Button>
          </div>
        )}
      </div>
      <p className="text-sm text-foreground-secondary">{labels.nothingSavedUntilConfirm}</p>
    </div>
  );
}
