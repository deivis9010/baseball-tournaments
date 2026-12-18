import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LeagueContext, useLeague } from '../../../src/features/leagues/league-context';
import { LEAGUE_ROUTE } from '../../../src/features/leagues/league-paths';
import { useLeagueId } from '../../../src/features/leagues/use-league-id';
import { FAKE_ORGANIZATION_ID } from '../../builders/me-response';

describe('league hooks', () => {
  beforeEach(() => {
    // React reports the error thrown during render to the console; it is expected here.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the league id from the league route', () => {
    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <MemoryRouter initialEntries={[`/admin/leagues/${FAKE_ORGANIZATION_ID}`]}>
          <Routes>
            <Route path={LEAGUE_ROUTE} element={children} />
          </Routes>
        </MemoryRouter>
      );
    }

    const { result } = renderHook(() => useLeagueId(), { wrapper: Wrapper });

    expect(result.current).toBe(FAKE_ORGANIZATION_ID);
  });

  it('fails outside the league route', () => {
    function Wrapper({ children }: { children: ReactNode }) {
      return <MemoryRouter>{children}</MemoryRouter>;
    }

    const render = () => renderHook(() => useLeagueId(), { wrapper: Wrapper });

    expect(render).toThrow(/useLeagueId must be used under the league route/);
  });

  it('returns the league of the league route', () => {
    const league = { id: FAKE_ORGANIZATION_ID, name: 'Fake League' };
    function Wrapper({ children }: { children: ReactNode }) {
      return <LeagueContext value={league}>{children}</LeagueContext>;
    }

    const { result } = renderHook(() => useLeague(), { wrapper: Wrapper });

    expect(result.current).toBe(league);
  });

  it('fails outside the league route context', () => {
    const render = () => renderHook(() => useLeague());

    expect(render).toThrow(/useLeague must be used inside LeagueRoute/);
  });
});
