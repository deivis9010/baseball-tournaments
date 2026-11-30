import type { CreateExampleInput } from '../../src/core/example/example.repository';

let sequence = 0;

/** Fake input for an example: `Example 1`, `Example 2`... (unique names). Override only what the test needs. */
export function buildExampleInput(overrides: Partial<CreateExampleInput> = {}): CreateExampleInput {
  sequence += 1;
  return { name: `Example ${String(sequence)}`, description: `Fake description ${String(sequence)}`, ...overrides };
}
