import type { CreateUmpireInput } from '../../src/modules/umpires/umpires.types';

let sequence = 0;

/** Fake input for an umpire: `Fake Umpire 1`, `Fake Umpire 2`... (unique names). Override only what the test needs. */
export function buildUmpireInput(overrides: Partial<CreateUmpireInput> = {}): CreateUmpireInput {
  sequence += 1;
  return { name: `Fake Umpire ${String(sequence)}`, ...overrides };
}
