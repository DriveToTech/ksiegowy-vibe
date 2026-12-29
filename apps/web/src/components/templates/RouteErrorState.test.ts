import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ApiClientError } from '../../lib/api-client';
import { t } from '../../lib/translations';
import { RouteErrorState } from './RouteErrorState';

const render = (error: Error) => renderToStaticMarkup(createElement(RouteErrorState, { error, reset: () => undefined }));

describe('RouteErrorState()', () => {
  it('hides the message of a contract violation', () => {
    const markup = render(new ApiClientError('Response of /auth/me violates its contract: user.id', 200, 'RESPONSE_CONTRACT_VIOLATION'));

    expect(markup).toContain(t.appError.description);
    expect(markup).not.toContain('user.id');
  });

  it('shows the message of any other error', () => {
    expect(render(new Error('Something failed'))).toContain('Something failed');
  });
});
