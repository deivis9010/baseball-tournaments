import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from '../../src/app/App';
import { renderWithProviders } from '../helpers/render-with-providers';

describe('App', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
  });

  it('shows the brand as its main heading', () => {
    renderWithProviders(<App />, { locale: 'es' });

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).toHaveTextContent('Pokbol');
  });

  it('keeps the brand untranslated in English', () => {
    renderWithProviders(<App />, { locale: 'en' });

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).toHaveTextContent('Pokbol');
  });

  it('shows the tagline in Spanish', () => {
    renderWithProviders(<App />, { locale: 'es' });

    const tagline = screen.getByText('Tu liga, al día');

    expect(tagline).toBeInTheDocument();
  });

  it('shows the tagline in English after choosing English', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, { locale: 'es' });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Idioma' }), 'en');

    expect(screen.getByText('Your league, up to date')).toBeInTheDocument();
    expect(screen.queryByText('Tu liga, al día')).not.toBeInTheDocument();
  });
});
