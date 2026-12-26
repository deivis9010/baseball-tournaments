/**
 * Name of the fragment parameter the reset page reads (`RESET_TOKEN_PARAM` of `ResetPasswordPage`):
 * `#token=<token>`.
 */
const TOKEN_PARAM = 'token';

/**
 * The address of a password setup link: the reset page of this site with the token in the fragment
 * (`#token=...`), never in the query. The browser never sends the fragment to a server, so the token
 * stays out of server and proxy logs and of the `Referer` header. `resetPath` comes from the app, so
 * this generic code does not import the app's paths.
 */
export function buildSetupLink(origin: string, resetPath: string, token: string): string {
  const url = new URL(resetPath, origin);
  url.search = '';
  url.hash = `${TOKEN_PARAM}=${encodeURIComponent(token)}`;
  return url.toString();
}
