import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { validateEnv } from '../config/validate-env';
import { type CommandOutput, describeError, EXIT_CODES, type ExitCode } from './cli-command';
import { ALLOW_PRODUCTION_FLAG, isProductionRunAllowed, PRODUCTION_REFUSED_MESSAGE } from './production-guard';
import { validateCommandGuardEnv } from './seed-env.schema';

/** The parsed flags of a command: `--name value` → string, `--flag` → true. */
export type CommandFlags = Readonly<Record<string, string | boolean | (string | boolean)[] | undefined>>;

/** Options of every command: the production guard flag. */
const COMMON_OPTIONS: ParseArgsOptionsConfig = { [ALLOW_PRODUCTION_FLAG]: { type: 'boolean' } };

/** What `preflight` decided: go on with the flags, or stop with an exit code (the reason already printed). */
export type PreflightResult =
  { readonly kind: 'proceed'; readonly flags: CommandFlags } | { readonly kind: 'stop'; readonly exitCode: ExitCode };

/**
 * Checks that run before a command connects to anything, so a refusal writes nothing:
 * 1. the arguments (unknown flag or positional → usage error);
 * 2. the API environment (`validateEnv`, the same one the Nest context will load) and the guard
 *    variable;
 * 3. the production guard (`isProductionRunAllowed`).
 * Messages name variables and constraints only, never values.
 */
export function preflight(
  env: Record<string, unknown>,
  argv: readonly string[],
  options: ParseArgsOptionsConfig,
  usage: string,
  output: CommandOutput,
): PreflightResult {
  let flags: CommandFlags;
  try {
    flags = parseArgs({ args: [...argv], options: { ...COMMON_OPTIONS, ...options }, strict: true }).values;
  } catch {
    // The parser's message quotes the argument, which may be a mistyped secret: print the usage only.
    output.error(usage);
    return { kind: 'stop', exitCode: EXIT_CODES.USAGE };
  }
  try {
    const { NODE_ENV } = validateEnv(env);
    const { CLI_ALLOW_PRODUCTION } = validateCommandGuardEnv(env);
    if (!isProductionRunAllowed(NODE_ENV, CLI_ALLOW_PRODUCTION, flags[ALLOW_PRODUCTION_FLAG] === true)) {
      output.error(PRODUCTION_REFUSED_MESSAGE);
      return { kind: 'stop', exitCode: EXIT_CODES.FAILURE };
    }
  } catch (error) {
    output.error(describeError(error));
    return { kind: 'stop', exitCode: EXIT_CODES.FAILURE };
  }
  return { kind: 'proceed', flags };
}
