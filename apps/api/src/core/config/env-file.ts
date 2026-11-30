/**
 * Whether the local `.env` file must be ignored. It is only read in development: production
 * takes its variables from the real environment and tests set their own, so neither depends
 * on a developer's local file. When NODE_ENV is not set in the real environment the file is read,
 * because in local development the file is what sets NODE_ENV (required, no default).
 */
export function shouldIgnoreEnvFile(nodeEnv: string | undefined): boolean {
  return nodeEnv === 'production' || nodeEnv === 'test';
}
