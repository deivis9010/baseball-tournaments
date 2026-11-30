import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { App } from '../../src/app/App';
import { renderWithProviders } from '../helpers/render-with-providers';

describe('App', () => {
  it('renders the app shell', () => {
    renderWithProviders(<App />);

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).toBeInTheDocument();
  });
});
