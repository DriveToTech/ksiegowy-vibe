import { Children, cloneElement, isValidElement, useId, type AriaAttributes, type ReactElement, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

type FormControlProps = {
  id?: string;
  'aria-describedby'?: string;
} & Pick<AriaAttributes, 'aria-invalid'>;

interface FormFieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
  labelClassName?: string;
}

type FormNodeProps = FormControlProps & { children?: ReactNode };

function findControl(node: ReactNode, controlId: string): ReactElement<FormNodeProps> | null {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<FormNodeProps>(child)) continue;
    const match = child.props.id === controlId ? child : findControl(child.props.children, controlId);
    if (match) return match;
  }
  return null;
}

function replaceControl(node: ReactNode, controlId: string, control: ReactElement): ReactNode {
  return Children.map(node, (child) => {
    if (!isValidElement<FormNodeProps>(child)) return child;
    if (child.props.id === controlId) return control;
    return findControl(child.props.children, controlId)
      ? cloneElement(child, undefined, replaceControl(child.props.children, controlId, control))
      : child;
  });
}

/**
 * Always associates the label with its control and puts id, aria-describedby
 * and aria-invalid on that control. When htmlFor matches the id of an element
 * among or inside the children (e.g. an input wrapped with a unit suffix or an
 * action button), that element is the control, never the wrapper. Otherwise the
 * single child element is the control and gets htmlFor or a generated id,
 * unless it has its own. Custom control components must forward these three
 * props to their DOM control.
 */
export function FormField({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  children,
  className,
  labelClassName,
}: FormFieldProps) {
  const generatedId = useId();
  const matchedControl = htmlFor ? findControl(children, htmlFor) : null;
  const childControl = matchedControl ?? (isValidElement<FormControlProps>(children) ? children : null);
  const fieldId = childControl?.props.id ?? htmlFor ?? `form-field-${generatedId}`;
  const hintId = hint ? `${fieldId}-hint` : null;
  const errorId = error ? `${fieldId}-error` : null;
  const describedBy = [childControl?.props['aria-describedby'], hintId, errorId]
    .filter((value): value is string => value != null && value.length > 0)
    .join(' ') || undefined;
  const wiredControl = childControl
    ? cloneElement(childControl, {
        id: fieldId,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : childControl.props['aria-invalid'] ?? false,
      })
    : null;
  const control = matchedControl && wiredControl
    ? replaceControl(children, fieldId, wiredControl)
    : wiredControl ?? children;

  return (
    <div className={cn('space-y-2', className)}>
      <label htmlFor={fieldId} className={cn('block text-sm font-semibold text-foreground', labelClassName)}>
        {label}
        {required ? ' *' : ''}
      </label>
      {control}
      {hint ? <p id={hintId ?? undefined} className="text-sm text-muted">{hint}</p> : null}
      {error ? <p id={errorId ?? undefined} className="text-sm text-error-ink" role="alert">{error}</p> : null}
    </div>
  );
}
