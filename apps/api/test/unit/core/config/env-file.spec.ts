import { describe, expect, it } from '@jest/globals';
import { shouldIgnoreEnvFile } from '../../../../src/core/config/env-file';

describe('shouldIgnoreEnvFile', () => {
  it.each(['test', 'production'])('ignores the env file when NODE_ENV is %s', (nodeEnv) => {
    const ignored = shouldIgnoreEnvFile(nodeEnv);

    expect(ignored).toBe(true);
  });

  it('reads the env file in development', () => {
    const ignored = shouldIgnoreEnvFile('development');

    expect(ignored).toBe(false);
  });

  it('reads the env file when NODE_ENV is not set, because locally the file is what sets it', () => {
    const ignored = shouldIgnoreEnvFile(undefined);

    expect(ignored).toBe(false);
  });
});
