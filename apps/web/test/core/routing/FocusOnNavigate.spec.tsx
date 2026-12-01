import { act, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createMemoryRouter, Link, Outlet } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { describe, expect, it } from 'vitest';

import { FocusOnNavigate } from '../../../src/core/routing/FocusOnNavigate';
import { renderWithProviders } from '../../helpers/render-with-providers';

function Shell() {
  return (
    <>
      <FocusOnNavigate targetId="content" />
      <nav aria-label="Test navigation">
        <Link to="/plain">Plain page</Link>
        <Link to="/titled">Titled page</Link>
        <Link to="?page=2">Next results</Link>
        <Link to="#details">Details section</Link>
      </nav>
      <main id="content" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}

function renderShell(path: string, home: ReactNode = <h1>Titled</h1>) {
  const router = createMemoryRouter(
    [
      {
        element: <Shell />,
        children: [
          { path: '/titled', element: home },
          { path: '/plain', element: <p>No heading here</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );

  renderWithProviders(<RouterProvider router={router} />);
  return router;
}

describe('FocusOnNavigate', () => {
  it('focuses the content container when the new page has no heading', async () => {
    const user = userEvent.setup();
    renderShell('/titled');

    await user.click(screen.getByRole('link', { name: 'Plain page' }));

    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('makes the heading focusable by script only', async () => {
    const user = userEvent.setup();
    renderShell('/plain');

    await user.click(screen.getByRole('link', { name: 'Titled page' }));

    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('tabindex', '-1');
  });

  it('keeps the focus when only the query string changes', async () => {
    const user = userEvent.setup();
    renderShell('/titled');
    const link = screen.getByRole('link', { name: 'Next results' });

    await user.click(link);

    expect(link).toHaveFocus();
  });

  it('keeps the focus when only the hash changes', async () => {
    const user = userEvent.setup();
    renderShell('/titled');
    const link = screen.getByRole('link', { name: 'Details section' });

    await user.click(link);

    expect(link).toHaveFocus();
  });

  it('moves the focus to the heading when going back in the history', async () => {
    const user = userEvent.setup();
    const router = renderShell('/titled');
    await user.click(screen.getByRole('link', { name: 'Plain page' }));

    await act(() => router.navigate(-1));

    expect(screen.getByRole('heading', { level: 1, name: 'Titled' })).toHaveFocus();
  });
});
