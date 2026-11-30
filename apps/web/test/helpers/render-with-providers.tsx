import { render } from '@testing-library/react';
import type { RenderOptions, RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';

/**
 * Options of `renderWithProviders`. It will grow with the app providers
 * (for example `locale` with i18n and `route` with the router).
 */
export type RenderWithProvidersOptions = Omit<RenderOptions, 'wrapper'>;

/**
 * Renders a component inside the providers the app uses. Today there are none;
 * tests call this helper so that adding a provider does not touch every test.
 */
export function renderWithProviders(ui: ReactElement, options: RenderWithProvidersOptions = {}): RenderResult {
  return render(ui, options);
}
