import type { CreatePlayerInput } from '../../src/modules/players/players.types';

let sequence = 0;

/** Fake input for a player: `Jugador` / `Prueba 1`, right-handed. Override only what the test needs. */
export function buildPlayerInput(overrides: Partial<CreatePlayerInput> = {}): CreatePlayerInput {
  sequence += 1;
  return {
    firstName: 'Jugador',
    lastName: `Prueba ${String(sequence)}`,
    bats: 'right',
    throws: 'right',
    ...overrides,
  };
}
