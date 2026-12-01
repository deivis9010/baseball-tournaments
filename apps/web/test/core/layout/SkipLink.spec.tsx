import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { SkipLink } from '../../../src/core/layout/SkipLink';
import { renderWithProviders } from '../../helpers/render-with-providers';

describe('SkipLink', () => {
  it('points to the target id', () => {
    renderWithProviders(<SkipLink targetId="main" />);

    const link = screen.getByRole('link', { name: 'Saltar al contenido' });

    expect(link).toHaveAttribute('href', '#main');
  });

  it('is hidden until it receives the focus', () => {
    renderWithProviders(<SkipLink targetId="main" />);

    const link = screen.getByRole('link', { name: 'Saltar al contenido' });

    expect(link).toHaveClass('visually-hidden-focusable');
  });

  it('moves the focus to the target when activated', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <SkipLink targetId="main" />
        <main id="main" tabIndex={-1} />
      </>,
    );

    await user.click(screen.getByRole('link', { name: 'Saltar al contenido' }));

    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('moves the focus to the target when activated with the keyboard', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <SkipLink targetId="main" />
        <main id="main" tabIndex={-1} />
      </>,
    );

    await user.tab();
    await user.keyboard('{Enter}');

    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('keeps the default link behavior when the target does not exist', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SkipLink targetId="missing" />);
    const link = screen.getByRole('link', { name: 'Saltar al contenido' });

    await user.click(link);

    expect(link).toHaveFocus();
  });

  it('is translated to English', () => {
    renderWithProviders(<SkipLink targetId="main" />, { locale: 'en' });

    const link = screen.getByRole('link', { name: 'Skip to content' });

    expect(link).toBeInTheDocument();
  });
});
