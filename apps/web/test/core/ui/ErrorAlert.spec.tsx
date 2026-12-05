import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { parseErrorResponse } from '../../../src/core/http/is-error-response';
import { ErrorAlert } from '../../../src/core/ui/ErrorAlert';
import { renderWithProviders } from '../../helpers/render-with-providers';

const sensitiveMessage = 'MongoServerError at db-internal-host:27017 <img src=x onerror=alert(1)>';

describe('ErrorAlert', () => {
  it('shows the translated code in Spanish', () => {
    renderWithProviders(<ErrorAlert error={new ApiError({ status: 403, code: 'FORBIDDEN' })} />, { locale: 'es' });

    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent('No tienes permiso para hacer esto.');
  });

  it('shows the translated code in English', () => {
    renderWithProviders(<ErrorAlert error={new ApiError({ status: 0, code: 'NETWORK_ERROR' })} />, { locale: 'en' });

    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent('Cannot reach the server. Check your internet connection and try again.');
  });

  it('does not show the server message or details', () => {
    const body = { code: 'INTERNAL_ERROR', message: sensitiveMessage, details: { host: 'db-internal-host' } };
    renderWithProviders(<ErrorAlert error={ApiError.fromResponse(500, body)} />);

    const alert = screen.getByRole('alert');

    expect(alert).not.toHaveTextContent(/db-internal-host|MongoServerError|onerror/);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows the request id as a reference when present', () => {
    const error = new ApiError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-abc-123' });
    renderWithProviders(<ErrorAlert error={error} />);

    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent('Referencia: req-abc-123');
  });

  it('shows no reference when there is no request id', () => {
    renderWithProviders(<ErrorAlert error={new Error('boom')} />);

    const alert = screen.getByRole('alert');

    expect(alert).not.toHaveTextContent('Referencia');
    expect(alert).not.toHaveTextContent('boom');
  });

  it('shows the reference in English', () => {
    const error = new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-en-42' });
    renderWithProviders(<ErrorAlert error={error} />, { locale: 'en' });

    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent('Reference: req-en-42');
  });

  it('renders a request id with markup as plain text', () => {
    const requestId = '<script>alert(1)</script><b>bold</b>';
    const error = new ApiError({ status: 500, code: 'INTERNAL_ERROR', requestId });
    const { container } = renderWithProviders(<ErrorAlert error={error} />);

    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent(`Referencia: ${requestId}`);
    expect(container.querySelector('script, b')).toBeNull();
  });

  it('shows the generic text for a code the web does not know', () => {
    const body = parseErrorResponse({ code: 'ROSTER_DEADLINE_PASSED', message: sensitiveMessage });
    if (body === undefined) {
      throw new Error('expected an error body');
    }
    const error = ApiError.fromResponse(409, body);
    renderWithProviders(<ErrorAlert error={error} />);

    const alert = screen.getByRole('alert');

    expect(alert).toHaveTextContent('Ocurrió un error inesperado. Inténtalo de nuevo.');
    expect(alert).not.toHaveTextContent(/ROSTER_DEADLINE_PASSED|db-internal-host/);
  });
});
