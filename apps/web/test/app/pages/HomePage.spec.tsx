import { screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';

import { HomePage } from '../../../src/app/pages/HomePage';
import { renderWithProviders } from '../../helpers/render-with-providers';

function renderHome(locale: 'es' | 'en' = 'es') {
  return renderWithProviders(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
    { locale },
  );
}

describe('HomePage', () => {
  it('shows the brand as the only level one heading', () => {
    renderHome();

    expect(screen.getByRole('heading', { level: 1, name: 'Pokbol' })).toBeInTheDocument();
  });

  it('offers the sign-in action to the admin area', () => {
    renderHome();

    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/admin');
  });

  it('names the sections the tournament will show, each marked as coming soon', () => {
    renderHome();

    const section = screen.getByRole('region', { name: 'Lo que pronto verás aquí' });
    const titles = within(section).getAllByRole('heading', { level: 3 });

    expect(titles.map((title) => title.textContent)).toEqual([
      'Calendario',
      'Resultados',
      'Posiciones',
      'Estadísticas',
    ]);
    expect(within(section).getAllByText('Próximamente')).toHaveLength(4);
  });

  it('shows the English texts when the language is English', () => {
    renderHome('en');

    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getAllByText('Coming soon')).toHaveLength(4);
  });
});
