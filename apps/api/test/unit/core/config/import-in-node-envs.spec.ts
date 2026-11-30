import { afterEach, describe, expect, it } from '@jest/globals';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { importInNodeEnvs, isNodeEnvIn } from '../../../../src/core/config/import-in-node-envs';
import type { NodeEnv } from '../../../../src/core/config/env.schema';
import { validateEnv } from '../../../../src/core/config/validate-env';

@Module({})
class FakeModule {}

const ALLOWED: readonly NodeEnv[] = ['development', 'test'];

/**
 * Loads the environment the way AppConfigModule does (validated, no env file) with NODE_ENV set to
 * `nodeEnv` (or removed when `undefined`), then asks `importInNodeEnvs` for the fake module.
 */
async function importedModulesWith(nodeEnv: string | undefined): Promise<unknown[]> {
  if (nodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = nodeEnv;
  }
  await ConfigModule.forRoot({ validate: validateEnv, ignoreEnvFile: true });
  const conditional = await importInNodeEnvs(FakeModule, ALLOWED);
  return conditional.imports ?? [];
}

describe('isNodeEnvIn', () => {
  it('allows an environment of the list', () => {
    expect(isNodeEnvIn('test', ['development', 'test'])).toBe(true);
  });

  it('denies an environment outside the list', () => {
    expect(isNodeEnvIn('production', ['development', 'test'])).toBe(false);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['unknown', 'staging'],
  ])('denies a %s NODE_ENV', (_case, nodeEnv) => {
    expect(isNodeEnvIn(nodeEnv, ['development', 'test'])).toBe(false);
  });
});

describe('importInNodeEnvs', () => {
  afterEach(() => {
    process.env.NODE_ENV = 'test';
  });

  it('imports the module when NODE_ENV is in the list', async () => {
    const imports = await importedModulesWith('test');

    expect(imports).toEqual([FakeModule]);
  });

  it('leaves the module out in production', async () => {
    const imports = await importedModulesWith('production');

    expect(imports).toEqual([]);
  });

  it('leaves the module out when NODE_ENV is empty, although the config falls back to development', async () => {
    const imports = await importedModulesWith('');

    expect(imports).toEqual([]);
  });

  it('imports the module when NODE_ENV is not set, because the validated default is development', async () => {
    const imports = await importedModulesWith(undefined);

    expect(imports).toEqual([FakeModule]);
  });

  it('does not decide anything for a misspelled NODE_ENV: the environment validation fails first', async () => {
    await expect(importedModulesWith('prodution')).rejects.toThrow('NODE_ENV');
  });
});
