import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Input } from '../atoms/Input';
import { FormField } from './FormField';

describe('FormField()', () => {
  it('wires the label, description and invalid state to a control inside a layout wrapper', () => {
    const fieldProps = {
      label: 'Target',
      htmlFor: 'target',
      hint: 'Optional',
      error: 'Too high',
      children: createElement('div', { className: 'wrapper' },
        createElement(Input, { id: 'target', 'aria-describedby': 'form-help' }),
        createElement('span', null, '%')),
    };

    const markup = renderToStaticMarkup(createElement(FormField, fieldProps));

    expect(markup).toContain('<label for="target"');
    expect(markup).toContain('<div class="wrapper"><input');
    expect(markup.match(/id="target"/g)).toHaveLength(1);
    expect(markup).toMatch(/<input[^>]* id="target" aria-describedby="form-help target-hint target-error" aria-invalid="true"/);
  });

  it('wires a generated id onto a single child control', () => {
    const fieldProps = { label: 'Name', children: createElement(Input) };

    const markup = renderToStaticMarkup(createElement(FormField, fieldProps));
    const controlIdentifier = /<label for="([^"]+)"/.exec(markup)?.[1];

    expect(markup).toContain(` id="${controlIdentifier}"`);
    expect(markup).toMatch(/<input[^>]*aria-invalid="false"/);
  });
});
