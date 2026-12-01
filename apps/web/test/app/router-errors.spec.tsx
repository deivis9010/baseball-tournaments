import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as HomePageModule from '../../src/app/pages/HomePage';
import type * as PublicLayoutModule from '../../src/core/layout/PublicLayout';
import { renderAppRoute } from './render-app-route';

const failures = vi.hoisted(() => ({ page: false, layout: false }));

const SECRET_MESSAGE = 'invented internal failure 7f3a';

// The real route tree, with the home page or the public layout made to fail on demand.
vi.mock('../../src/app/pages/HomePage', async (importOriginal) => {
  const original = await importOriginal<typeof HomePageModule>();
  return {
    HomePage: () => {
      if (failures.page) {
        throw new Error(SECRET_MESSAGE);
      }
      return original.HomePage();
    },
  };
});

vi.mock('../../src/core/layout/PublicLayout', async (importOriginal) => {
  const original = await importOriginal<typeof PublicLayoutModule>();
  return {
    PublicLayout: (props: Parameters<typeof original.PublicLayout>[0]) => {
      if (failures.layout) {
        throw new Error(SECRET_MESSAGE);
      }
      return original.PublicLayout(props);
    },
  };
});

describe('app route errors', () => {
  beforeEach(() => {
    // React reports the caught error to the console; it is expected here.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    failures.page = false;
    failures.layout = false;
    vi.restoreAllMocks();
    document.title = '';
  });

  it('keeps the header when a page fails', () => {
    failures.page = true;

    renderAppRoute('/');

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Algo salió mal');
  });

  it('shows a single main landmark when a page fails', () => {
    failures.page = true;

    renderAppRoute('/');

    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('replaces the whole page with one main landmark when the layout fails', () => {
    failures.layout = true;

    renderAppRoute('/');

    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Algo salió mal');
  });

  it('never shows the error message when the layout fails', () => {
    failures.layout = true;

    renderAppRoute('/');

    expect(screen.queryByText(SECRET_MESSAGE, { exact: false })).not.toBeInTheDocument();
  });
});
