import type { NodeEnv } from '../config/env.schema';

/** Command-line flag of the production guard. */
export const ALLOW_PRODUCTION_FLAG = 'allow-production';

/**
 * Whether a command may run. Outside production, always. In production only with two keys, so
 * neither a stray flag in a shell history nor a variable left in a platform's settings is enough:
 * the `--allow-production` flag AND `CLI_ALLOW_PRODUCTION=true`.
 */
export function isProductionRunAllowed(
  nodeEnv: NodeEnv,
  allowProductionEnv: boolean,
  allowProductionFlag: boolean,
): boolean {
  return nodeEnv !== 'production' || (allowProductionEnv && allowProductionFlag);
}

/** Message of a refused production run (no value of the environment in it). */
export const PRODUCTION_REFUSED_MESSAGE =
  'Refused: NODE_ENV is production. Pass --allow-production and set CLI_ALLOW_PRODUCTION=true to run it there.';
