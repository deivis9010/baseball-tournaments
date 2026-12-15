import type { CreateCategoryInput } from '../../src/modules/categories/categories.types';

let sequence = 0;

/**
 * Fake input for a category: `Fake Category 1` / `fake-category-1`... (unique names and slugs).
 * Override only what the test needs.
 */
export function buildCategoryInput(overrides: Partial<CreateCategoryInput> = {}): CreateCategoryInput {
  sequence += 1;
  return {
    name: `Fake Category ${String(sequence)}`,
    slug: `fake-category-${String(sequence)}`,
    description: `Fake description ${String(sequence)}`,
    ...overrides,
  };
}
