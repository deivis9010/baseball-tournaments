import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { AdminLayout } from '../../../src/core/layout/AdminLayout';
import { buildMe } from '../../builders/me-response';
import { createFakeSession } from '../../helpers/fake-session';
import { renderLayout, testNavItems } from './layout-test-router';

const layout = <AdminLayout brandKey="app.name" homePath="/" items={testNavItems} />;

describe('AdminLayout', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
  });

  it('shows the administration area notice in the banner', () => {
    renderLayout(layout, '/');

    const banner = screen.getByRole('banner');

    expect(within(banner).getByText('Área de administración')).toBeInTheDocument();
  });

  it('names its navigations as administration ones', () => {
    renderLayout(layout, '/');

    const headerNav = screen.getByRole('navigation', { name: 'Navegación de administración' });
    const bottomNav = screen.getByRole('navigation', { name: 'Accesos rápidos de administración' });

    expect(headerNav).toBeInTheDocument();
    expect(bottomNav).toBeInTheDocument();
  });

  it('renders the routed content inside the main landmark', () => {
    renderLayout(layout, '/');

    const main = screen.getByRole('main');

    expect(within(main).getByText('Home content')).toBeInTheDocument();
  });

  it('has a skip link to the main content', () => {
    renderLayout(layout, '/');

    const skipLink = screen.getByRole('link', { name: 'Saltar al contenido' });

    expect(skipLink).toHaveAttribute('href', '#main');
  });

  it('links the brand to the administration home', () => {
    renderLayout(<AdminLayout brandKey="app.name" homePath="/second" items={testNavItems} />, '/');

    const banner = screen.getByRole('banner');

    expect(within(banner).getByRole('link', { name: 'Pokbol' })).toHaveAttribute('href', '/second');
  });

  it('shows no sign out button without a session', async () => {
    renderLayout(layout, '/');

    await screen.findByText('Home content');

    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).not.toBeInTheDocument();
  });

  it('shows the sign out button in the banner with a session', async () => {
    renderLayout(layout, '/', 'es', createFakeSession({ me: buildMe() }).controller);

    const button = await within(screen.getByRole('banner')).findByRole('button', { name: 'Cerrar sesión' });

    expect(button).toBeEnabled();
  });

  it('shows the notice in English', () => {
    renderLayout(layout, '/', 'en');

    const notice = screen.getByText('Administration area');

    expect(notice).toBeInTheDocument();
  });
});
