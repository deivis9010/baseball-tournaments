import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type JWTPayload, jwtVerify, SignJWT } from 'jose';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { AppConfigService } from '../config/app-config.service';
import type { AccessTokenClaims, SignedAccessToken } from './auth.types';

/** The only signing algorithm: signed and verified with it, every other `alg` (including `none`) is rejected. */
export const ACCESS_TOKEN_ALGORITHM = 'HS256';
/** `iss` of the access tokens: who signs them. Generic on purpose (no product name). */
export const ACCESS_TOKEN_ISSUER = 'api';
/** `aud` of the access tokens: who presents them. */
export const ACCESS_TOKEN_AUDIENCE = 'web';

/** An account id: the ObjectId string the users repository returns. */
const SUBJECT_PATTERN = /^[0-9a-f]{24}$/;
const MS_PER_SECOND = 1_000;

/**
 * Signs and verifies the short-lived access token (a JWT with `jose`, OWASP A04/A07). The token
 * carries only `sub` (account id), `tv` (`tokenVersion`), `iat`, `exp`, `iss` and `aud`: nothing
 * personal, because a JWT is only signed, not encrypted.
 *
 * Time comes from the injected `Clock` for both signing (`iat`, `exp`) and verifying (`currentDate`),
 * so tests are deterministic. `verify` fails closed: any problem (bad signature, other algorithm,
 * wrong `iss`/`aud`, expired, malformed, missing or mistyped claims) is the same 401
 * `UNAUTHENTICATED`, without saying which check failed. Whether `tv` still matches the account is the
 * caller's job (it needs the database).
 */
@Injectable()
export class AccessTokenService {
  /** The secret as bytes, converted once. Never logged. */
  private readonly key: Uint8Array;
  private readonly ttlSeconds: number;

  constructor(
    config: AppConfigService,
    private readonly clock: Clock,
  ) {
    const { secret, ttlSeconds } = config.accessToken;
    this.key = new TextEncoder().encode(secret);
    this.ttlSeconds = ttlSeconds;
  }

  async sign(claims: AccessTokenClaims): Promise<SignedAccessToken> {
    const issuedAt = Math.floor(this.clock.now().getTime() / MS_PER_SECOND);
    const token = await new SignJWT({ tv: claims.tv })
      .setProtectedHeader({ alg: ACCESS_TOKEN_ALGORITHM, typ: 'JWT' })
      .setSubject(claims.sub)
      .setIssuer(ACCESS_TOKEN_ISSUER)
      .setAudience(ACCESS_TOKEN_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + this.ttlSeconds)
      .sign(this.key);
    return { token, expiresIn: this.ttlSeconds };
  }

  /** @throws AppError 401 UNAUTHENTICATED for any token that is not a valid, current access token. */
  async verify(token: string): Promise<AccessTokenClaims> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.key, {
        algorithms: [ACCESS_TOKEN_ALGORITHM],
        issuer: ACCESS_TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
        requiredClaims: ['sub', 'tv', 'iat', 'exp'],
        currentDate: this.clock.now(),
      }));
    } catch {
      // The jose error says which check failed; the caller only learns that the token is not valid.
      throw unauthenticated();
    }
    return toClaims(payload);
  }
}

/** Checks the types of the claims jose does not check (`sub` shape, `tv`). */
function toClaims(payload: JWTPayload): AccessTokenClaims {
  const { sub, tv } = payload;
  if (typeof sub !== 'string' || !SUBJECT_PATTERN.test(sub)) throw unauthenticated();
  if (typeof tv !== 'number' || !Number.isSafeInteger(tv) || tv < 0) throw unauthenticated();
  return { sub, tv };
}

function unauthenticated(): AppError {
  return new AppError(ERROR_CODES.UNAUTHENTICATED, HttpStatus.UNAUTHORIZED);
}
