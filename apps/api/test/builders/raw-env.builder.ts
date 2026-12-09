/** Raw environment (strings, as the process gives them) with only the required variables set. */
export function buildRawEnv(overrides: Record<string, string | undefined> = {}): Record<string, unknown> {
  return {
    NODE_ENV: 'development',
    MONGODB_URI: 'mongodb://localhost:27017/fake-db?replicaSet=rs0',
    // Test-only, low-entropy fake secret (32+ characters).
    JWT_ACCESS_SECRET: 'fake-jwt-access-secret-xxxxxxxxxxxxxxxx',
    ...overrides,
  };
}
