import { beforeEach, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { decodeJwt, decodeProtectedHeader, type JWTPayload, SignJWT, UnsecuredJWT } from 'jose';
import { AppError } from '../../../../src/common/errors/app-error';
import { Clock } from '../../../../src/common/time/clock';
import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  AccessTokenService,
} from '../../../../src/core/auth/access-token.service';
import { AppConfigService } from '../../../../src/core/config/app-config.service';
import { FAKE_CLOCK_START, FakeClock } from '../../../helpers/fake-clock';

/** Test-only fake secrets (never real keys). */
const FAKE_SECRET = 'test-only-fake-access-secret-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER_FAKE_SECRET = 'test-only-other-fake-secret-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const TTL_SECONDS = 900;
const FAKE_USER_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const START_SECONDS = Math.floor(FAKE_CLOCK_START.getTime() / 1_000);

const encode = (secret: string): Uint8Array => new TextEncoder().encode(secret);

/** A token signed by hand, valid by default; each test breaks one thing. */
function craft(
  payload: JWTPayload = { tv: 0 },
  options: { secret?: string; alg?: string; iss?: string; aud?: string; sub?: string; exp?: number } = {},
): Promise<string> {
  const jwt = new SignJWT(payload)
    .setProtectedHeader({ alg: options.alg ?? 'HS256' })
    .setIssuer(options.iss ?? ACCESS_TOKEN_ISSUER)
    .setAudience(options.aud ?? ACCESS_TOKEN_AUDIENCE)
    .setIssuedAt(START_SECONDS)
    .setExpirationTime(options.exp ?? START_SECONDS + TTL_SECONDS);
  if (!('sub' in payload)) jwt.setSubject(options.sub ?? FAKE_USER_ID);
  return jwt.sign(encode(options.secret ?? FAKE_SECRET));
}

async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

function base64urlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

describe('AccessTokenService', () => {
  let clock: FakeClock;
  let service: AccessTokenService;

  beforeEach(async () => {
    clock = new FakeClock();
    const config: Pick<AppConfigService, 'accessToken'> = {
      accessToken: { secret: FAKE_SECRET, ttlSeconds: TTL_SECONDS },
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        AccessTokenService,
        { provide: Clock, useValue: clock },
        { provide: AppConfigService, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(AccessTokenService);
  });

  async function expectUnauthenticated(token: string): Promise<void> {
    const error = await errorOf(service.verify(token));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
  }

  describe('sign', () => {
    it('signs only sub, tv, iat, exp, iss and aud with HS256 and the clock time', async () => {
      const { token, expiresIn } = await service.sign({ sub: FAKE_USER_ID, tv: 3 });

      expect(expiresIn).toBe(TTL_SECONDS);
      expect(decodeProtectedHeader(token)).toEqual({ alg: 'HS256', typ: 'JWT' });
      expect(decodeJwt(token)).toEqual({
        sub: FAKE_USER_ID,
        tv: 3,
        iat: START_SECONDS,
        exp: START_SECONDS + TTL_SECONDS,
        iss: ACCESS_TOKEN_ISSUER,
        aud: ACCESS_TOKEN_AUDIENCE,
      });
    });

    it('round-trips through verify', async () => {
      const { token } = await service.sign({ sub: FAKE_USER_ID, tv: 2 });

      expect(await service.verify(token)).toEqual({ sub: FAKE_USER_ID, tv: 2 });
    });
  });

  describe('verify', () => {
    it('accepts a token one second before it expires', async () => {
      const { token } = await service.sign({ sub: FAKE_USER_ID, tv: 0 });
      clock.advanceMs((TTL_SECONDS - 1) * 1_000);

      expect(await service.verify(token)).toEqual({ sub: FAKE_USER_ID, tv: 0 });
    });

    it('rejects an expired token', async () => {
      const { token } = await service.sign({ sub: FAKE_USER_ID, tv: 0 });
      clock.advanceMs(TTL_SECONDS * 1_000);

      await expectUnauthenticated(token);
    });

    it('rejects a token with alg none', async () => {
      const token = new UnsecuredJWT({ tv: 0 })
        .setSubject(FAKE_USER_ID)
        .setIssuer(ACCESS_TOKEN_ISSUER)
        .setAudience(ACCESS_TOKEN_AUDIENCE)
        .setIssuedAt(START_SECONDS)
        .setExpirationTime(START_SECONDS + TTL_SECONDS)
        .encode();

      await expectUnauthenticated(token);
    });

    it('rejects a token signed with the same secret but another algorithm', async () => {
      await expectUnauthenticated(await craft({ tv: 0 }, { alg: 'HS512' }));
    });

    it('rejects a token signed with another key', async () => {
      await expectUnauthenticated(await craft({ tv: 0 }, { secret: OTHER_FAKE_SECRET }));
    });

    it('rejects a wrong issuer', async () => {
      await expectUnauthenticated(await craft({ tv: 0 }, { iss: 'other-issuer' }));
    });

    it('rejects a wrong audience', async () => {
      await expectUnauthenticated(await craft({ tv: 0 }, { aud: 'other-audience' }));
    });

    it('rejects a tampered payload', async () => {
      const { token } = await service.sign({ sub: FAKE_USER_ID, tv: 0 });
      const [header, , signature] = token.split('.');
      const payload = base64urlJson({ ...decodeJwt(token), tv: 99 });

      await expectUnauthenticated(`${header ?? ''}.${payload}.${signature ?? ''}`);
    });

    it.each(['', 'not-a-jwt', 'a.b.c', 'a.b'])('rejects the malformed token %j', async (token) => {
      await expectUnauthenticated(token);
    });

    it('rejects a token without tv', async () => {
      await expectUnauthenticated(await craft({}));
    });

    it('rejects a token without sub', async () => {
      const token = await new SignJWT({ tv: 0 })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer(ACCESS_TOKEN_ISSUER)
        .setAudience(ACCESS_TOKEN_AUDIENCE)
        .setIssuedAt(START_SECONDS)
        .setExpirationTime(START_SECONDS + TTL_SECONDS)
        .sign(encode(FAKE_SECRET));

      await expectUnauthenticated(token);
    });

    it('rejects a token without exp', async () => {
      const token = await new SignJWT({ tv: 0 })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(FAKE_USER_ID)
        .setIssuer(ACCESS_TOKEN_ISSUER)
        .setAudience(ACCESS_TOKEN_AUDIENCE)
        .setIssuedAt(START_SECONDS)
        .sign(encode(FAKE_SECRET));

      await expectUnauthenticated(token);
    });

    it.each<[string, unknown]>([
      ['a string', '0'],
      ['a negative number', -1],
      ['a fraction', 1.5],
      ['null', null],
    ])('rejects tv as %s', async (_label, tv) => {
      await expectUnauthenticated(await craft({ tv }));
    });

    it.each(['not-an-object-id', '665F1C2E8A1B2C3D4E5F6A7B', `${FAKE_USER_ID}0`])(
      'rejects the subject %j',
      async (sub) => {
        await expectUnauthenticated(await craft({ tv: 0 }, { sub }));
      },
    );

    it('rejects a non-string subject', async () => {
      await expectUnauthenticated(await craft({ tv: 0, sub: 42 } as unknown as JWTPayload));
    });
  });
});
