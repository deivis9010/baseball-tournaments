import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Controller, Get } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection, Model } from 'mongoose';
import request from 'supertest';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import type { AuthenticatedUser } from '../../src/core/auth/authenticated-user';
import { Authenticated } from '../../src/core/auth/decorators/access-policy.decorators';
import { CurrentUser } from '../../src/core/auth/decorators/current-user.decorator';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';

/** Test-only routes: one forgot its access policy, the other only needs a session. */
@Controller('fake-access')
class FakeAccessController {
  @Get('forgotten')
  forgotten(): { reached: true } {
    return { reached: true };
  }

  @Get('me')
  @Authenticated()
  me(@CurrentUser() user: AuthenticatedUser): { id: string } {
    return { id: user.id };
  }
}

describe('Access policies (e2e)', () => {
  let app: NestExpressApplication;
  let token: string;
  let userId: string;

  beforeAll(async () => {
    app = await createTestApp({ controllers: [FakeAccessController] });
    await app.get<Model<User>>(getModelToken(User.name)).syncIndexes();
    const user = await app.get(UsersRepository).create(buildUserInput());
    userId = user.id;
    ({ token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion }));
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  it('answers 500 INTERNAL_ERROR and never runs a route without an access policy (fail closed)', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/fake-access/forgotten')
      .set('Authorization', `Bearer ${token}`);

    const body: unknown = response.body;
    expect(response.status).toBe(500);
    expect(body).toStrictEqual({ code: 'INTERNAL_ERROR' });
  });

  it('answers 401 UNAUTHENTICATED on a route without an access policy when there is no session', async () => {
    const response = await request(app.getHttpServer()).get('/api/fake-access/forgotten');

    expect(response.status).toBe(401);
  });

  it('lets any signed-in account reach an @Authenticated route and hands it to @CurrentUser()', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/fake-access/me')
      .set('Authorization', `Bearer ${token}`);

    const body: unknown = response.body;
    expect(response.status).toBe(200);
    expect(body).toStrictEqual({ id: userId });
  });
});
