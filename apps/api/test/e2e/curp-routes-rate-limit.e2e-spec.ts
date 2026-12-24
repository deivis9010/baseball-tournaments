import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PLAYER_IDENTITY_SET_RATE_LIMIT } from '../../src/modules/players/identity/player-identity.controller';
import { ROSTER_PROPOSE_RATE_LIMIT } from '../../src/modules/rosters/rosters.controller';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const ROSTER_PATH = `/api/organizations/${MISSING_ID}/tournaments/${MISSING_ID}/team-entries/${MISSING_ID}/roster-entries`;
const IDENTITY_PATH = `/api/organizations/${MISSING_ID}/players/${MISSING_ID}/identity`;

/**
 * The routes that tell whether a CURP is registered have a limit of their own, whatever the global one.
 * Each test sends without a token: the throttler runs before the session guard, so each request counts.
 */
describe('CURP routes rate limit (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED } });
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 429 RATE_LIMIT_EXCEEDED once a client went over the proposal limit', async () => {
    const server = app.getHttpServer();
    for (let sent = 0; sent < ROSTER_PROPOSE_RATE_LIMIT.limit; sent += 1) {
      await request(server).post(ROSTER_PATH).send({}).expect(401);
    }

    const response = await request(server).post(ROSTER_PATH).send({});

    expect(response.status).toBe(429);
    expectErrorBody(response.body as unknown, 'RATE_LIMIT_EXCEEDED');
  });

  it('answers 429 RATE_LIMIT_EXCEEDED once a client went over the CURP save limit, apart from the proposals', async () => {
    const server = app.getHttpServer();
    for (let sent = 0; sent < PLAYER_IDENTITY_SET_RATE_LIMIT.limit; sent += 1) {
      await request(server).put(IDENTITY_PATH).send({}).expect(401);
    }

    const response = await request(server).put(IDENTITY_PATH).send({});
    const read = await request(server).get(IDENTITY_PATH);

    expect(response.status).toBe(429);
    expectErrorBody(response.body as unknown, 'RATE_LIMIT_EXCEEDED');
    expect(read.status).toBe(401);
  });
});
