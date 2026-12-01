import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { PublicLayout } from '../../../src/core/layout/PublicLayout';
import { renderLayout, testNavItems } from './layout-test-router';

const layout = <PublicLayout brandKey="app.name" items={testNavItems} />;

describe('PublicLayout', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
  });

  it('renders the banner with the brand', () => {
    renderLayout(layout, '/');

    const banner = screen.getByRole('banner');

    expect(within(banner).getByRole('link', { name: 'Pokbol' })).toHaveAttribute('href', '/');
  });

  it('renders the routed content inside the main landmark', () => {
    renderLayout(layout, '/second');

    const main = screen.getByRole('main');

    expect(main).toHaveAttribute('id', 'main');
    expect(within(main).getByText('Second content')).toBeInTheDocument();
  });

  it('names the header navigation', () => {
    renderLayout(layout, '/');

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });

    expect(within(nav).getAllByRole('link')).toHaveLength(2);
  });

  it('names the bottom navigation', () => {
    renderLayout(layout, '/');

    const nav = screen.getByRole('navigation', { name: 'Accesos rápidos' });

    expect(within(nav).getAllByRole('link')).toHaveLength(2);
  });

  it('hides the bottom navigation from md up and the header links below md', () => {
    renderLayout(layout, '/');

    const bottomNav = screen.getByRole('navigation', { name: 'Accesos rápidos' });
    const headerNav = screen.getByRole('navigation', { name: 'Navegación principal' });

    expect(bottomNav).toHaveClass('d-md-none', 'fixed-bottom');
    expect(headerNav).toHaveClass('d-none', 'd-md-flex');
  });

  it('marks the link of the current page in both navigations', () => {
    renderLayout(layout, '/second');

    const headerNav = screen.getByRole('navigation', { name: 'Navegación principal' });
    const bottomNav = screen.getByRole('navigation', { name: 'Accesos rápidos' });

    expect(within(headerNav).getByRole('link', { name: 'Administración' })).toHaveAttribute('aria-current', 'page');
    expect(within(bottomNav).getByRole('link', { name: 'Administración' })).toHaveAttribute('aria-current', 'page');
  });

  it('does not mark the home link on another page', () => {
    renderLayout(layout, '/second');

    const bottomNav = screen.getByRole('navigation', { name: 'Accesos rápidos' });

    expect(within(bottomNav).getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current');
  });

  it('moves the current page mark when a link is followed', async () => {
    const user = userEvent.setup();
    renderLayout(layout, '/');
    const bottomNav = screen.getByRole('navigation', { name: 'Accesos rápidos' });

    await user.click(within(bottomNav).getByRole('link', { name: 'Administración' }));

    expect(within(bottomNav).getByRole('link', { name: 'Administración' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Second content')).toBeInTheDocument();
  });

  it('offers the skip link as the first focusable element', async () => {
    const user = userEvent.setup();
    renderLayout(layout, '/');

    await user.tab();

    expect(screen.getByRole('link', { name: 'Saltar al contenido' })).toHaveFocus();
  });

  it('moves the focus to the main content when the skip link is used', async () => {
    const user = userEvent.setup();
    renderLayout(layout, '/');

    await user.tab();
    await user.keyboard('{Enter}');

    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('shows the language selector in the banner', () => {
    renderLayout(layout, '/');

    const banner = screen.getByRole('banner');

    expect(within(banner).getByRole('combobox', { name: 'Idioma' })).toBeInTheDocument();
  });

  it('translates the layout texts when the language changes', async () => {
    const user = userEvent.setup();
    renderLayout(layout, '/');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Idioma' }), 'en');

    expect(screen.getByRole('link', { name: 'Skip to content' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Quick links' })).toBeInTheDocument();
  });

  it('renders no navigation landmark when there are no sections', () => {
    renderLayout(<PublicLayout brandKey="app.name" items={[]} />, '/');

    const navs = screen.queryAllByRole('navigation');

    expect(navs).toHaveLength(0);
  });
});
