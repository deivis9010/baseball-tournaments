import type { CreateTournamentInput } from '../../src/modules/tournaments/tournaments.types';

let sequence = 0;

/** The season and category a tournament needs; the test creates them first. */
export type TournamentReferences = Pick<CreateTournamentInput, 'seasonId' | 'categoryId'>;

/**
 * Fake input for a tournament of `references`: `Fake Tournament 1` / `fake-tournament-1`... (unique
 * names and slugs), from March 1 to July 31 of `year` (the season's year, 2026 by default). Override
 * only what the test needs.
 */
export function buildTournamentInput(
  references: TournamentReferences,
  overrides: Partial<CreateTournamentInput> = {},
  year = 2026,
): CreateTournamentInput {
  sequence += 1;
  return {
    ...references,
    name: `Fake Tournament ${String(sequence)}`,
    slug: `fake-tournament-${String(sequence)}`,
    startsOn: `${String(year)}-03-01`,
    endsOn: `${String(year)}-07-31`,
    ...overrides,
  };
}
