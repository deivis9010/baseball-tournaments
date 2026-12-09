import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { ENV_FILE_NAME, readCommandEnv } from '../../../../src/core/config/command-env';

describe('readCommandEnv', () => {
  let withFile: string;
  let withoutFile: string;

  beforeAll(() => {
    withFile = mkdtempSync(join(tmpdir(), 'command-env-'));
    withoutFile = mkdtempSync(join(tmpdir(), 'command-env-empty-'));
    // Fake values only.
    writeFileSync(join(withFile, ENV_FILE_NAME), 'SEED_ADMIN_EMAIL=file@example.test\nPORT=4000\n');
  });

  afterAll(() => {
    rmSync(withFile, { recursive: true, force: true });
    rmSync(withoutFile, { recursive: true, force: true });
  });

  it('reads the env file in development, with real variables winning over it', () => {
    const env = readCommandEnv({ cwd: withFile, env: { NODE_ENV: 'development', PORT: '5000' } });

    expect(env).toMatchObject({ SEED_ADMIN_EMAIL: 'file@example.test', PORT: '5000', NODE_ENV: 'development' });
  });

  it('reads the env file when NODE_ENV is not set, because locally the file sets it', () => {
    const env = readCommandEnv({ cwd: withFile, env: {} });

    expect(env.SEED_ADMIN_EMAIL).toBe('file@example.test');
  });

  it.each(['production', 'test'])('ignores the env file when NODE_ENV is %s', (nodeEnv) => {
    const env = readCommandEnv({ cwd: withFile, env: { NODE_ENV: nodeEnv } });

    expect(env).toEqual({ NODE_ENV: nodeEnv });
  });

  it('works without an env file', () => {
    const env = readCommandEnv({ cwd: withoutFile, env: { NODE_ENV: 'development' } });

    expect(env).toEqual({ NODE_ENV: 'development' });
  });

  it('reads the real process by default', () => {
    const env = readCommandEnv();

    expect(env.NODE_ENV).toBe('test');
  });
});
