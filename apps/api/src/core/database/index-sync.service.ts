import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

/** What the sync does: only compare (`diff`, writes nothing) or make MongoDB match the schemas (`apply`). */
export type IndexSyncMode = 'diff' | 'apply';

/**
 * One index of a schema that is missing in MongoDB, described by its definition only (keys and the
 * options that change its meaning), never by stored data.
 */
export interface IndexToCreate {
  /** The index keys, e.g. `{"organizationId":1,"slug":1}`. */
  readonly keys: string;
  /** The explicit name of the schema, when it sets one. */
  readonly name?: string;
  readonly unique: boolean;
}

/** The differences of one model, and in `apply` mode what was done about them. */
export type ModelIndexSync =
  | {
      readonly model: string;
      readonly status: 'ok';
      /** Indexes of the schema missing in MongoDB (`apply`: created). */
      readonly toCreate: readonly IndexToCreate[];
      /** Names of indexes in MongoDB that the schema does not declare (`apply`: dropped). */
      readonly toDrop: readonly string[];
    }
  | { readonly model: string; readonly status: 'failed'; readonly error: unknown };

export interface IndexSyncResult {
  readonly mode: IndexSyncMode;
  /** Name of the database (never the URI, which may hold credentials). */
  readonly database: string;
  /** One entry per model of the connection, sorted by model name. */
  readonly models: readonly ModelIndexSync[];
}

/**
 * Compares, and on request syncs, the indexes of every model registered on the app's connection with
 * what MongoDB has (see `buildMongooseOptions` for why production does not build them at startup).
 *
 * - `diff`: `Model.diffIndexes()` per model; nothing is written (a missing collection counts as
 *   having no indexes). Read-only only on a connection that does not create collections or build
 *   indexes when models are compiled, as `IndexSyncModule` opens it.
 * - `apply`: `Model.syncIndexes()` per model with differences, which drops the indexes the schema
 *   does not declare (never `_id`) and builds the missing ones; building an index creates a missing
 *   collection. The report lists the differences found right before.
 *
 * Models run one after another in name order, so the output is stable. A failing model (for example
 * a unique index that cannot be built because duplicates are stored) is reported as `failed` and the
 * rest still run; the caller decides the exit code.
 */
@Injectable()
export class IndexSyncService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  /** Names of the models registered on the connection, sorted. */
  modelNames(): string[] {
    return this.connection.modelNames().sort((a, b) => a.localeCompare(b));
  }

  async run(mode: IndexSyncMode): Promise<IndexSyncResult> {
    const models: ModelIndexSync[] = [];
    for (const name of this.modelNames()) {
      models.push(await this.syncModel(name, mode));
    }
    return { mode, database: this.connection.name, models };
  }

  private async syncModel(name: string, mode: IndexSyncMode): Promise<ModelIndexSync> {
    try {
      const model = this.connection.model(name);
      const diff: { toCreate: unknown[]; toDrop: unknown[] } = await model.diffIndexes({ indexOptionsToCreate: true });
      const toCreate = diff.toCreate.map(describeIndexToCreate);
      const toDrop = diff.toDrop.map(String);
      if (mode === 'apply' && (toCreate.length > 0 || toDrop.length > 0)) await model.syncIndexes();
      return { model: name, status: 'ok', toCreate, toDrop };
    } catch (error) {
      return { model: name, status: 'failed', error };
    }
  }
}

/** An entry of `diffIndexes({ indexOptionsToCreate: true }).toCreate`: `[keys, options]`. */
function describeIndexToCreate(entry: unknown): IndexToCreate {
  const parts: unknown[] = Array.isArray(entry) ? entry : [entry];
  const [keys, options] = parts;
  const name = readOption(options, 'name');
  return {
    keys: JSON.stringify(keys),
    ...(typeof name === 'string' ? { name } : {}),
    unique: readOption(options, 'unique') === true,
  };
}

function readOption(options: unknown, key: string): unknown {
  if (typeof options !== 'object' || options === null || !(key in options)) return undefined;
  return (options as Readonly<Record<string, unknown>>)[key];
}
