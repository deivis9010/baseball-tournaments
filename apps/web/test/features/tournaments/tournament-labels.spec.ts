import { describe, expect, it } from 'vitest';

import {
  defaultSeasonId,
  nextTournamentStatuses,
  openSeasons,
  tournamentGamesPath,
  tournamentSettingsPath,
  tournamentTeamsPath,
} from '../../../src/features/tournaments/tournament-labels';
import { buildSeason } from '../../builders/season-response';

const PLANNED_2028 = buildSeason({ id: 's2028', year: 2028, status: 'planned' });
const ACTIVE_2027 = buildSeason({ id: 's2027', year: 2027, status: 'active' });
const ACTIVE_2026 = buildSeason({ id: 's2026', year: 2026, status: 'active' });
const FINISHED_2025 = buildSeason({ id: 's2025', year: 2025, status: 'finished' });

describe('tournament labels', () => {
  it('offers only the transitions of the contracts', () => {
    expect(nextTournamentStatuses('draft')).toEqual(['active', 'cancelled']);
    expect(nextTournamentStatuses('active')).toEqual(['finished', 'cancelled']);
    expect(nextTournamentStatuses('finished')).toEqual([]);
    expect(nextTournamentStatuses('cancelled')).toEqual([]);
  });

  it('builds the address of the rules screen with encoded ids', () => {
    expect(tournamentSettingsPath('league', 'a/b')).toBe('/admin/leagues/league/tournaments/a%2Fb/settings');
  });

  it('builds the address of the teams screen with encoded ids', () => {
    expect(tournamentTeamsPath('league', 'a/b')).toBe('/admin/leagues/league/tournaments/a%2Fb/teams');
  });

  it('builds the address of the games screen with encoded ids', () => {
    expect(tournamentGamesPath('league', 'a/b')).toBe('/admin/leagues/league/tournaments/a%2Fb/games');
  });

  it('offers only the seasons that are not finished', () => {
    expect(openSeasons([PLANNED_2028, ACTIVE_2027, FINISHED_2025])).toEqual([PLANNED_2028, ACTIVE_2027]);
  });

  it('starts on the newest active season', () => {
    expect(defaultSeasonId([PLANNED_2028, ACTIVE_2027, ACTIVE_2026, FINISHED_2025])).toBe('s2027');
  });

  it('starts on the newest planned season without an active one', () => {
    expect(defaultSeasonId([PLANNED_2028, FINISHED_2025])).toBe('s2028');
  });

  it('starts on the newest season when every one is finished, and on none without seasons', () => {
    expect(defaultSeasonId([FINISHED_2025, buildSeason({ id: 's2024', year: 2024, status: 'finished' })])).toBe(
      's2025',
    );
    expect(defaultSeasonId([])).toBeUndefined();
  });
});
