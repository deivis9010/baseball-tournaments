import 'reflect-metadata';
import { CommandContexts, describeError, EXIT_CODES, processOutput } from './core/cli/cli-command';
import { runSeed } from './core/cli/seed.command';
import { readCommandEnv } from './core/config/command-env';
import { ORGANIZATION_ROLES_OPTIONS } from './organization-roles';

/**
 * Entry point of `npm run seed` (runs on `dist`): see `runSeed` and docs/guides/admin-commands.md.
 * Nest modules and services are imported only in `connect`, after every check passed (see
 * `CommandContexts`).
 */
async function main(): Promise<void> {
  const contexts = new CommandContexts(async () =>
    (await import('./core/cli/cli.module.js')).CliModule.forRoot({ organizationRoles: ORGANIZATION_ROLES_OPTIONS }),
  );
  try {
    process.exitCode = await runSeed({
      env: readCommandEnv(),
      argv: process.argv.slice(2),
      output: processOutput,
      connect: async () => {
        const context = await contexts.open();
        return context.get((await import('./core/cli/seed.service.js')).SeedService);
      },
    });
  } finally {
    await contexts.closeAll();
  }
}

main().catch((error: unknown) => {
  processOutput.error(describeError(error));
  process.exitCode = EXIT_CODES.FAILURE;
});
