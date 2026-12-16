import type { CreateVenueInput } from '../../src/modules/venues/venues.types';

let sequence = 0;

/**
 * Fake input for a venue: `Fake Venue 1`, `Fake address 1` and a point near (0, 0)... (unique names).
 * Override only what the test needs.
 */
export function buildVenueInput(overrides: Partial<CreateVenueInput> = {}): CreateVenueInput {
  sequence += 1;
  return {
    name: `Fake Venue ${String(sequence)}`,
    address: `Fake address ${String(sequence)}`,
    location: { latitude: sequence / 1000, longitude: -sequence / 1000 },
    ...overrides,
  };
}
