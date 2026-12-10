import 'reflect-metadata';
import { CommandContexts, describeError, EXIT_CODES, processOutput } from './core/cli/cli-command';
import { runSyncIndexes } from './core/cli/sync-indexes.command';
import { readCommandEnv } from './core/config/command-env';

/**
 * Entry point of `npm run sync-indexes` (runs on `dist`): see `runSyncIndexes` and
 * docs/guides/admin-commands.md. It lives outside `core/` because it loads `AppModule`: the context
 * holds every model the app registers (in the environment of the run), so none is left out. Nest
 * modules and services are imported only in `connect`, after every check passed (see
 * `CommandContexts`).
 */
async function main(): Promise<void> {
  const contexts = new CommandContexts(async () => {
    const [{ IndexSyncModule }, { AppModule }] = await Promise.all([
      import('./core/database/index-sync.module.js'),
      import('./app.module.js'),
    ]);
    return IndexSyncModule.forApp(AppModule);
  });
  try {
    process.exitCode = await runSyncIndexes({
      env: readCommandEnv(),
      argv: process.argv.slice(2),
      output: processOutput,
      connect: async () => {
        const context = await contexts.open();
        return context.get((await import('./core/database/index-sync.service.js')).IndexSyncService);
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
