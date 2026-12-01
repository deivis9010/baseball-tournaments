import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from '../../src/app/App';
import { renderWithProviders } from '../helpers/render-with-providers';

// The routes themselves are tested in router.spec.tsx with memory routers; this only checks that
// the shell mounts the browser router (jsdom starts at `/`).
describe('App', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
  });

  it('shows the home page at the root address', () => {
    renderWithProviders(<App />);

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).toHaveTextContent('Pokbol');
  });
});
