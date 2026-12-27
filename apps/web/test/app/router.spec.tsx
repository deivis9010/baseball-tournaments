import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFakeSession } from '../helpers/fake-session';
import { buildMe, buildMembership, buildMeWithTwoLeagues } from '../builders/me-response';
import { renderAppRoute } from './render-app-route';

const usersApi = vi.hoisted(() => ({ fetchUsersPage: vi.fn() }));

// No network: a guarded page must not even ask.
vi.mock('../../src/core/users/services/users-api', () => usersApi);

function signedIn() {
  return createFakeSession({ me: buildMeWithTwoLeagues() }).controller;
}

describe('app routes', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it.each([
    { locale: 'es', description: /el calendario, los resultados, las posiciones/ },
    { locale: 'en', description: /the schedule, results, standings and stats/ },
  ] as const)('renders the home page in $locale', ({ locale, description }) => {
    renderAppRoute('/', locale);

    const main = screen.getByRole('main');

    expect(within(main).getByRole('heading', { level: 1, name: 'Pokbol' })).toBeInTheDocument();
    expect(within(main).getByText(description)).toBeInTheDocument();
  });

  it('shows the not found page for an unknown address', () => {
    renderAppRoute('/no-such-page');

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).toHaveTextContent('Página no encontrada');
    expect(screen.getByRole('link', { name: 'Ir al inicio' })).toHaveAttribute('href', '/');
  });

  it('shows the not found page inside the administration area for an unknown admin address', async () => {
    renderAppRoute('/admin/no-such-page', 'es', signedIn());

    const link = await screen.findByRole('link', { name: 'Ir a administración' });

    expect(link).toHaveAttribute('href', '/admin');
    expect(screen.getByText('Área de administración')).toBeInTheDocument();
  });

  it('names the administration not found link in english', async () => {
    renderAppRoute('/admin/no-such-page', 'en', signedIn());

    const link = await screen.findByRole('link', { name: 'Go to administration' });

    expect(link).toHaveAttribute('href', '/admin');
  });

  it('shows the 403 page to a board account that opens the accounts, without requesting them', async () => {
    const board = createFakeSession({ me: buildMe({ memberships: [buildMembership({ role: 'board' })] }) }).controller;
    renderAppRoute('/admin/accounts', 'es', board);

    expect(await screen.findByRole('heading', { level: 1, name: 'Sin acceso' })).toBeInTheDocument();
    expect(usersApi.fetchUsersPage).not.toHaveBeenCalled();
  });

  it('renders /admin inside the administration layout', async () => {
    renderAppRoute('/admin', 'es', signedIn());

    const heading = await screen.findByRole('heading', { level: 1, name: 'Elige una liga' });

    expect(within(screen.getByRole('banner')).getByText('Área de administración')).toBeInTheDocument();
    expect(heading).toBeInTheDocument();
  });

  it('offers only the existing sections in the public navigation', () => {
    renderAppRoute('/');

    const nav = screen.getByRole('navigation', { name: 'Accesos rápidos' });

    const names = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names).toEqual(['Inicio', 'Administración']);
  });

  it('sets the tab title of the page', () => {
    renderAppRoute('/');

    const title = document.title;

    expect(title).toBe('Inicio — Pokbol');
  });

  it('sets the tab title of the not found page', () => {
    renderAppRoute('/no-such-page');

    const title = document.title;

    expect(title).toBe('Página no encontrada — Pokbol');
  });

  it('sets the tab title of the administration home', async () => {
    renderAppRoute('/admin', 'en', signedIn());

    await screen.findByRole('heading', { level: 1, name: 'Choose a league' });

    expect(document.title).toBe('Choose a league — Pokbol');
  });

  it('translates the tab title when the language changes', async () => {
    const user = userEvent.setup();
    renderAppRoute('/');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Idioma' }), 'en');

    expect(document.title).toBe('Home — Pokbol');
  });

  it('does not move the focus on the first load', () => {
    renderAppRoute('/');

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).not.toHaveFocus();
  });

  it('moves the focus to the page heading after a navigation', async () => {
    const user = userEvent.setup();
    renderAppRoute('/', 'es', signedIn());
    const nav = screen.getByRole('navigation', { name: 'Accesos rápidos' });

    await user.click(within(nav).getByRole('link', { name: 'Administración' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Elige una liga' })).toHaveFocus();
  });
});
