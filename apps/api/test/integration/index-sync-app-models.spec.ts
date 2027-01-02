// Must stay the first import: AppModule decides which modules to import when it is loaded.
import '../helpers/set-production-env';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import type { INestApplicationContext } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { AppModule } from '../../src/app.module';
import { CommandContexts } from '../../src/core/cli/cli-command';
import { runSyncIndexes } from '../../src/core/cli/sync-indexes.command';
import { IndexSyncModule } from '../../src/core/database/index-sync.module';
import { IndexSyncService } from '../../src/core/database/index-sync.service';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { PasswordSetupToken } from '../../src/core/auth/schemas/password-setup-token.schema';
import { RefreshToken } from '../../src/core/auth/schemas/refresh-token.schema';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { PlatformLock } from '../../src/core/users/schemas/platform-lock.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { Appearance } from '../../src/modules/appearances/schemas/appearance.schema';
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { GameReport } from '../../src/modules/game-reports/schemas/game-report.schema';
import { Game } from '../../src/modules/games/schemas/game.schema';
import { PlayerIdentity } from '../../src/modules/players/identity/schemas/player-identity.schema';
import { Player } from '../../src/modules/players/schemas/player.schema';
import { RosterEntry } from '../../src/modules/rosters/schemas/roster-entry.schema';
import { Season } from '../../src/modules/seasons/schemas/season.schema';
import { TeamEntry } from '../../src/modules/team-entries/schemas/team-entry.schema';
import { Team } from '../../src/modules/teams/schemas/team.schema';
import { Tournament } from '../../src/modules/tournaments/schemas/tournament.schema';
import { Umpire } from '../../src/modules/umpires/schemas/umpire.schema';
import { Venue } from '../../src/modules/venues/schemas/venue.schema';
import { captureOutput } from '../helpers/cli-fixtures';

/**
 * The models AppModule registers in production (no ExampleModule there), core and domain. Add new ones
 * here. This spec lives outside `core/` because, like `src/sync-indexes.ts`, it loads the whole app.
 */
const PRODUCTION_MODELS = [
  Appearance.name,
  AuditLog.name,
  Category.name,
  Game.name,
  GameReport.name,
  Membership.name,
  Organization.name,
  PasswordSetupToken.name,
  PlatformLock.name,
  Player.name,
  PlayerIdentity.name,
  RefreshToken.name,
  RosterEntry.name,
  Season.name,
  Team.name,
  TeamEntry.name,
  Tournament.name,
  Umpire.name,
  User.name,
  Venue.name,
].sort((a, b) => a.localeCompare(b));

/** The context the `sync-indexes` entry point opens, in production, on the test database. */
describe('sync-indexes on AppModule in production (integration)', () => {
  let contexts: CommandContexts;
  let context: INestApplicationContext;
  let connection: Connection;
  let service: IndexSyncService;

  beforeAll(async () => {
    contexts = new CommandContexts(() => Promise.resolve(IndexSyncModule.forApp(AppModule)));
    context = await contexts.open();
    connection = context.get<Connection>(getConnectionToken(), { strict: false });
    service = context.get(IndexSyncService);
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await contexts.closeAll();
  });

  it('syncs exactly the models AppModule registers', () => {
    expect(service.modelNames()).toEqual(PRODUCTION_MODELS);
    expect(service.modelNames()).toEqual([...connection.modelNames()].sort((a, b) => a.localeCompare(b)));
  });

  async function collectionNames(): Promise<string[]> {
    const collections = await connection.listCollections();
    return collections.map((collection) => collection.name).sort();
  }

  it('opens the connection without building indexes or creating collections', () => {
    const config: unknown = connection.config;

    expect(config).toMatchObject({ autoIndex: false, autoCreate: false });
  });

  it('reports the missing indexes of a fresh database without writing, then creates them with --apply', async () => {
    const env = { ...process.env, CLI_ALLOW_PRODUCTION: 'true' };
    const diffOutput = captureOutput();
    const collectionsBefore = await collectionNames();

    const diffExit = await runSyncIndexes({
      env,
      argv: ['--allow-production'],
      output: diffOutput,
      connect: () => Promise.resolve(service),
    });
    const collectionsAfterDiff = await collectionNames();
    const applyExit = await runSyncIndexes({
      env,
      argv: ['--allow-production', '--apply'],
      output: captureOutput(),
      connect: () => Promise.resolve(service),
    });

    expect(collectionsBefore).toEqual([]);
    expect(diffExit).toBe(0);
    expect(collectionsAfterDiff).toEqual([]);
    expect(diffOutput.lines.info.at(-1)).toMatch(/^Differences: .* Run again with --apply to sync them\.$/);
    expect(applyExit).toBe(0);
    const users = connection.model(User.name).collection;
    expect(await collectionNames()).toContain(users.collectionName);
    expect(await users.indexExists('email_1')).toBe(true);
    // The partial unique index of the venue rule needs `--apply` in production like any other.
    const games = connection.model(Game.name).collection;
    expect(await games.indexExists('leagueId_1_venueId_1_startsAt_1')).toBe(true);
    expect(await games.indexExists('leagueId_1_umpires_1_startsAt_1')).toBe(true);
    expect(await games.indexExists('leagueId_1_scorerId_1_startsAt_1__id_1')).toBe(true);
    const reports = connection.model(GameReport.name).collection;
    expect(await reports.indexExists('leagueId_1_gameId_1_version_1')).toBe(true);
    expect(await reports.indexExists('leagueId_1_gameId_1')).toBe(true);
    const appearances = connection.model(Appearance.name).collection;
    expect(await appearances.indexExists('leagueId_1_gameId_1_playerId_1')).toBe(true);
    const after = await service.run('diff');
    expect(
      after.models.every((model) => model.status === 'ok' && model.toCreate.length + model.toDrop.length === 0),
    ).toBe(true);
  });
});
