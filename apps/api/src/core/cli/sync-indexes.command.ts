import type { IndexSyncResult, IndexSyncService, IndexToCreate, ModelIndexSync } from '../database/index-sync.service';
import { type CommandOutput, describeError, EXIT_CODES, type ExitCode } from './cli-command';
import { preflight } from './command-preflight';

export const SYNC_INDEXES_USAGE =
  'Usage: npm run sync-indexes -w @baseball-tournaments/api [-- [--apply] [--allow-production]]';

/** Flag that switches from the diff (default, writes nothing) to the sync. */
export const APPLY_FLAG = 'apply';

/** What `runSyncIndexes` needs; the entry point passes the real process, the tests their own. */
export interface SyncIndexesCommandOptions {
  /** Raw environment (`readCommandEnv`). */
  readonly env: Record<string, unknown>;
  /** Arguments after the script name. */
  readonly argv: readonly string[];
  readonly output: CommandOutput;
  /** Builds the Nest context and returns the service. Called only once every check passed. */
  readonly connect: () => Promise<IndexSyncService>;
}

/**
 * The `sync-indexes [--apply]` command: the same checks as the seed (arguments, environment,
 * production guard) before connecting, then the index differences of every model of the app
 * (`IndexSyncService`). By default it only prints them; with `--apply` it makes MongoDB match the
 * schemas. stdout gets one line per model plus a summary: model, index keys and index names only,
 * never documents, the URI or any value of the environment. Never throws.
 *
 * Exit codes: 0 no differences, differences found in diff mode, or applied; 1 refused or failed
 * (a failed model makes the whole run fail, after the other models ran); 2 bad arguments.
 *
 * Differences found by the diff exit with 0: the diff did what was asked (report, write nothing),
 * and a non-zero code would make a normal "pending" answer look like a failure to whoever reads
 * only the exit code. The summary line says whether `--apply` is needed.
 */
export async function runSyncIndexes(options: SyncIndexesCommandOptions): Promise<ExitCode> {
  const { env, argv, output, connect } = options;
  const checked = preflight(env, argv, { [APPLY_FLAG]: { type: 'boolean' } }, SYNC_INDEXES_USAGE, output);
  if (checked.kind === 'stop') return checked.exitCode;
  const mode = checked.flags[APPLY_FLAG] === true ? 'apply' : 'diff';
  try {
    const service = await connect();
    return report(await service.run(mode), output);
  } catch (error) {
    output.error(`Index sync failed: ${describeError(error)}`);
    return EXIT_CODES.FAILURE;
  }
}

function report(result: IndexSyncResult, output: CommandOutput): ExitCode {
  const applying = result.mode === 'apply';
  output.info(
    `Database ${result.database}, ${applying ? 'apply mode (syncing indexes)' : 'diff mode (nothing is written)'}.`,
  );
  let created = 0;
  let dropped = 0;
  let failed = 0;
  for (const model of result.models) {
    if (model.status === 'failed') {
      failed += 1;
      output.error(`${model.model}: failed: ${describeError(model.error)}`);
      continue;
    }
    created += model.toCreate.length;
    dropped += model.toDrop.length;
    output.info(describeModel(model, applying));
  }
  const counts = `${String(created)} to create, ${String(dropped)} to drop in ${String(result.models.length)} models`;
  if (failed > 0) {
    output.error(`${String(failed)} model(s) failed; ${counts} among the rest.`);
    return EXIT_CODES.FAILURE;
  }
  if (created + dropped === 0) {
    output.info(`All indexes in sync (${String(result.models.length)} models).`);
  } else if (applying) {
    output.info(`Synced: ${String(created)} created, ${String(dropped)} dropped.`);
  } else {
    output.info(`Differences: ${counts}. Run again with --apply to sync them.`);
  }
  return EXIT_CODES.SUCCESS;
}

function describeModel(model: Extract<ModelIndexSync, { status: 'ok' }>, applying: boolean): string {
  if (model.toCreate.length === 0 && model.toDrop.length === 0) return `${model.model}: in sync.`;
  const parts: string[] = [];
  if (model.toCreate.length > 0) {
    parts.push(`${applying ? 'created' : 'to create'} ${model.toCreate.map(describeIndex).join(', ')}`);
  }
  if (model.toDrop.length > 0) parts.push(`${applying ? 'dropped' : 'to drop'} ${model.toDrop.join(', ')}`);
  return `${model.model}: ${parts.join('; ')}.`;
}

function describeIndex(index: IndexToCreate): string {
  const details = [...(index.name === undefined ? [] : [`name ${index.name}`]), ...(index.unique ? ['unique'] : [])];
  return details.length === 0 ? index.keys : `${index.keys} (${details.join(', ')})`;
}
