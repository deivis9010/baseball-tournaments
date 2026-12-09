import { type CommandOutput, describeError, EXIT_CODES, type ExitCode } from './cli-command';
import { preflight } from './command-preflight';
import { validateSeedEnv } from './seed-env.schema';
import type { SeedResult, SeedService } from './seed.service';

export const SEED_USAGE = 'Usage: npm run seed -w @baseball-tournaments/api [-- --allow-production]';

/** What `runSeed` needs; the entry point passes the real process, the tests their own. */
export interface SeedCommandOptions {
  /** Raw environment (`readCommandEnv`). */
  readonly env: Record<string, unknown>;
  /** Arguments after the script name. */
  readonly argv: readonly string[];
  readonly output: CommandOutput;
  /** Builds the Nest context and returns the service. Called only once every check passed. */
  readonly connect: () => Promise<SeedService>;
}

/**
 * The `seed` command: checks (arguments, environment, production guard, seed variables and password
 * policy) before connecting, then creates what is missing (`SeedService`) and prints what it did:
 * ids and outcomes only, never the email or the password. Never throws: every failure is a line on
 * stderr and a non-zero exit code.
 *
 * Exit codes: 0 done; 1 refused or failed, or the admin email belongs to an account that is not an
 * active super admin (left unchanged); 2 bad arguments.
 */
export async function runSeed(options: SeedCommandOptions): Promise<ExitCode> {
  const { env, argv, output, connect } = options;
  const checked = preflight(env, argv, {}, SEED_USAGE, output);
  if (checked.kind === 'stop') return checked.exitCode;
  try {
    const seedEnv = validateSeedEnv(env);
    const service = await connect();
    const result = await service.seed({
      adminEmail: seedEnv.SEED_ADMIN_EMAIL,
      adminPassword: seedEnv.SEED_ADMIN_PASSWORD,
    });
    return report(result, output);
  } catch (error) {
    output.error(`Seed failed: ${describeError(error)}`);
    return EXIT_CODES.FAILURE;
  }
}

function report(result: SeedResult, output: CommandOutput): ExitCode {
  const { admin, organization } = result;
  if (admin.outcome === 'created') {
    output.info(`Super admin created (id ${admin.id}); it must change its password at first sign in.`);
  } else {
    output.info(`Super admin already exists (id ${admin.id}); left unchanged, password included.`);
  }
  output.info(
    organization.outcome === 'created'
      ? `Example organization created (id ${organization.id}).`
      : `Example organization already exists (id ${organization.id}).`,
  );
  if (admin.outcome === 'existingNotActiveSuperAdmin') {
    output.error('The account of SEED_ADMIN_EMAIL is not an active super admin. The seed does not change it.');
    return EXIT_CODES.FAILURE;
  }
  return EXIT_CODES.SUCCESS;
}
