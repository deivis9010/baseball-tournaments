# 0010 — Authenticate with own JWT guards and scope access by organization route

- Status: accepted
- Date: 2026-12-09

## Context

Milestone H6 adds accounts, sessions, organizations, memberships and an audit log to the generic base,
in the API (`core/users`, `core/auth`, `core/organizations`, `core/audit-log`, `core/cli`) and in the
web (`core/auth`, `core/session`, `core/http`). ADR 0002 already chose a short JWT access token plus
a rotated refresh token in an `httpOnly` cookie, and ADR 0007 kept the access token in memory with a
single-flight refresh seam. This ADR records how they were built and the security choices around them.

Forces:

- The repository is public and is meant to become a reusable base: the core cannot know the league
  roles, and every choice must be readable in the code.
- One maintainer, free hosting tiers (one API instance), users mostly on phones, often with several
  tabs open.
- Every access rule (OWASP A01, A07) must fail closed: a forgotten decorator or a failed check must
  never grant access.

The behavior in detail (endpoints, cookie attributes, audit actions, web session states) lives in
[architecture.md](../architecture.md#session); this ADR keeps the decisions and their reasons.

## Decision

### Tokens and passwords

- **Access token: a JWT signed with `jose`, HS256**, `iss` `api`, `aud` `web`, verified with
  `algorithms: ['HS256']` pinned and `sub`, `tv`, `iat`, `exp` required (`core/auth/access-token.service.ts`).
  Lifetime `JWT_ACCESS_TTL_SECONDS` (default 900 s), secret `JWT_ACCESS_SECRET` of at least 32
  characters. Our own guards read it; **no Passport**. Any verification failure is the same
  `401 UNAUTHENTICATED`.
- **The token carries only `sub`, `tv`, `iat`, `exp`, `iss` and `aud`.** No roles, email or
  memberships: a JWT is signed, not encrypted, and claims would be stale. The `SessionGuard` loads the
  account and its active memberships on every request (two indexed queries) and compares `tv` with
  the account's `tokenVersion`, so a deactivation, a password change or a removed membership takes
  effect at once.
- **argon2id through `@node-rs/argon2`** (prebuilt binaries, no install script, so it works with
  `npm ci --ignore-scripts`, [ADR 0009](0009-ci-and-supply-chain.md)), with the OWASP parameters
  m=19456 KiB, t=2, p=1, behind the abstract `PasswordHasher` (`core/users/password-hasher.ts`), which
  is also the injection token. It exposes `needsRehash` to detect hashes made with other parameters;
  the login does not call it yet, so rehashing on login is still to be wired when the parameters
  change.
- **Password policy** (`core/users/password-policy.ts`, NIST SP 800-63B): 12 to 128 Unicode code
  points, no composition rules, and not equal to the account's email (case-insensitive); a change must
  also differ from the current password. Each broken rule is a constraint key on the field
  (`minLength`, `maxLength`, `differsFromEmail`, `differsFromCurrent`).

### Refresh token and cookie

- **Refresh token families** (`core/auth/refresh-token.service.ts`): 256 random bits, sent once and
  stored only as SHA-256. Each login starts a family; each refresh rotates the token in a transaction
  (the old one is claimed atomically, so of two concurrent refreshes only one wins). Presenting an
  already rotated token revokes the whole family and is audited (`auth.refresh.reuseDetected`),
  unless the rotation was less than 10 s ago (two tabs refreshing together), which only fails.
  Limits: 7 days idle (`REFRESH_TOKEN_IDLE_DAYS`) and 30 days absolute from the login
  (`REFRESH_TOKEN_MAX_DAYS`). Every failure is the same `401`.
- **Cookie `__Secure-refresh_token`**: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/api/auth`, no
  `Domain` (host-only). `AUTH_COOKIE_SECURE=false` (name `refresh_token`) exists for local HTTP only and
  is rejected in production. Token responses send `Cache-Control: no-store`.
- **CSRF on the cookie routes** (`refresh`, `logout`, `core/auth/csrf.guard.ts`): `SameSite=Lax`, plus
  the mandatory header `X-Requested-With: fetch` (a cross-site form cannot set it, and a cross-site
  `fetch` with it needs a preflight that only allowed origins pass), plus: a sent `Origin` must be in
  `CORS_ORIGINS`, and without `Origin` the `Sec-Fetch-Site` must be `same-origin` or `none`.
  Failure → `403 CSRF_CHECK_FAILED`. Open points, accepted:
  - A request with **neither `Origin` nor `Sec-Fetch-Site`** passes (with the header): browsers send
    at least one on every cross-site POST, so their absence means a non-browser client (curl, tests,
    server to server), which carries no ambient cookie.
  - **`Origin: null`** (sandboxed frames, some redirects) is never in the allow-list, so it is
    rejected.

  Routes authenticated by the Bearer header (`PUT /api/me/password`) or that neither read nor set the
  cookie (`POST /api/auth/password-reset`) have no `CsrfGuard`: there is no ambient credential to abuse.

### Login protection

- **Lockout per account**: 5 failures (`LOGIN_MAX_ATTEMPTS`) lock it for 15 minutes
  (`LOGIN_LOCKOUT_MINUTES`), counted atomically; while locked the password is not checked. Unknown,
  locked or password-less accounts spend one argon2 verification against a decoy hash, and every
  failure is the same `401 INVALID_CREDENTIALS`, so neither the answer nor its timing reveals an
  account. A wrong current password in a password change counts towards the same lockout.
- **Per-IP throttle on the auth routes** (`@AuthThrottle()`, `AUTH_RATE_LIMIT_*`), in memory, which is
  enough for one instance. The tracker is `resolveThrottleTracker` on `req.ip`; behind the Cloudflare
  and Render proxies of H7 the trust proxy setting must give the real client IP, or every client
  shares one bucket (see [status](../status.md)).

### Access control

- **Global guards in this order**: `ThrottlerGuard` → `SessionGuard` → `AccessPolicyGuard`
  (`APP_GUARD` providers of `AppModule`). **Every route declares exactly one access policy or
  `@Public()`** (fail closed): `@Authenticated()`, `@PlatformRoles(...)`, `@OrganizationMember()`,
  `@OrganizationAdmin()` or `@OrganizationRoles(...)`. A route with none, with several, or public
  with a policy answers `500 INTERNAL_ERROR` and is logged; `test/unit/route-access-coverage.spec.ts`
  walks every route of `AppModule` to catch it before it ships.
- **Class and method policies:** a policy on the controller is the default for its handlers; a
  policy on a handler **replaces** it (`getAllAndOverride`, not merged). Two policies on the same
  target are kept (the decorators append) and rejected, never silently reduced to the last one. A
  `@Public()` handler inside a controller with a class policy is misconfigured too (public with a
  policy), so public routes live in controllers without a class policy.
- **Organization context is a route param**: organization resources live under
  `/api/organizations/:organizationId/...`. The guard reads the param (`400 VALIDATION_FAILED` when it
  is not an ObjectId), the controller takes it with `@CurrentOrganizationId()`, and every query
  filters by it. No header or "current organization" in the session: the URL says which organization,
  and links and logs keep it.
- **403 versus 404**: a route that names an organization the account is not a member of →
  `403 FORBIDDEN` (the guard; the account knows the organization id it typed). A resource that exists
  but belongs to another organization → `404 <RESOURCE>_NOT_FOUND` (the service, because the query
  filters by the route's organization), the same answer as a missing one, so nothing about it leaks.
- **Roles are opaque strings in the core.** The composition root registers them with
  `OrganizationsModule.forRoot({ roles, adminRoles })` (`apps/api/src/organization-roles.ts`: the
  league roles, `board` as admin), and `@OrganizationAdmin()` / `@OrganizationRoles(...)` check
  memberships against that registry. Platform roles are generic: `platformRoles` holds `superAdmin`.
- **`superAdmin` passes every organization policy, in any organization**, without a membership.
  The guard does not write an audit entry for that pass; what the super admin writes is audited
  like any write, with the super admin as actor. Open point: it also passes for an organization id
  that does not exist (the guard only checks the id shape), so **domain services must check that the
  organization exists** before writing under it.
- **Memberships** are their own collection `memberships`
  (`{ userId, organizationId, role, scope? }`, `scope` a generic `{ type, id }` the domain gives
  meaning to), with a unique index on `userId, organizationId, role, scope.type, scope.id` and
  indexes on `userId` (the session guard) and `organizationId` (member lists). Memberships of an
  inactive organization are left out when the session is loaded.

### Account safety

- **Optimistic concurrency on password changes and resets**: the new hash is stored only if
  `tokenVersion` is still the one read at the start; otherwise nothing is written, revoked or issued
  and the answer is `409 PASSWORD_CHANGE_CONFLICT`. A success raises `tokenVersion` and revokes every
  refresh family of the account in the same transaction.
- **The last active super admin cannot be deactivated** (`409 LAST_SUPER_ADMIN`). Snapshot isolation
  does not prevent write skew, so every deactivation of an active super admin first increments one
  shared document, `platformLocks/activeSuperAdmins`, in its transaction; two concurrent ones
  conflict and the retry sees the other's change. Any future path that removes the role must take
  the same lock.
- **Password setup links** (`invite` and `reset`): 256 random bits, stored as SHA-256, one use, valid
  24 hours, issued only by a super admin (an organization admin resetting a super admin would be a
  privilege escalation) or by the `password-link` command. The web link carries the token in the
  fragment (`/reset-password#token=…`), which never reaches a server, a log or a `Referer`. Every
  failure (unknown, used, expired, inactive account) is the same `400 PASSWORD_SETUP_TOKEN_INVALID`.
  Responses with a link send `Cache-Control: no-store`.
- **Audit log**: the collection `auditLogs` is append-only (the repository has no update or delete),
  records who did what on which entity, with field names only (`changedFields`) and a `reason` code:
  no before/after values, no IP, no typed email, password or token. Retention: `auth.*` entries
  expire after 365 days (partial TTL index on `expiresAt`); the other entries are kept.
- **Admin commands** `seed` (first super admin) and `password-link` (a reset link when nobody can
  sign in) run all checks (arguments, environment, production guard) before connecting, so a refusal
  writes nothing. In production they need two keys: the flag `--allow-production` and
  `CLI_ALLOW_PRODUCTION=true` ([admin commands guide](../guides/admin-commands.md)).

### Web session

- **Access token in memory only**, refresh through the cookie; the store's session generation changes
  on `start` (any new identity), `clear` and `expire`, never on `set` (a refresh of the same
  session). A request is retried once after a refresh and never if the generation changed, and the
  client checks that a refreshed token belongs to the same account (`sub` against `me.id`), so a
  request is **never replayed under another identity**.
- **Refreshes are serialized across tabs** with the Web Lock `session-refresh` (rotated tokens, one
  shared cookie), with an in-tab queue as fallback; sign in and sign out are broadcast on a
  `BroadcastChannel` without account data.
- **Session controller states** `unknown`, `unavailable`, `anonymous` and `authenticated`, outside
  React; a network failure, `429` or `5xx` while restoring keeps the session (`unavailable`), only a
  `401` ends it.
- **Unconfirmed logout**: if the API does not confirm a logout, the tab stores a `pendingLogout`
  marker (`'1'` only, never a token or account data) in `localStorage`, and the next boot of any tab
  retries the logout before restoring.
- **Password change inside the cross-tab lock**: the change runs holding `session-refresh`, so a
  refresh of another tab cannot answer after it and overwrite the new cookie with the revoked one.
  Timeouts (refresh and logout 10 s, password change 20 s) keep a hung request from holding the lock
  of every tab.

## Alternatives considered

- **Passport (`@nestjs/passport`, `passport-jwt`):** more dependencies and strategy indirection for one
  token type; our guards are small, typed and fail closed, and `jose` pins the algorithm explicitly.
- **RS256 or EdDSA:** useful when other services verify the tokens; the API is the only issuer and
  verifier, so a symmetric secret is simpler.
- **Roles and memberships in the token:** saves two queries per request, but a revoked role or account
  keeps working until the token expires.
- **bcrypt, or the `argon2` package:** bcrypt truncates at 72 bytes; `argon2` builds a native module in
  an install script, which `npm ci --ignore-scripts` skips.
- **Composition rules for passwords** (uppercase, digits, symbols): NIST advises against them; length
  is what matters.
- **CSRF synchronizer or double-submit token:** more state and an extra request for two routes; the
  custom header, origin checks and `SameSite=Lax` cover them.
- **`SameSite=Strict`:** also blocks the cookie when the user arrives from a link (a shared link to the
  app), which forces a new sign in.
- **Refresh token in `localStorage`:** readable by any XSS.
- **Organization in a header or in the session:** invisible in links and logs, and easy to forget in a
  query; the route param makes it explicit.
- **404 also for a non-member organization:** would hide that the organization exists, but the
  organizations will be listed on the public portal anyway, and the 403 tells the user what happened.
- **Roles as an enum in the core:** the core would import the league roles and break the boundary of
  [ADR 0004](0004-generic-domain-boundary.md).
- **Distributed rate limit store (Redis):** one more service for a single instance.
- **Before/after values or IPs in the audit log:** personal data stored for years; field names and
  codes answer "who changed what" without it.
- **Emailed reset links:** no email provider yet; links are given by a super admin or the command.

## Consequences

- Every new route needs `@Public()` or exactly one access policy, or it answers `500` and fails the
  route-coverage test. Every organization resource goes under `/api/organizations/:organizationId/` and
  filters every query by it; its e2e tests cover `403` (non-member) and `404` (another organization's
  resource).
- Domain services that write under an organization must check that it exists (a super admin passes the
  guard for any id).
- Every request costs two indexed queries to load the session; revocation is immediate in exchange.
- Any new path that removes the `superAdmin` role or deactivates a super admin must take the
  `platformLocks` lock.
- The in-memory per-IP throttle assumes one API instance (the account lockout lives in MongoDB); H7
  must set the trust proxy so `req.ip` is the client.
- A reset with another account's session open signs out every tab of that browser (accepted).
- Deferred: emails, breached password checks (HIBP), MFA, a list of active sessions, and the audit log
  endpoint and screen.
