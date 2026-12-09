import { describe, expect, it } from '@jest/globals';
import { hash } from '@node-rs/argon2';
import { ARGON2ID_OPTIONS, Argon2idPasswordHasher } from '../../../../src/core/users/password-hasher';

const PASSWORD = 'fake correct horse battery';

describe('Argon2idPasswordHasher', () => {
  const hasher = new Argon2idPasswordHasher();

  it('hashes with argon2id and the OWASP minimum parameters', async () => {
    const passwordHash = await hasher.hash(PASSWORD);

    expect(passwordHash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
  });

  it('uses a new salt for every hash', async () => {
    expect(await hasher.hash(PASSWORD)).not.toBe(await hasher.hash(PASSWORD));
  });

  it('verifies the correct password', async () => {
    const passwordHash = await hasher.hash(PASSWORD);

    expect(await hasher.verify(passwordHash, PASSWORD)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const passwordHash = await hasher.hash(PASSWORD);

    expect(await hasher.verify(passwordHash, 'fake wrong password')).toBe(false);
  });

  it.each(['', 'not-a-hash', '$argon2id$v=19$m=19456,t=2,p=1$broken', '$2b$10$fakebcrypthashvalue'])(
    'returns false instead of throwing for the malformed hash %p',
    async (malformed) => {
      expect(await hasher.verify(malformed, PASSWORD)).toBe(false);
    },
  );

  it('does not need a rehash with the current parameters', async () => {
    expect(hasher.needsRehash(await hasher.hash(PASSWORD))).toBe(false);
  });

  it.each([
    ['memory cost', { memoryCost: 8_192 }],
    ['time cost', { timeCost: 1 }],
    ['parallelism', { parallelism: 2 }],
    ['output length', { outputLen: 16 }],
    ['algorithm (argon2i)', { algorithm: 1 }],
  ] as const)('needs a rehash when the %s changed', async (_label, changed) => {
    const old = await hash(PASSWORD, { ...ARGON2ID_OPTIONS, ...changed });

    expect(hasher.needsRehash(old)).toBe(true);
  });

  it('needs a rehash for a hash it cannot read', () => {
    expect(hasher.needsRehash('not-a-hash')).toBe(true);
  });

  it('verifyDummy always resolves to false', async () => {
    expect(await hasher.verifyDummy(PASSWORD)).toBe(false);
    expect(await hasher.verifyDummy('')).toBe(false);
  });

  it('computes the decoy hash once, at module init', async () => {
    const fresh = new Argon2idPasswordHasher();
    const original = fresh.hash.bind(fresh);
    let calls = 0;
    fresh.hash = (password: string): Promise<string> => {
      calls += 1;
      return original(password);
    };

    await fresh.onModuleInit();
    await fresh.verifyDummy(PASSWORD);
    await fresh.verifyDummy(PASSWORD);

    expect(calls).toBe(1);
  });

  it('does not throw and retries the decoy on the next call when computing it fails', async () => {
    const fresh = new Argon2idPasswordHasher();
    const original = fresh.hash.bind(fresh);
    let calls = 0;
    fresh.hash = (password: string): Promise<string> => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error('fake decoy failure')) : original(password);
    };

    const first = await fresh.verifyDummy(PASSWORD);
    const second = await fresh.verifyDummy(PASSWORD);
    await fresh.verifyDummy(PASSWORD);

    expect(first).toBe(false);
    expect(second).toBe(false);
    expect(calls).toBe(2);
  });
});
