import type { CreateMembershipInput, CreateOrganizationInput } from '../../src/core/organizations/organizations.types';

let sequence = 0;

/** Fake input for an organization: `Fake League 1` / `fake-league-1`... Override only what the test needs. */
export function buildOrganizationInput(overrides: Partial<CreateOrganizationInput> = {}): CreateOrganizationInput {
  sequence += 1;
  return { name: `Fake League ${String(sequence)}`, slug: `fake-league-${String(sequence)}`, ...overrides };
}

/** Fake input for a membership of `userId` with the role `roleA` of the fake role registry, without scope. */
export function buildMembershipInput(
  userId: string,
  overrides: Partial<CreateMembershipInput> = {},
): CreateMembershipInput {
  return { userId, role: 'roleA', ...overrides };
}
