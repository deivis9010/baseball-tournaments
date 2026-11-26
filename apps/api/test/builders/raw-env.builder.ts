/** Raw environment (strings, as the process gives them) with only the required variable set. */
export function buildRawEnv(overrides: Record<string, string | undefined> = {}): Record<string, unknown> {
  return {
    MONGODB_URI: 'mongodb://localhost:27017/fake-db?replicaSet=rs0',
    ...overrides,
  };
}
