import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { shouldIgnoreEnvFile } from './env-file';

/** Name of the local env file, in the working directory (the API folder for its npm scripts). */
export const ENV_FILE_NAME = '.env';

/** Where `readCommandEnv` reads from; the default is the real process. */
export interface CommandEnvSource {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}

/**
 * The raw environment of a command-line tool (`seed`, `password-link`), read before the command
 * builds any Nest context, so it can refuse to run (wrong environment, missing variables) before it
 * connects to MongoDB. Same rules as `AppConfigModule`: the env file is read only when
 * `shouldIgnoreEnvFile` allows it (development, or NODE_ENV not set), and a real variable wins over
 * the file. Nothing is validated here: each command validates what it needs.
 *
 * Commands need it because `AppConfigModule` keeps only the variables of the API schema: a command's
 * own variables (`SEED_*`) never reach `AppConfigService`, so the running API never holds them.
 */
export function readCommandEnv(
  source: CommandEnvSource = { cwd: process.cwd(), env: process.env },
): Record<string, string | undefined> {
  const fromFile = shouldIgnoreEnvFile(source.env.NODE_ENV) ? {} : readEnvFile(resolve(source.cwd, ENV_FILE_NAME));
  return { ...fromFile, ...source.env };
}

/** The variables of an env file; none when there is no file (the real environment may hold them all). */
function readEnvFile(path: string): NodeJS.Dict<string> {
  let content: string;
  try {
    content = readFileSync(path, 'utf8');
  } catch (error) {
    if (isMissingFile(error)) return {};
    throw error;
  }
  return parseEnv(content);
}

function isMissingFile(error: unknown): boolean {
  // Not `instanceof Error`: errors of Node's own modules may come from another realm (Jest's VM).
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
