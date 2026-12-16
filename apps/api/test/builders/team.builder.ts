import type { CreateTeamInput } from '../../src/modules/teams/teams.types';

let sequence = 0;

/** Six lowercase hex digits from `value`, so each fake team gets its own colors. */
function hexOf(value: number): string {
  return `#${(value % 0x1000000).toString(16).padStart(6, '0')}`;
}

/**
 * Fake input for a team: `Fake Team 1` / `fake-team-1` with lowercase colors (unique names and
 * slugs). Override only what the test needs.
 */
export function buildTeamInput(overrides: Partial<CreateTeamInput> = {}): CreateTeamInput {
  sequence += 1;
  return {
    name: `Fake Team ${String(sequence)}`,
    slug: `fake-team-${String(sequence)}`,
    colors: { primary: hexOf(sequence), secondary: hexOf(sequence + 0x800000) },
    ...overrides,
  };
}
