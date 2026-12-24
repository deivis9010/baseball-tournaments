import { describe, expect, expectTypeOf, it } from 'vitest';

/** A cold import of a whole entry point, instrumented for coverage, can take over the 5 s default on a busy machine. */
const COLD_IMPORT_TIMEOUT_MS = 30_000;

describe('package entry points', () => {
  it(
    'loads the core entry point',
    async () => {
      const core = await import('../src/core/index.js');

      expect(core).toBeTypeOf('object');
      expectTypeOf(core).toBeObject();
    },
    COLD_IMPORT_TIMEOUT_MS,
  );

  it(
    'loads the baseball entry point',
    async () => {
      const baseball = await import('../src/baseball/index.js');

      expect(baseball).toBeTypeOf('object');
      expectTypeOf(baseball).toBeObject();
    },
    COLD_IMPORT_TIMEOUT_MS,
  );
});
