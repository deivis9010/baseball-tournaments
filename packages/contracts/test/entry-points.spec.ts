import { describe, expect, expectTypeOf, it } from 'vitest';

describe('package entry points', () => {
  it('loads the core entry point', async () => {
    const core = await import('../src/core/index.js');

    expect(core).toBeTypeOf('object');
    expectTypeOf(core).toBeObject();
  });

  it('loads the baseball entry point', async () => {
    const baseball = await import('../src/baseball/index.js');

    expect(baseball).toBeTypeOf('object');
    expectTypeOf(baseball).toBeObject();
  });
});
