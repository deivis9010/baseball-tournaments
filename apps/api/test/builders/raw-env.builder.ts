/** A test-only, low-entropy fake 32-byte key: readable text (exactly 32 characters) as base64. */
export function fakeFieldKey(text: string): string {
  if (text.length !== 32) throw new Error('fakeFieldKey needs exactly 32 characters');
  return Buffer.from(text, 'utf8').toString('base64');
}

export const FAKE_FIELD_KEY_1 = fakeFieldKey('unit-only-fake-field-key-1-xxxxx');
export const FAKE_FIELD_KEY_2 = fakeFieldKey('unit-only-fake-field-key-2-xxxxx');
export const FAKE_FINGERPRINT_KEY = fakeFieldKey('unit-only-fake-fingerprint-key-x');

/** Raw environment (strings, as the process gives them) with only the required variables set. */
export function buildRawEnv(overrides: Record<string, string | undefined> = {}): Record<string, unknown> {
  return {
    NODE_ENV: 'development',
    MONGODB_URI: 'mongodb://localhost:27017/fake-db?replicaSet=rs0',
    // Test-only, low-entropy fake secret (32+ characters).
    JWT_ACCESS_SECRET: 'fake-jwt-access-secret-xxxxxxxxxxxxxxxx',
    FIELD_ENCRYPTION_KEYS: `k1:${FAKE_FIELD_KEY_1}`,
    FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k1',
    FIELD_FINGERPRINT_KEY: FAKE_FINGERPRINT_KEY,
    ...overrides,
  };
}
