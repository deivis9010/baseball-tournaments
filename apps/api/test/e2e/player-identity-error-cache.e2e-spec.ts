// A file of its own: the rate limit is low on purpose, to reach a 429 on an identity route.
import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { getConnectionToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection } from 'mongoose';
import request from 'supertest';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { UserRecord } from '../../src/core/users/users.types';
import { PlayersService } from '../../src/modules/players/players.service';
import { buildSyntheticCurp } from '../builders/curp.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildPlayerInput } from '../builders/player.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';

const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
/** Requests per client and minute; the next one answers 429. */
const LIMIT = 4;

describe('Error responses of the identity routes are not cacheable (e2e)', () => {
  let app: NestExpressApplication;
  let scorer: UserRecord;
  let revealPath: string;
  let searchPath: string;

  async function asScorer(test: request.Test): Promise<request.Response> {
    const { token } = await app.get(AccessTokenService).sign({ sub: scorer.id, tv: scorer.tokenVersion });
    return test.set('Authorization', `Bearer ${token}`);
  }

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: { ttlMs: 60_000, limit: LIMIT } } });
    const organizations = app.get(OrganizationsService);
    const leagueId = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    scorer = await app.get(UsersRepository).create(buildUserInput());
    await organizations.addMembership(leagueId, { userId: scorer.id, role: LEAGUE_ROLES.SCORER }, SYSTEM_CONTEXT);
    const playerId = (await app.get(PlayersService).create(leagueId, buildPlayerInput(), SYSTEM_CONTEXT)).id;
    revealPath = `/api/organizations/${leagueId}/players/${playerId}/identity/reveal`;
    searchPath = `/api/organizations/${leagueId}/players/search-by-curp`;
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  it('marks 401, 403 and 429 as no-store, although the guards reject them before the handler', async () => {
    const server = app.getHttpServer();

    const unauthenticated = await request(server).post(revealPath);
    const forbidden = [
      await asScorer(request(server).post(revealPath)),
      await asScorer(request(server).post(searchPath).send({ curp: buildSyntheticCurp() })),
    ];
    let limited = await request(server).post(revealPath);
    for (let attempt = 0; attempt < LIMIT && limited.status !== 429; attempt += 1) {
      limited = await request(server).post(revealPath);
    }

    expect([unauthenticated.status, ...forbidden.map(({ status }) => status), limited.status]).toEqual([
      401, 403, 403, 429,
    ]);
    for (const response of [unauthenticated, ...forbidden, limited]) {
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });
});
