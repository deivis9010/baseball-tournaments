import { CURP_NOTICE_VERSION, LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { UserRecord } from '../../src/core/users/users.types';
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { PlayerIdentity } from '../../src/modules/players/identity/schemas/player-identity.schema';
import { Player } from '../../src/modules/players/schemas/player.schema';
import { RosterEntry } from '../../src/modules/rosters/schemas/roster-entry.schema';
import { Season } from '../../src/modules/seasons/schemas/season.schema';
import { TeamEntry } from '../../src/modules/team-entries/schemas/team-entry.schema';
import { Team } from '../../src/modules/teams/schemas/team.schema';
import { Tournament } from '../../src/modules/tournaments/schemas/tournament.schema';
import { TournamentsService } from '../../src/modules/tournaments/tournaments.service';
import { buildCategoryInput } from '../builders/category.builder';
import { buildSyntheticCurp } from '../builders/curp.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildTeamInput } from '../builders/team.builder';
import { buildTournamentInput, type TournamentReferences } from '../builders/tournament.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';
import { UNTHROTTLED } from '../helpers/unthrottled';

const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const CURP = buildSyntheticCurp({ birthDate: '900615' });
const OTHER_CURP = buildSyntheticCurp({ birthDate: '910615' });
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const REJECTION = 'Fake reason: the player did not sign the form';
const RELEASE_REASON = 'Fake reason: the player moved to another city';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function idOf(body: unknown): string {
  if (!isRecord(body) || typeof body.id !== 'string') throw new Error('expected a body with an id');
  return body.id;
}

function itemsOf(body: unknown): Record<string, unknown>[] {
  if (!isRecord(body) || !Array.isArray(body.items)) throw new Error('expected a page body');
  return (body.items as unknown[]).filter(isRecord);
}

describe('Roster releases and history (e2e)', () => {
  let app: NestExpressApplication;
  let rosterModel: Model<RosterEntry>;
  let tournamentModel: Model<Tournament>;
  let auditLogModel: Model<AuditLog>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let leagueA: string;
  let leagueB: string;
  let references: TournamentReferences;
  let board: UserRecord;
  let scorer: UserRecord;
  let boardOfB: UserRecord;
  let manager: UserRecord;
  let otherManager: UserRecord;
  let tournamentId: string;
  let teamA: string;
  let teamB: string;
  let entryA: string;
  let entryB: string;

  async function send(
    method: 'get' | 'post' | 'put' | 'patch',
    path: string,
    payload?: object,
    user: UserRecord | null = board,
  ): Promise<request.Response> {
    const test = request(app.getHttpServer())[method](path);
    if (user !== null) {
      const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
      test.set('Authorization', `Bearer ${token}`);
    }
    return payload === undefined ? test : test.send(payload);
  }

  function under(organizationId: string, resource: string): string {
    return `/api/organizations/${organizationId}/${resource}`;
  }

  function rosterOf(entry: string, tournament = tournamentId, organizationId = leagueA): string {
    return `${under(organizationId, 'tournaments')}/${tournament}/team-entries/${entry}/roster-entries`;
  }

  function statusOf(entry: string, id: string, tournament = tournamentId): string {
    return `${rosterOf(entry, tournament)}/${id}/status`;
  }

  async function memberWith(role: string, organizationId: string, teamId?: string): Promise<UserRecord> {
    const user = await users.create(buildUserInput());
    await organizations.addMembership(
      organizationId,
      { userId: user.id, role, ...(teamId === undefined ? {} : { scope: { type: 'team', id: teamId } }) },
      SYSTEM_CONTEXT,
    );
    return user;
  }

  async function createTournament(): Promise<string> {
    const response = await send('post', under(leagueA, 'tournaments'), buildTournamentInput(references));
    expect(response.status).toBe(201);
    return idOf(response.body as unknown);
  }

  async function createTeam(): Promise<string> {
    const response = await send('post', under(leagueA, 'teams'), buildTeamInput());
    expect(response.status).toBe(201);
    return idOf(response.body as unknown);
  }

  async function register(team: string, tournament = tournamentId): Promise<string> {
    const response = await send('post', `${under(leagueA, 'tournaments')}/${tournament}/team-entries`, {
      teamId: team,
    });
    expect(response.status).toBe(201);
    return idOf(response.body as unknown);
  }

  /** Proposes a player (the board by default) and answers the new entry's id. */
  async function propose(
    entry: string,
    payload: object,
    user: UserRecord = board,
    tournament = tournamentId,
  ): Promise<{ id: string; playerId: string | null }> {
    const response = await send('post', rosterOf(entry, tournament), payload, user);
    expect(response.status).toBe(201);
    const body = response.body as { id: string; playerId: string | null };
    return { id: body.id, playerId: body.playerId };
  }

  function existing(playerId: string, number = 7): object {
    return { playerId, number, positions: [] };
  }

  function withCurp(curp: string, number = 7): object {
    return {
      newPlayer: {
        firstName: 'Jugador',
        lastName: 'Decidido',
        curp,
        noticeVersion: CURP_NOTICE_VERSION,
        noticeAccepted: true,
      },
      number,
      positions: [],
    };
  }

  /** Sends and checks the status, for the steps that set a test up. */
  async function sendOk(method: 'patch' | 'post', path: string, payload: object, status = 200): Promise<void> {
    const response = await send(method, path, payload);
    expect(response.status).toBe(status);
  }

  const APPROVE = { status: 'approved', revision: 1 } as const;
  const REJECT = { status: 'rejected', revision: 1, reason: REJECTION } as const;

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED }, providers: [UNTHROTTLED] });
    rosterModel = app.get<Model<RosterEntry>>(getModelToken(RosterEntry.name));
    tournamentModel = app.get<Model<Tournament>>(getModelToken(Tournament.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    await Promise.all(
      [
        RosterEntry.name,
        Player.name,
        PlayerIdentity.name,
        TeamEntry.name,
        Team.name,
        Tournament.name,
        Season.name,
        Category.name,
        Organization.name,
        Membership.name,
        User.name,
        AuditLog.name,
      ].map((name) => app.get<Model<unknown>>(getModelToken(name)).syncIndexes()),
    );
    leagueA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    leagueB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    board = await memberWith(LEAGUE_ROLES.BOARD, leagueA);
    scorer = await memberWith(LEAGUE_ROLES.SCORER, leagueA);
    boardOfB = await memberWith(LEAGUE_ROLES.BOARD, leagueB);
    const season = await send('post', under(leagueA, 'seasons'), { year: 2026 });
    const category = await send('post', under(leagueA, 'categories'), buildCategoryInput());
    references = { seasonId: idOf(season.body as unknown), categoryId: idOf(category.body as unknown) };
  });

  beforeEach(async () => {
    await Promise.all([
      rosterModel.deleteMany({}),
      app.get<Model<Player>>(getModelToken(Player.name)).deleteMany({}),
      app.get<Model<PlayerIdentity>>(getModelToken(PlayerIdentity.name)).deleteMany({}),
      tournamentModel.deleteMany({}),
      app.get<Model<TeamEntry>>(getModelToken(TeamEntry.name)).deleteMany({}),
      auditLogModel.collection.deleteMany({}),
    ]);
    tournamentId = await createTournament();
    teamA = await createTeam();
    teamB = await createTeam();
    entryA = await register(teamA);
    entryB = await register(teamB);
    manager = await memberWith(LEAGUE_ROLES.MANAGER, leagueA, teamA);
    otherManager = await memberWith(LEAGUE_ROLES.MANAGER, leagueA, teamB);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });
  const RELEASE = { status: 'released', revision: 2, reason: RELEASE_REASON } as const;

  /** Proposes and approves a player with a CURP on a team entry; answers the entry and player ids. */
  async function approved(
    entry: string,
    curp = CURP,
    number = 7,
    tournament = tournamentId,
  ): Promise<{ id: string; playerId: string }> {
    const { id, playerId } = await propose(entry, withCurp(curp, number), board, tournament);
    await sendOk('patch', statusOf(entry, id, tournament), APPROVE);
    if (playerId === null) throw new Error('expected the board to see the player');
    return { id, playerId };
  }

  function historyOf(playerId: string, organizationId = leagueA): string {
    return `${under(organizationId, 'players')}/${playerId}/roster-entries`;
  }

  async function changeSettings(tournament: string, changes: object): Promise<void> {
    await sendOk('patch', `${under(leagueA, 'tournaments')}/${tournament}/settings`, {
      changes,
      reason: 'Fake reason: agreed by the board',
    });
  }

  describe('release', () => {
    it('lets the board release an approved entry with the reason and the dates, recorded without the text', async () => {
      const { id } = await approved(entryA);

      const response = await send('patch', statusOf(entryA, id), { ...RELEASE, reason: ` ${RELEASE_REASON} ` });

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const body = response.body as { from: unknown; to: unknown };
      expect(response.body).toMatchObject({
        id,
        status: 'released',
        active: false,
        revision: 3,
        releaseReason: RELEASE_REASON,
        rejectionReason: null,
      });
      expect(body.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(body.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const stored = await rosterModel.findOne({ _id: id }).lean().exec();
      expect(stored).toMatchObject({ reason: RELEASE_REASON, active: false });
      expect(String(stored?.releasedBy)).toBe(board.id);
      expect(stored?.releasedAt).toBeInstanceOf(Date);
      const audit = await auditLogModel.find({ action: 'rosterEntry.released' }).lean().exec();
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ entityType: 'rosterEntry', changedFields: ['status', 'reason', 'to'] });
      expect(audit[0]).not.toHaveProperty('reason');
      expect(JSON.stringify(audit)).not.toContain(RELEASE_REASON);
    });

    it("lets the team's manager release an approved entry, but not approve or reject one", async () => {
      const { id } = await approved(entryA);
      const proposal = await propose(entryA, withCurp(OTHER_CURP, 8), manager);

      const release = await send('patch', statusOf(entryA, id), RELEASE, manager);
      const approve = await send('patch', statusOf(entryA, proposal.id), APPROVE, manager);
      const reject = await send('patch', statusOf(entryA, proposal.id), REJECT, manager);

      expect(release.status).toBe(200);
      expect(release.body).toMatchObject({ status: 'released', releaseReason: RELEASE_REASON });
      expect([approve.status, reject.status]).toEqual([403, 403]);
      expect(await rosterModel.countDocuments({ _id: proposal.id, status: 'proposed' })).toBe(1);
    });

    it('answers 401 without a session and 403 to a scorer, a manager of another team and the board of another league', async () => {
      const { id } = await approved(entryA);
      const path = statusOf(entryA, id);

      const statuses = [
        (await send('patch', path, RELEASE, null)).status,
        (await send('patch', path, RELEASE, scorer)).status,
        (await send('patch', path, RELEASE, otherManager)).status,
        (await send('patch', path, RELEASE, boardOfB)).status,
      ];

      expect(statuses).toEqual([401, 403, 403, 403]);
      expect(await rosterModel.countDocuments({ _id: id, status: 'approved' })).toBe(1);
    });

    it('answers 404 for an entry of another league, another team entry or that does not exist', async () => {
      const { id } = await approved(entryA);

      const otherLeague = await send(
        'patch',
        `${rosterOf(entryA, tournamentId, leagueB)}/${id}/status`,
        RELEASE,
        boardOfB,
      );
      const otherTeam = await send('patch', statusOf(entryB, id), RELEASE);
      const missing = await send('patch', statusOf(entryA, new Types.ObjectId().toHexString()), RELEASE);

      expect(otherLeague.status).toBe(404);
      expect(otherTeam.body).toStrictEqual({ code: 'ROSTER_ENTRY_NOT_FOUND' });
      expect(missing.body).toStrictEqual({ code: 'ROSTER_ENTRY_NOT_FOUND' });
      expect(await rosterModel.countDocuments({ _id: id, status: 'approved' })).toBe(1);
    });

    it('answers 409 ROSTER_ENTRY_REVISION_CONFLICT to a stale revision and changes nothing', async () => {
      const { id } = await approved(entryA);

      const response = await send('patch', statusOf(entryA, id), { ...RELEASE, revision: 1 }, manager);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_ENTRY_REVISION_CONFLICT' });
      expect(await rosterModel.countDocuments({ _id: id, status: 'approved', revision: 2 })).toBe(1);
    });

    it('answers 409 TOURNAMENT_CLOSED in a finished tournament and changes nothing', async () => {
      const { id } = await approved(entryA);
      await tournamentModel.updateOne({ _id: tournamentId }, { $set: { status: 'finished' } }).exec();

      const response = await send('patch', statusOf(entryA, id), RELEASE, manager);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
      expect(await rosterModel.countDocuments({ _id: id, status: 'approved' })).toBe(1);
      expect(await auditLogModel.countDocuments({ action: 'rosterEntry.released' })).toBe(0);
    });

    it('answers 409 ROSTER_STATUS_TRANSITION_INVALID to a release of a proposed entry and to any change of a released one', async () => {
      const proposal = await propose(entryA, withCurp(OTHER_CURP, 8));
      const { id } = await approved(entryA);
      await sendOk('patch', statusOf(entryA, id), RELEASE);

      const ofProposed = await send('patch', statusOf(entryA, proposal.id), { ...RELEASE, revision: 1 });
      const again = await send('patch', statusOf(entryA, id), { ...RELEASE, revision: 3 });
      const approve = await send('patch', statusOf(entryA, id), { ...APPROVE, revision: 3 });

      for (const response of [ofProposed, again, approve]) {
        expect(response.status).toBe(409);
        expect(response.body).toStrictEqual({ code: 'ROSTER_STATUS_TRANSITION_INVALID' });
      }
    });

    it.each([
      [{ status: 'released', revision: 2 }, 'requiredToRelease'],
      [{ ...RELEASE, reason: '   ' }, undefined],
      [{ ...RELEASE, reason: 'x'.repeat(301) }, undefined],
      [{ ...RELEASE, curpExceptionReason: 'Fake' }, 'notForDecision'],
    ])('answers 400 VALIDATION_FAILED for %j', async (payload, constraint) => {
      const { id } = await approved(entryA);

      const response = await send('patch', statusOf(entryA, id), payload, manager);

      expect(response.status).toBe(400);
      const details = expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details as {
        fields: { constraints: string[] }[];
      };
      if (constraint !== undefined) expect(details.fields[0]?.constraints).toEqual([constraint]);
      expect(await rosterModel.countDocuments({ _id: id, status: 'approved' })).toBe(1);
    });

    it('frees the number: another player may be proposed and approved with it', async () => {
      const { id } = await approved(entryA, CURP, 7);
      const taken = await send('post', rosterOf(entryA), withCurp(OTHER_CURP, 7), manager);
      expect((await send('patch', statusOf(entryA, id), RELEASE, manager)).status).toBe(200);

      const next = await propose(entryA, withCurp(OTHER_CURP, 7), manager);
      const approve = await send('patch', statusOf(entryA, next.id), APPROVE);

      expect(taken.body).toStrictEqual({ code: 'ROSTER_NUMBER_TAKEN' });
      expect(approve.status).toBe(200);
      expect(approve.body).toMatchObject({ number: 7, status: 'approved' });
    });

    it('with transfersPerPlayer 0 keeps a released player off another team, but lets the same team take it back', async () => {
      const { id, playerId } = await approved(entryA);
      expect((await send('patch', statusOf(entryA, id), RELEASE, manager)).status).toBe(200);

      const otherTeam = await send('post', rosterOf(entryB), existing(playerId), otherManager);
      const sameTeam = await send('post', rosterOf(entryA), existing(playerId, 9), manager);
      const approve = await send('patch', statusOf(entryA, idOf(sameTeam.body as unknown)), APPROVE);

      expect(otherTeam.status).toBe(409);
      expect(otherTeam.body).toStrictEqual({ code: 'ROSTER_TRANSFER_LIMIT_REACHED' });
      expect(sameTeam.status).toBe(201);
      expect(approve.status).toBe(200);
    });

    it('with transfersPerPlayer 1 lets a released player join another team', async () => {
      await changeSettings(tournamentId, { transfersPerPlayer: 1 });
      const { id, playerId } = await approved(entryA);
      await sendOk('patch', statusOf(entryA, id), RELEASE);

      const otherTeam = await send('post', rosterOf(entryB), existing(playerId), otherManager);

      expect(otherTeam.status).toBe(201);
    });

    it('lists the released entry in the roster with its reason for the team', async () => {
      const { id } = await approved(entryA);
      await sendOk('patch', statusOf(entryA, id), RELEASE);

      const roster = await send('get', rosterOf(entryA), undefined, manager);

      expect(itemsOf(roster.body as unknown)[0]).toMatchObject({
        id,
        status: 'released',
        releaseReason: RELEASE_REASON,
        rejectionReason: null,
      });
    });
  });

  describe('player history', () => {
    /**
     * A player approved on team B in the first tournament, then proposed again by CURP by team A's
     * manager in a second tournament: that entry is linked by CURP and hidden until approved.
     */
    async function linkedSetup(): Promise<{
      playerId: string;
      onB: string;
      linked: string;
      other: string;
      otherEntry: string;
    }> {
      const onB = await approved(entryB);
      const other = await createTournament();
      const otherEntry = await register(teamA, other);
      const linked = await propose(otherEntry, withCurp(CURP), manager, other);
      return { playerId: onB.playerId, onB: onB.id, linked: linked.id, other, otherEntry };
    }

    function idsOf(response: request.Response): string[] {
      return itemsOf(response.body as unknown).map((item) => String(item.id));
    }

    it('gives the board every entry, newest first, with the tournament and team names and the dates', async () => {
      const { playerId, onB, linked } = await linkedSetup();

      const response = await send('get', historyOf(playerId));

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(idsOf(response)).toEqual([linked, onB]);
      expect(response.body).toMatchObject({ total: 2, page: 1 });
      const [, first] = itemsOf(response.body as unknown);
      expect(first).toMatchObject({
        teamId: teamB,
        status: 'approved',
        team: { id: teamB },
        tournament: { id: tournamentId },
      });
      expect(typeof (first?.team as { name: unknown }).name).toBe('string');
      expect(typeof (first?.tournament as { name: unknown }).name).toBe('string');
      expect(first?.from).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    });

    it('hides the entry linked by CURP from a scorer, and gives each manager only its own teams', async () => {
      const { playerId, onB } = await linkedSetup();

      const forScorer = await send('get', historyOf(playerId), undefined, scorer);
      const forManager = await send('get', historyOf(playerId), undefined, manager);
      const forOther = await send('get', historyOf(playerId), undefined, otherManager);

      expect(idsOf(forScorer)).toEqual([onB]);
      expect(idsOf(forManager)).toEqual([]);
      expect(forManager.body).toMatchObject({ total: 0 });
      expect(idsOf(forOther)).toEqual([onB]);
      expect(forOther.text).not.toContain('curpExceptionReason":"');
    });

    it('shows the linked entry to the manager once approved, and keeps it named once released', async () => {
      const { playerId, linked, other, otherEntry } = await linkedSetup();
      await sendOk('patch', statusOf(otherEntry, linked, other), APPROVE);

      const approvedView = await send('get', historyOf(playerId), undefined, manager);
      await sendOk('patch', statusOf(otherEntry, linked, other), RELEASE);
      const releasedView = await send('get', historyOf(playerId), undefined, manager);
      const roster = await send('get', rosterOf(otherEntry, other), undefined, manager);

      expect(idsOf(approvedView)).toEqual([linked]);
      expect(itemsOf(releasedView.body as unknown)[0]).toMatchObject({
        id: linked,
        status: 'released',
        playerId,
        releaseReason: RELEASE_REASON,
      });
      expect(itemsOf(roster.body as unknown)[0]).toMatchObject({ playerId, player: { id: playerId } });
    });

    it('answers 404 PLAYER_NOT_FOUND for a player of another league or that does not exist, and 403 to another league', async () => {
      const { playerId } = await approved(entryA);

      const otherLeague = await send('get', historyOf(playerId, leagueB), undefined, boardOfB);
      const missing = await send('get', historyOf(new Types.ObjectId().toHexString()));
      const foreign = await send('get', historyOf(playerId), undefined, boardOfB);
      const anonymous = await send('get', historyOf(playerId), undefined, null);

      expect(otherLeague.status).toBe(404);
      expect(otherLeague.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
      expect(missing.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
      expect([foreign.status, anonymous.status]).toEqual([403, 401]);
    });

    it('pages the history', async () => {
      const { id, playerId } = await approved(entryA);
      await sendOk('patch', statusOf(entryA, id), RELEASE);
      const again = await propose(entryA, existing(playerId, 9));

      const first = await send('get', `${historyOf(playerId)}?page=1&limit=1`);
      const second = await send('get', `${historyOf(playerId)}?page=2&limit=1`);

      expect(idsOf(first)).toEqual([again.id]);
      expect(idsOf(second)).toEqual([id]);
      expect(second.body).toMatchObject({ total: 2, page: 2, limit: 1 });
    });
  });

  describe('concurrency and edge cases', () => {
    /**
     * Makes the first lock of `tournament` by the request under test wait, after its snapshot is taken,
     * until `meanwhile` has committed; the requests `meanwhile` sends and later attempts run untouched.
     */
    function interleaveBeforeLocking(
      tournament: string,
      meanwhile: () => Promise<unknown>,
    ): { attempts: () => number } {
      const tournaments = app.get(TournamentsService);
      const original = tournaments.lockOpenTournament.bind(tournaments);
      let attempts = 0;
      let interleaving = false;
      jest.spyOn(tournaments, 'lockOpenTournament').mockImplementation(async (leagueId, id, session) => {
        if (id === tournament && !interleaving) {
          attempts += 1;
          if (attempts === 1) {
            interleaving = true;
            await meanwhile();
            interleaving = false;
          }
        }
        return original(leagueId, id, session);
      });
      return { attempts: () => attempts };
    }

    it('approves a number freed by a release that committed while the approval ran', async () => {
      const first = await approved(entryA, CURP, 9);
      const second = await propose(entryA, withCurp(OTHER_CURP, 10));
      await rosterModel.updateOne({ _id: second.id }, { $set: { number: 9 } }).exec();
      const guard = interleaveBeforeLocking(tournamentId, () =>
        send('patch', statusOf(entryA, first.id), RELEASE, manager).then(({ status }) => {
          expect(status).toBe(200);
        }),
      );

      const response = await send('patch', statusOf(entryA, second.id), APPROVE);

      expect(guard.attempts()).toBe(2);
      expect(response.status).toBe(200);
      expect(await rosterModel.countDocuments({ status: 'approved', number: 9 }).exec()).toBe(1);
    });

    it('answers 409 ROSTER_ENTRY_REVISION_CONFLICT to a release when another one committed while it ran', async () => {
      const { id } = await approved(entryA);
      const guard = interleaveBeforeLocking(tournamentId, () => sendOk('patch', statusOf(entryA, id), RELEASE));

      const response = await send('patch', statusOf(entryA, id), RELEASE, manager);

      expect(guard.attempts()).toBe(2);
      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_ENTRY_REVISION_CONFLICT' });
      expect(await auditLogModel.countDocuments({ action: 'rosterEntry.released' }).exec()).toBe(1);
    });

    it('lets only one of two simultaneous releases of the same entry succeed', async () => {
      const { id } = await approved(entryA);

      const responses = await Promise.all([
        send('patch', statusOf(entryA, id), RELEASE),
        send('patch', statusOf(entryA, id), RELEASE, manager),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(await auditLogModel.countDocuments({ action: 'rosterEntry.released' }).exec()).toBe(1);
    });

    it.each([
      [0, 409, { code: 'ROSTER_TRANSFER_LIMIT_REACHED' }],
      [1, 201, expect.objectContaining({ status: 'proposed' })],
    ])(
      'with transfersPerPlayer %d answers %d to a proposal on another team when the release committed while it ran',
      async (transfers, status, body) => {
        if (transfers > 0) await changeSettings(tournamentId, { transfersPerPlayer: transfers });
        const { id, playerId } = await approved(entryA);
        const guard = interleaveBeforeLocking(tournamentId, () => sendOk('patch', statusOf(entryA, id), RELEASE));

        const response = await send('post', rosterOf(entryB), existing(playerId), otherManager);

        expect(guard.attempts()).toBe(2);
        expect(response.status).toBe(status);
        expect(response.body).toEqual(body);
      },
    );

    it('with transfersPerPlayer 1 lets a released player change team once, then only back to a team it was on', async () => {
      await changeSettings(tournamentId, { transfersPerPlayer: 1 });
      const entryC = await register(await createTeam());
      const first = await approved(entryA);
      await sendOk('patch', statusOf(entryA, first.id), RELEASE);
      const onB = await propose(entryB, existing(first.playerId));
      await sendOk('patch', statusOf(entryB, onB.id), APPROVE);
      await sendOk('patch', statusOf(entryB, onB.id), RELEASE);

      const third = await send('post', rosterOf(entryC), existing(first.playerId), board);
      const back = await send('post', rosterOf(entryA), existing(first.playerId, 9), manager);

      expect(third.status).toBe(409);
      expect(third.body).toStrictEqual({ code: 'ROSTER_TRANSFER_LIMIT_REACHED' });
      expect(back.status).toBe(201);
    });

    it.each([
      [{ ...RELEASE, to: '2026-01-01' }, 'to'],
      [{ ...RELEASE, from: '2026-01-01' }, 'from'],
      [{ ...RELEASE, releasedBy: '665f1c2e8a1b2c3d4e5f0000' }, 'releasedBy'],
      [{ ...RELEASE, number: 1 }, 'number'],
      [{ ...RELEASE, active: true }, 'active'],
    ])('answers 400 VALIDATION_FAILED to a release with %j and changes nothing', async (payload, field) => {
      const { id } = await approved(entryA);

      const response = await send('patch', statusOf(entryA, id), payload, manager);

      expect(response.status).toBe(400);
      const details = expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details as {
        fields: { field: string }[];
      };
      expect(details.fields.map((item) => item.field)).toContain(field);
      expect(await rosterModel.countDocuments({ _id: id, status: 'approved', number: 7 }).exec()).toBe(1);
    });

    it('answers the history with the ids of the route in uppercase', async () => {
      const { id, playerId } = await approved(entryA);

      const response = await send('get', historyOf(playerId.toUpperCase(), leagueA.toUpperCase()), undefined, manager);

      expect(response.status).toBe(200);
      expect(itemsOf(response.body as unknown).map((item) => item.id)).toEqual([id]);
    });

    it('answers an empty page beyond the end of the history, with the total', async () => {
      const { playerId } = await approved(entryA);

      const response = await send('get', `${historyOf(playerId)}?page=3&limit=1`);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ items: [], total: 1, page: 3, limit: 1 });
    });

    it('shows the team its reasons in the history but never the exception reason, which only the board reads', async () => {
      const exception = 'Fake reason: paperwork pending';
      const proposal = await propose(entryA, {
        newPlayer: { firstName: 'Sin', lastName: 'Curp' },
        number: 4,
        positions: [],
      });
      await sendOk('patch', statusOf(entryA, proposal.id), { ...APPROVE, curpExceptionReason: exception });
      await sendOk('patch', statusOf(entryA, proposal.id), RELEASE);
      const playerId = proposal.playerId ?? '';

      const forManager = await send('get', historyOf(playerId), undefined, manager);
      const forScorer = await send('get', historyOf(playerId), undefined, scorer);
      const forBoard = await send('get', historyOf(playerId));

      for (const response of [forManager, forScorer]) {
        expect(itemsOf(response.body as unknown)[0]).toMatchObject({
          releaseReason: RELEASE_REASON,
          curpExceptionReason: null,
        });
        expect(response.text).not.toContain(exception);
      }
      expect(itemsOf(forBoard.body as unknown)[0]).toMatchObject({ curpExceptionReason: exception });
    });

    it('answers a manager the same on the identity of a player it released, linked by CURP, as on a foreign one', async () => {
      await approved(entryB);
      const other = await createTournament();
      const otherEntry = await register(teamA, other);
      const linked = await propose(otherEntry, withCurp(CURP), manager, other);
      await sendOk('patch', statusOf(otherEntry, linked.id, other), APPROVE);
      await sendOk('patch', statusOf(otherEntry, linked.id, other), RELEASE);
      const stored = await rosterModel.findOne({ _id: linked.id }).lean().exec();
      const foreign = await propose(entryB, {
        newPlayer: { firstName: 'Ajeno', lastName: 'Fake' },
        number: 3,
        positions: [],
      });
      const body = { curp: OTHER_CURP, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true };

      const released = await send(
        'put',
        `${under(leagueA, 'players')}/${String(stored?.playerId)}/identity`,
        body,
        manager,
      );
      const unrelated = await send(
        'put',
        `${under(leagueA, 'players')}/${foreign.playerId ?? ''}/identity`,
        body,
        manager,
      );

      expect([released.status, unrelated.status]).toEqual([403, 403]);
      expect(released.text).toBe(unrelated.text);
    });

    it('keeps the release reason out of the audit log', async () => {
      const { id } = await approved(entryA);

      await sendOk('patch', statusOf(entryA, id), RELEASE);

      const audit = await auditLogModel.find({ action: 'rosterEntry.released' }).lean().exec();
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ entityType: 'rosterEntry', changedFields: ['status', 'reason', 'to'] });
      expect(JSON.stringify(audit)).not.toContain('moved to another city');
    });
  });
});
