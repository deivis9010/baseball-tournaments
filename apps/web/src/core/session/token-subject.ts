/**
 * Reads the `sub` claim (account id) of a JWT without verifying it, or `undefined` when the token is
 * not a readable JWT. Only to compare the account of a refreshed token with the account the tab
 * shows: it is never trusted for authorization, which the API decides on every request.
 */
export function readTokenSubject(token: string): string | undefined {
  const parts = token.split('.');
  const payload = parts[1];
  if (parts.length !== 3 || payload === undefined || payload === '') {
    return undefined;
  }
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const claims: unknown = JSON.parse(atob(padded));
    if (typeof claims !== 'object' || claims === null) {
      return undefined;
    }
    const { sub } = claims as Record<string, unknown>;
    return typeof sub === 'string' && sub !== '' ? sub : undefined;
  } catch {
    return undefined;
  }
}
