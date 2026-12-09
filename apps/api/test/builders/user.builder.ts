import type { CreateUserInput } from '../../src/core/users/users.types';

let sequence = 0;

/**
 * Fake input for an account: `user1@example.test`, `user2@example.test`... (unique emails on the
 * reserved `.test` domain, never real people). Override only what the test needs.
 */
export function buildUserInput(overrides: Partial<CreateUserInput> = {}): CreateUserInput {
  sequence += 1;
  return { email: `user${String(sequence)}@example.test`, displayName: `Fake User ${String(sequence)}`, ...overrides };
}
