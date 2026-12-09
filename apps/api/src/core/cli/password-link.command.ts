import { type CommandOutput, describeError, EXIT_CODES, type ExitCode } from './cli-command';
import { preflight } from './command-preflight';
import type { PasswordLinkService } from './password-link.service';

export const PASSWORD_LINK_USAGE =
  'Usage: npm run password-link -w @baseball-tournaments/api -- --email <email> [--allow-production]';

/** Printed for a missing, unknown or inactive account alike, so the output does not tell them apart. */
export const NO_ACTIVE_ACCOUNT_MESSAGE = 'No password link made: there is no active account with that email.';

/** What `runPasswordLink` needs; the entry point passes the real process, the tests their own. */
export interface PasswordLinkCommandOptions {
  /** Raw environment (`readCommandEnv`). */
  readonly env: Record<string, unknown>;
  /** Arguments after the script name. */
  readonly argv: readonly string[];
  readonly output: CommandOutput;
  /** Builds the Nest context and returns the service. Called only once every check passed. */
  readonly connect: () => Promise<PasswordLinkService>;
}

/**
 * The `password-link --email <email>` command: the same checks as the seed (arguments, environment,
 * production guard) before connecting, then a `reset` link for the active account with that email.
 * stdout gets only the token and its expiry (`token: …`, `expiresAt: …`), meant for the operator to
 * pass on through a private channel; the token is never logged. Never throws.
 *
 * Exit codes: 0 link made; 1 refused, no active account with that email, or failed; 2 bad arguments.
 */
export async function runPasswordLink(options: PasswordLinkCommandOptions): Promise<ExitCode> {
  const { env, argv, output, connect } = options;
  const checked = preflight(env, argv, { email: { type: 'string' } }, PASSWORD_LINK_USAGE, output);
  if (checked.kind === 'stop') return checked.exitCode;
  const email = checked.flags.email;
  if (typeof email !== 'string' || email.trim() === '') {
    output.error(PASSWORD_LINK_USAGE);
    return EXIT_CODES.USAGE;
  }
  try {
    const service = await connect();
    const link = await service.createResetLinkByEmail(email);
    if (link === null) {
      output.error(NO_ACTIVE_ACCOUNT_MESSAGE);
      return EXIT_CODES.FAILURE;
    }
    output.info(`token: ${link.token}`);
    output.info(`expiresAt: ${link.expiresAt.toISOString()}`);
    return EXIT_CODES.SUCCESS;
  } catch (error) {
    output.error(`Password link failed: ${describeError(error)}`);
    return EXIT_CODES.FAILURE;
  }
}
