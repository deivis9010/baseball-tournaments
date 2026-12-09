import { randomBytes } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { hash, parseOptions, verify } from '@node-rs/argon2';

/**
 * Hashes and checks passwords. An abstract class and not an interface, because it is also the
 * injection token: the library behind it can be swapped without touching its users.
 */
export abstract class PasswordHasher {
  /** A self-describing hash (PHC string: algorithm, parameters and salt included). */
  abstract hash(password: string): Promise<string>;
  /** True when `password` matches `passwordHash`. Never throws: a malformed hash is `false`. */
  abstract verify(passwordHash: string, password: string): Promise<boolean>;
  /** True when `passwordHash` was made with other parameters than the current ones (rehash on login). */
  abstract needsRehash(passwordHash: string): boolean;
  /**
   * Spends the same time as `verify` against a decoy hash and always resolves to `false`. The login
   * calls it for an unknown email, so the response time does not reveal which accounts exist.
   */
  abstract verifyDummy(password: string): Promise<false>;
}

/**
 * argon2id parameters: the OWASP Password Storage Cheat Sheet minimum (19 MiB, 2 passes, 1 lane).
 * `algorithm` and `version` are numbers because `@node-rs/argon2` exports them as `const enum`s,
 * which `isolatedModules` cannot read: 2 is `Algorithm.Argon2id`, 1 is `Version.V0x13` (19).
 */
export const ARGON2ID_OPTIONS = {
  algorithm: 2,
  version: 1,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

/**
 * Start of every hash made with `ARGON2ID_OPTIONS` (PHC string). Algorithm and version are checked
 * on it rather than on the enums `parseOptions` returns, which `isolatedModules` cannot read.
 */
const ARGON2ID_PHC_PREFIX = '$argon2id$v=19$';

/** Bytes of the random secret the decoy hash is made of (nobody knows it, so nothing matches). */
const DECOY_SECRET_BYTES = 32;

/** `PasswordHasher` with argon2id through `@node-rs/argon2` (prebuilt binaries, no install script). */
@Injectable()
export class Argon2idPasswordHasher extends PasswordHasher implements OnModuleInit {
  private decoyHash?: Promise<string>;

  /** Computes the decoy at startup, so the first unknown-email login is not slower than the rest. */
  async onModuleInit(): Promise<void> {
    await this.getDecoyHash();
  }

  hash(password: string): Promise<string> {
    return hash(password, ARGON2ID_OPTIONS);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  needsRehash(passwordHash: string): boolean {
    try {
      const current = parseOptions(passwordHash);
      return (
        !passwordHash.startsWith(ARGON2ID_PHC_PREFIX) ||
        current.memoryCost !== ARGON2ID_OPTIONS.memoryCost ||
        current.timeCost !== ARGON2ID_OPTIONS.timeCost ||
        current.parallelism !== ARGON2ID_OPTIONS.parallelism ||
        current.outputLen !== ARGON2ID_OPTIONS.outputLen
      );
    } catch {
      // Not an argon2 hash we can read: replace it as soon as the password is known.
      return true;
    }
  }

  /**
   * Never throws, like `verify`: it runs in the login path, where an unknown email must still get
   * the generic answer. If the decoy cannot be computed, it resolves to `false` without the delay
   * (a timing hint is better than a 500 that reveals the email is unknown), and the next call retries.
   */
  async verifyDummy(password: string): Promise<false> {
    try {
      await this.verify(await this.getDecoyHash(), password);
    } catch {
      // The decoy failed; `getDecoyHash` already dropped it so the next call computes it again.
    }
    return false;
  }

  /**
   * One decoy per process, computed on first use (or at startup) and then reused. A failed attempt
   * is not cached, so a transient error does not break every later call.
   */
  private getDecoyHash(): Promise<string> {
    if (this.decoyHash === undefined) {
      const pending = this.hash(randomBytes(DECOY_SECRET_BYTES).toString('base64url'));
      this.decoyHash = pending;
      pending.catch(() => {
        if (this.decoyHash === pending) this.decoyHash = undefined;
      });
    }
    return this.decoyHash;
  }
}
