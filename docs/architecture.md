# Architecture

## Overview

```
baseball-tournaments/
├── apps/
│   ├── api/          NestJS REST API (from H2)
│   └── web/          React + Vite + Bootstrap, responsive PWA (from H3)
├── packages/
│   ├── contracts/    types shared by api and web: roles, error codes, request/response shapes
│   └── rules/        pure baseball rules and stats, no Nest or React (with the domain)
├── docs/             project memory: architecture, status, glossary, decisions, standards, guides
├── .github/          CI, CodeQL and Security workflows, Dependabot, ruleset of main, templates
└── .claude/          agents, skills, rules, hooks and output style for Claude Code
```

Workspaces are managed with npm ([ADR 0003](decisions/0003-npm-workspaces-monorepo.md)).
Packages are imported by name and entry point, for example `@baseball-tournaments/contracts/core`.

## Generic and domain code

The repository is built so that its generic part can later be extracted into a reusable starter
([ADR 0004](decisions/0004-generic-domain-boundary.md)).

| Layer    | Generic                                                                                                            | Baseball                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| API      | `apps/api/src/core/` (config, crypto, database, health, users, auth, organizations, audit log, cli), `src/common/` | `apps/api/src/modules/` (leagues, tournaments, teams…) |
| Web      | `apps/web/src/core/` (HTTP client, session, layouts, i18n base, shared UI)                                         | `apps/web/src/features/`                               |
| Packages | `packages/contracts/src/core`                                                                                      | `packages/rules`, `packages/contracts/src/baseball`    |

Generic code never imports domain code; ESLint fails otherwise. Domain code may import generic code.
The generic "organization" is the league: memberships are `{ organizationId, role, scope? }`, where
`scope` is generic (`{ type: 'team', id }`) and the domain gives it meaning.
For the core a role is an opaque string: the composition root (`app.module.ts`, outside `core/`) registers
the valid roles and the admin roles with `OrganizationsModule.forRoot({ roles, adminRoles })` (the league
roles, `board` as admin), and the core checks memberships against that `OrganizationRoles` registry.
The composition root may also register `delegableRoles` (`manager`): roles an organization admin grants and
revokes through a domain endpoint that fixes the scope (`OrganizationsService.addDelegatedMembership` and its
siblings); a delegable role is never an admin role, and the core never learns what the scope means.

## API layers

| Layer      | File                  | Does                                                          | Does not                           |
| ---------- | --------------------- | ------------------------------------------------------------- | ---------------------------------- |
| Controller | `*.controller.ts`     | Receives HTTP, validates DTOs, applies permissions, delegates | Business logic, data access        |
| Service    | `*.service.ts`        | Business rules, transactions, audit log entries               | Know about HTTP or Mongoose models |
| Repository | `*.repository.ts`     | Queries and indexes                                           | Business rules                     |
| Schema     | `schemas/*.schema.ts` | Document shape and indexes                                    | Logic                              |
| DTO        | `dto/*.dto.ts`        | Input validation and output shape                             | —                                  |

The controller maps each validated DTO to a plain input interface (`<module>.types.ts`) before calling
the service, and the repository returns plain records, never Mongoose documents. `core/example` is the
reference module that `/new-module` copies.

## API folders (`apps/api/src`)

| Folder                        | Contains                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `main.ts`                     | Creates the app (logs buffered, body parser off), applies `configureApp`, listens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `app.module.ts`               | Imports the core modules; global filter, `ValidationPipe` and rate limit guard as providers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `seed.ts`, `password-link.ts` | Entry points of the admin commands (`npm run seed`, `npm run password-link`, on `dist`); see [admin commands](guides/admin-commands.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `organization-roles.ts`       | The league roles registered in `OrganizationsModule.forRoot`, shared by `AppModule` and the commands                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `core/config`                 | Environment schema validated at startup, `AppConfigService`, `importInNodeEnvs`, `readCommandEnv` (commands), field encryption keyring and fingerprint key ([ADR 0014](decisions/0014-field-encryption.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `core/crypto`                 | `CryptoModule` (imported by the modules that store personal fields): `FieldEncryptionService`, AES-256-GCM with mandatory AAD and keyring rotation, HMAC-SHA256 fingerprints for exact search ([ADR 0014](decisions/0014-field-encryption.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `core/bootstrap`              | `configureApp`: HTTP middleware, `/api` prefix and Swagger, shared by `main.ts` and e2e                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `core/database`               | Mongoose connection (`sanitizeFilter`, `strictQuery: 'throw'`, fail-fast), `TransactionRunner`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `core/health`                 | `GET /api/health`: connection state and MongoDB ping, `503` when down                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `core/example`                | Reference layered module, imported only in `development` and `test`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `core/users`                  | Accounts (unique normalized email, lockout, `tokenVersion`), argon2id `PasswordHasher`; `UserAdministrationModule`: `/api/users` (super admin)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `core/audit-log`              | Append-only audit log, typed actions, `auth.*` entries expire after 365 days (TTL)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `core/organizations`          | Organizations (unique slug) and memberships (`{ userId, organizationId, role, scope? }`), roles registered by the app; `/api/organizations` endpoints                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `core/auth`                   | Access JWT (`jose`, HS256), rotated refresh tokens stored hashed with reuse detection, session endpoints, one-use password setup links, `CsrfGuard`; global `SessionGuard` and `AccessPolicyGuard`, access policy decorators, `@CurrentUser()`, `@CurrentOrganizationId()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `core/cli`                    | `CliModule` (application context, no HTTP), `runSeed` and `runPasswordLink`: preflight checks and production guard before connecting, `SeedService`, `PasswordLinkService`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `common/errors`               | `AppError`, `defineErrorCodes` (domain codes), `toSafeField` and the `ValidationPipe` exception factory (codes: contracts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `common/filters`              | `AllExceptionsFilter`: every error → `{ code, message?, details? }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `common/logging`              | pino logger module, request id, redaction, request and error serializers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `common/security`             | Rate limit (`ThrottlerModule`) from the config: global, plus a stricter one marked with `@AuthThrottle()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `common/time`                 | `Clock` (injectable `now()`, system clock global); tests use `FakeClock`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `common/database`             | `DuplicateKeyError`, Mongoose validation error details, page types for repositories                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `common/dto`                  | `PaginationQueryDto` (implements the `PaginationQuery` contract)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `common/decorators`           | `@Public()` (read by the session and access policy guards) and `@ApiPaginatedResponse()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `common/pipes`                | `ParseObjectIdPipe`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `common/validation`           | `@IsOptionalButNotNull()`, `@Trim()`, `assertAtLeastOneField`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `modules/` (domain)           | Baseball modules, aggregated by `BaseballModule`. `league/`: `LeagueContextService` (organization exists before a write), `TeamAccessService` (a manager acts only on its team), `BASEBALL_ERRORS`, `BASEBALL_AUDIT_ACTIONS`, `toConflict`. `categories/`: the league's category catalog, `CategoriesService.lockActiveCategory`, `CATEGORY_USAGE` port (delete → `409 CATEGORY_IN_USE`). `seasons/`: annual seasons, `SeasonsService.lockOpenSeason`, `SEASON_USAGE` port. `tournaments/`: tournament CRUD, dates and status; `tournaments/usage/` (`TournamentUsageModule`) binds both ports to tournament queries, so categories and seasons import it instead of `TournamentsModule` (no module cycle). `venues/` and `teams/`: the league's venues and teams, deactivated instead of deleted. `umpires/`: the league's umpire catalog (names only, no contact data or position), deactivated instead of deleted; `UmpiresService.lockActiveUmpire` for the game assignments. `players/`: the league's players, searched by name, edited with a `revision` check (`409 PLAYER_REVISION_CONFLICT`); `players/identity/`: their CURP, encrypted in its own collection, board only and always masked. `team-managers/`: the board assigns team managers (core delegated memberships of `manager` with a team scope) and `my-teams` lists the teams of the caller. `rosters/`: roster entries proposed by the board or the team's manager; `rosters/usage/` (`RosterUsageModule`) binds the `PLAYER_ROSTER_ACCESS` port of `players/identity/` (is the player on a manager's team), so players imports it instead of `RostersModule` (no module cycle) |

Decisions behind this base: [ADR 0006](decisions/0006-api-foundation.md); auth, organizations and audit
log: [ADR 0010](decisions/0010-authentication-and-organizations.md); encryption of personal fields (CURP) and
their blind index: [ADR 0014](decisions/0014-field-encryption.md).

## Request flow

```
client ──HTTP──▶ helmet ─▶ CORS allow-list ─▶ rejectOutsidePrefix (outside /api → 404)
          ──▶ JSON body parser (100 kb) ─▶ pino-http (request id, request log)
          ──▶ ThrottlerGuard ─▶ SessionGuard ─▶ AccessPolicyGuard
          ──▶ ValidationPipe (whitelist, forbidNonWhitelisted, transform)
          ──▶ controller ──▶ service ──▶ repository ──▶ MongoDB
          ◀── response DTO, or error ──▶ AllExceptionsFilter ──▶ { code, message?, details? }
```

The three global guards are `APP_GUARD` providers of `AppModule`, in that order (deny by default):

- **`SessionGuard`** lets `@Public()` routes through. Any other route needs
  `Authorization: Bearer <access token>`; the token is verified and the account and its memberships are
  loaded on every request (two indexed queries), so deactivating an account, changing its password
  (`tokenVersion`) or deactivating an organization takes effect at once. A missing, invalid or stale
  token, or an inactive account → `401 UNAUTHENTICATED`. Memberships of inactive organizations are left
  out (one aggregation with a `$lookup` on the organization). The result (`AuthenticatedUser`) is kept
  per request in a `WeakMap`, read by `@CurrentUser()`. An account with `mustChangePassword` only
  reaches routes marked `@AllowWhilePasswordChangeRequired()` (else `403 PASSWORD_CHANGE_REQUIRED`).
- **`AccessPolicyGuard`**: every non-public route declares exactly one policy (on the handler, or on
  the controller as a default): `@Authenticated()`, `@PlatformRoles(...)`, `@OrganizationMember()`,
  `@OrganizationAdmin()` (roles registered as `adminRoles`) or `@OrganizationRoles(...)`. A route
  without one, or with several, never runs: `500 INTERNAL_ERROR`, logged (fail closed), and a unit
  test (`test/unit/route-access-coverage.spec.ts`) walks every route of `AppModule` to catch it first.
  Organization policies read the `:organizationId` route param (`400 VALIDATION_FAILED` when it is not
  an ObjectId) and need a matching membership there, else `403 FORBIDDEN`; a `superAdmin` passes them in
  any organization.
- **Another organization:** a route that names an organization the account does not belong to →
  `403 FORBIDDEN` (the guard). A resource that exists but belongs to another organization →
  `404 <RESOURCE>_NOT_FOUND` (the service), because every query filters by the route's
  `organizationId` (`@CurrentOrganizationId()`).

Every response carries `x-request-id`. Body parser errors (invalid JSON, too large) reach the filter
before the request logger, so the filter logs them itself. The web shows translated text for each
`code`; the API never returns user-facing sentences.

## Web folders (`apps/web/src`)

| Folder               | Contains                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `main.tsx`           | Imports Bootstrap CSS and the theme, wraps `App` in `I18nProvider` with the app messages                                             |
| `core/config`        | `env.ts`: the only reader of `import.meta.env`, validates `VITE_API_BASE_URL` (default `/api`)                                       |
| `core/http`          | `createHttpClient`, `createApiClient`, `ApiError`, client-only codes, guards, `translateError` and `useLoad`                         |
| `core/auth`          | `createAuthApi` (login, refresh, logout, password reset without a session), `fetchMe`, `pages/SignInPage`                            |
| `core/session`       | Token store, refresh, cross-tab lock and channel, session controller, `SessionProvider`, `RequireSession`, `safe-redirect`           |
| `core/i18n`          | Typed i18n engine, provider, language detection and selector, core texts in `locales/`                                               |
| `core/layout`        | Public and admin layouts, header, bottom nav, skip link, `layout.css` and `theme.css`                                                |
| `core/ui`            | Shared components, for example `ErrorAlert`, `LoadingStatus` and `ErrorTextProvider`                                                 |
| `core/pages`         | Generic pages: `NotFoundPage`, `ForbiddenPage`                                                                                       |
| `core/routing`       | `FocusOnNavigate` (focus to the `h1` after a navigation) and `useDocumentTitle`                                                      |
| `app/`               | Composition: route tree, nav items, error boundary, app pages, `access.ts`, `session.ts` (API, session), `error-texts.ts` (ADR 0012) |
| `i18n/`              | App texts merged with the core ones (`mergeMessages`) and registered for typed keys                                                  |
| `features/` (domain) | One folder per baseball feature: `services/` (API calls with guards), `pages/`, `components/`, `i18n/{es,en}.ts` (merged by `i18n/`) |

Core receives what it shows from the app (nav items, brand and title keys), so it never imports
`app/`, `i18n/` or `features/`. A feature may import `core/`, the contracts, `app/session.ts` (the
`apiClient`), `app/access.ts` (who may see what) and `app/role-labels.ts`; `app/router.tsx` and `app/nav-items.tsx` mount its pages. The first feature, `features/leagues`,
holds the league context of the admin: `/admin` picks the league (or redirects to the only one) and every
league screen lives under `/admin/leagues/:leagueId`, behind `LeagueRoute`, which checks the league
(memberships from `GET /api/me`; otherwise the API answers) and gives it to the screens with `useLeague()`. Decisions behind this base: [ADR 0007](decisions/0007-web-foundation.md); the web
session: [ADR 0010](decisions/0010-authentication-and-organizations.md).

## Web request flow

```
component ──▶ apiClient (app/session.ts, createApiClient) ──▶ createHttpClient
          ──▶ fetch /api/... with credentials, X-Requested-With: fetch and Authorization: Bearer <in-memory token>
          ──▶ dev: Vite proxy /api ──▶ API on http://localhost:3000
          ◀── 2xx JSON ──▶ unknown body, narrowed by the caller
          ◀── 401 ──▶ refresh coordinator (one refresh per session generation)
                      ──▶ cross-tab Web Lock ──▶ POST /api/auth/refresh (cookie) ──▶ retry once
                      no token or 401 again ──▶ session expired (onExpired notified once)
                      no response, 429 or 5xx on refresh ──▶ error thrown, session kept
                      session generation changed meanwhile ──▶ original 401, no retry
          ◀── error ──▶ parseErrorResponse ──▶ ApiError { status, code, details?, requestId? }
                        (no response → NETWORK_ERROR, body not { code } → UNEXPECTED_RESPONSE)
          ──▶ translateError / ErrorAlert ──▶ errors.<CODE> text in the current language
                                              else the app's ErrorTextResolver (baseballErrors.<CODE>)
                                              else errors.UNKNOWN
```

The server `message` is never kept or shown, and `details` is kept only when it is a plain object.
The codes the web knows (`WEB_ERROR_CODES`) are the contract codes (`ERROR_CODES`) plus the client-only
`NETWORK_ERROR` and `UNEXPECTED_RESPONSE`. Bodies and `details` stay `unknown` until a guard typed from
the contracts narrows them, for example `isValidationErrorDetails`.

Session rules of the web client:

- The access token lives only in memory; the refresh token only in the `httpOnly` cookie.
- Every request sends `X-Requested-With: fetch` (CSRF header required by refresh and logout).
- Refreshes are single-flight in the tab and serialized across tabs with the Web Lock
  `session-refresh` (rotated refresh tokens, shared cookie). Without Web Locks an in-tab queue is
  used and cross-tab serialization is best-effort.
- The token store has a session generation. `clear` (logout), `expire` and `start` (sign in or any
  new identity, even without a logout first) change it; `set` (a refresh of the same session) does
  not.
- A request is retried once, any method: a `401` means the API did nothing. It is never retried if the
  generation changed while it was in flight, so it is never replayed with another identity.
- The refresh times out after `REFRESH_TIMEOUT_MS` (10 s) so a hung request does not hold the
  cross-tab lock; the timeout, a dropped connection, `429` and `5xx` throw `NETWORK_ERROR` or the
  error itself and keep the session. A `401` or a malformed body ends it.
- A `401` from a session endpoint (`AUTH_PATHS`) never triggers a refresh.

### Web session state and routes

`createSessionController` (`core/session/session-controller.ts`) holds the session state outside
React, so the HTTP client's expiry hook can reach it; `SessionProvider` gives it to the app and
`useSession` reads it with `useSyncExternalStore`. `app/session.ts` composes it with the API client.

| State           | When                                                                                    | `RequireSession` shows                                                                  |
| --------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `unknown`       | Restoring: boot (silent refresh, then `GET /api/me`) or after another account signed in | `role="status"` loading text                                                            |
| `unavailable`   | The restore got no response, `429`, `5xx` or a timeout: the cookie may still be valid   | The error and a retry button; retried on `online`                                       |
| `anonymous`     | No session (`noSession`), signed out (`signedOut`) or expired (`expired`)               | Redirect to `/sign-in?next=<path+search>` (`&expired=1` when expired)                   |
| `authenticated` | `me` loaded                                                                             | `mustChangePassword` → `/account/password`; `allow(me)` false → 403 page; else the page |

- **Sign in** calls `login`, then `accessTokenStore.start` (new generation: nothing sent before is
  retried with the new identity), then `GET /api/me`. **Sign out** never traps the user: it always
  clears the token, turns anonymous (`signedOut`) and broadcasts `signedOut`, then calls `logout` as
  best effort (`LOGOUT_TIMEOUT_MS`, 10 s: no answer counts as a failure). If the API does not confirm
  it (any failure), the tab stores the `pendingLogout` flag in `localStorage` (chosen in one place,
  `core/session/pending-logout.ts`; only the marker `'1'`, never a token or account data) and the
  state carries `LOGOUT_UNCONFIRMED`, which the sign in page shows. `localStorage` and not
  `sessionStorage`, so a new tab, a reload of another tab or a browser restart also honors it: the
  next boot of any tab retries `logout` before any restore and stays anonymous whatever the result (it
  clears the flag only on success; a stale flag costs at most one extra, idempotent logout). Open tabs
  already turned anonymous through the `signedOut` broadcast, so there is no `storage` listener. Every
  way the cookie gets a new session clears the flag and changes a sign in generation: a sign in here,
  a `signedIn` from another tab and a password change; a logout that fails after that belongs to the
  old session and sets nothing, so it never revokes the new session on the next boot.
- **Expiry:** the client's `onExpired` turns the state anonymous (`expired`); the guard of the current
  route redirects. There is no imperative `router.navigate`, so `app/session.ts` and the router do not
  import each other, and a user on a public page is not moved.
- **Redirects:** `next` passes `safeRedirectPath`: only a path with a single leading `/`, no
  backslash, whitespace or control characters (also after one more percent-decoding) and on the same
  origin; anything else goes to `/admin` (OWASP A01, open redirect).
- **Administration:** `/admin` routes sit inside `RequireSession` with `canUseAdministration`
  (`superAdmin` or at least one membership). It only decides what the web shows; the API authorizes
  every request.
- **Across tabs:** sign in and sign out are sent on the `BroadcastChannel` `session-events` (feature
  detected, no account data in the message). `signedOut` clears the token of the other tabs; `signedIn`
  clears it and restores the session from the shared cookie, so a tab never keeps acting as the previous
  account. Only the restore's own refresh may accept another account (it passes
  `acceptIdentityChange: true` to `refreshSession`); it then compares the `sub` with `me.id`: the same account stays
  `authenticated` (the protected UI is not unmounted), another account goes `unknown` →
  `authenticated` with the new `me`, and a failure changes the state as at boot. Every exit of a
  restore either starts the restored token or clears the token, so the generation always changes and
  a refresh the HTTP client started meanwhile is dropped: a request is never replayed as another
  account. The HTTP client's refreshes always check the identity (`isCurrentIdentity`, which compares
  the `sub` of the token with `me.id`; decoded only for this comparison, never trusted for
  authorization). From a `signedIn` until the tab knows its account again (authenticated or anonymous)
  they accept no token, and another account ends the session of that tab instead of switching it. This
  check is also the fallback when there is no `BroadcastChannel` or a message is missed.
- **Account pages** (`core/auth/pages`): `/account` (`MyAccountPage`) and `/account/password`
  (`ChangePasswordPage`) sit inside `RequireSession` without `allow`, so any signed-in account reaches
  them; `/account` also has `passwordChangePath`. Organization roles belong to the domain, so core never
  names them: the page receives a `RoleLabelResolver` (`core/auth/role-labels.ts`, role → translation
  key or `undefined`) through router composition, and the app passes `leagueRoleLabel`
  (`app/role-labels.ts`, the only place that maps `LEAGUE_ROLES` to the `roles.*` texts). Platform roles
  (`superAdmin`) are generic and translated in core; an unknown role shows a generic text with its value.
- **Password change:** `useSession().changePassword` → `PUT /api/me/password`. The API revokes every
  session of the account and replies like a login (new access token, new refresh cookie). Same
  account, so the controller stores the token with `set` (same generation: a request of this session
  may still be retried with it, and a refresh that loses the race with the revoked cookie does not
  expire the session), reloads `me` (clearing `mustChangePassword`, which releases the forced page) and
  broadcasts `signedIn` so other tabs restore from the new cookie. A token that arrives after a sign out
  or expiry, or with another `sub`, is dropped. Length and confirmation are checked in the form; a
  policy rule from the API (`details.fields` of `newPassword`: `minLength`, `maxLength`,
  `differsFromEmail`, `differsFromCurrent`) is shown next to the field, any other code (for example
  `CURRENT_PASSWORD_INCORRECT`) above the form.
  The request runs holding the `session-refresh` lock (`SessionConfig.runExclusive`, the same Web Lock
  or in-tab queue as the refreshes): otherwise a refresh of any tab that reached the API first could
  answer after the change and overwrite the new cookie with the revoked one, ending the session on the
  next refresh. The lock is not reentrant, so the request is sent with `skipSessionRefresh` (a `401` is
  thrown as is, without a refresh that would wait for the lock held by the change); on a `401` the
  controller releases the lock, renews the token through `GET /api/me` and tries the change once more.
  The request gives up after `PASSWORD_CHANGE_TIMEOUT_MS` (20 s, the server hashes the password) as
  `NETWORK_ERROR`, so a hung change never holds the lock of every tab (`core/http/with-timeout.ts`, the
  same helper as the refresh and logout timeouts). Accepted risk: if the server applied the change but
  the answer was cut off, the new cookie never arrives and the next refresh ends the session; the user
  signs in again with the new password.
  The "password changed" notice of `/account` comes in the router state; the page copies it into
  component state and replaces the history entry without it, so a reload or back/forward does not show
  it again. Notices that describe a heading (`core/ui/Notice`) are not live regions, so they are
  announced once, with the heading. On the sign in page a notice that appears after the form was
  already shown without one (an unconfirmed logout, known up to `LOGOUT_TIMEOUT_MS` later) goes into an
  always-present `role="status"` region instead, without describing the heading.
- **Reset with a link** (`/reset-password#token=…`, public): the page reads the token from the
  fragment once into component state, then removes it from the address (`history.replaceState` and a
  `replace` navigation of the router) before any request; it is never logged or stored. Every token
  failure is one answer, `PASSWORD_SETUP_TOKEN_INVALID`: the page says the link is not valid and hides
  the form. A missing token gets its own message. On success the controller ends any session of the
  tab (the API revoked the sessions of that account, and the tab may show another one, which would
  bounce the sign in page), and the page goes to `/sign-in?passwordReset=1`, whose notice describes the
  heading like the expired one.

## Shared contracts (`packages/contracts`)

Types and constants shared by the API and the web, so a change to a shape or a code breaks the
typecheck of both sides ([ADR 0008](decisions/0008-contracts-package.md)).

| Folder                | Contains                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `src/core/errors`     | Error codes by area (`COMMON_ERROR_CODES`, `EXAMPLE_ERROR_CODES`, `ERROR_CODES`), body types |
| `src/core/pagination` | `PaginationQuery`, `PaginatedResponse` and the page defaults and maximum                     |
| `src/core/health`     | `HealthResponse` and the `details` of the `503`                                              |
| `src/core/example`    | Request and response shapes of the reference `example` module                                |
| `src/core/auth`       | `PLATFORM_ROLES` and the generic `Membership<TRole>` (`{ organizationId, role, scope? }`)    |
| `src/baseball`        | `LEAGUE_ROLES` (`board`, `scorer`, `manager`) and `LeagueMembership`                         |
| `test/`               | Vitest specs and type tests (`expectTypeOf`), mirroring `src`                                |

- **Entry points:** only `@baseball-tournaments/contracts/core` and
  `@baseball-tournaments/contracts/baseball`. There is no root entry, so each import says which side
  it uses, and deep imports of internal files fail. Generic code may only import `/core` (ESLint).
- **Build:** an ESM package compiled with `tsc -p tsconfig.build.json` to `dist` (declarations, their
  maps and source maps). The API (CommonJS) loads it with `require(esm)` on Node 24; Jest, Vite and
  Vitest load `dist` directly.
- **Commands:** `npm run build:contracts` builds it; the root `typecheck`, `test`, `build` and the
  pre-commit hook build it first. While developing, run `npm run dev -w @baseball-tournaments/contracts`
  (`tsc --watch`) next to the API, or the consumers see a stale `dist`.
- Everything in the package reaches the public web bundle: nothing internal or secret goes here.

## Data

- MongoDB (local replica set with Docker Compose on port 27019, Atlas in the demo). The replica set
  enables transactions.
- Integrity rules are protected with unique indexes, not only with code.
- Standings, leaders and eligibility are computed from approved game data, not stored by hand.
- The CURP (Mexican personal ID) is encrypted in its own collection with an HMAC fingerprint for lookups and is never public.

## Session

Short-lived JWT access token plus a rotated refresh token in an `httpOnly`, `Secure`, `SameSite=Lax`
cookie ([ADR 0002](decisions/0002-technology-stack.md)). Web and API share a domain or a `/api` proxy
so the cookie works across browsers. The web keeps the access token only in memory
([ADR 0007](decisions/0007-web-foundation.md)). Why each choice: [ADR 0010](decisions/0010-authentication-and-organizations.md).

| Endpoint                        | Guards                                                | Success                                         | Failure                                                                              |
| ------------------------------- | ----------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------ |
| `POST /api/auth/login`          | `@Public`, `@AuthThrottle` (+ global)                 | `200` `{ accessToken, expiresIn }` + cookie     | `401 INVALID_CREDENTIALS` (always the same)                                          |
| `POST /api/auth/refresh`        | `@Public`, `CsrfGuard`                                | `200` `{ accessToken, expiresIn }` + new cookie | `401 UNAUTHENTICATED` + cookie cleared, `403`                                        |
| `POST /api/auth/logout`         | `@Public`, `CsrfGuard`                                | `204` + cookie cleared (idempotent)             | `403 CSRF_CHECK_FAILED`                                                              |
| `GET /api/me`                   | `@Authenticated`¹                                     | `200` `MeResponse` (public fields, memberships) | `401 UNAUTHENTICATED`                                                                |
| `PUT /api/me/password`          | `@Authenticated`¹, `@AuthThrottle`                    | `200` `{ accessToken, expiresIn }` + new cookie | `400`, `401`, `409` (see below)                                                      |
| `POST /api/auth/password-reset` | `@Public`, `@AuthThrottle` (+ global), no `CsrfGuard` | `204`, no session                               | `400 PASSWORD_SETUP_TOKEN_INVALID` (always the same), `400 VALIDATION_FAILED`, `409` |

¹ Also `@AllowWhilePasswordChangeRequired`: an account with `mustChangePassword` reaches these two
routes and nothing else.

- **Cookie:** `__Secure-refresh_token` (`refresh_token` when `AUTH_COOKIE_SECURE=false`, never in
  production), `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/api/auth`, no `Domain`, `Max-Age` until
  the token expires; cleared with the same attributes and `Max-Age=0`. Token responses send
  `Cache-Control: no-store`.
- **CSRF** (refresh, logout): `X-Requested-With: fetch` is required; a sent `Origin` must be in
  `CORS_ORIGINS`; without `Origin`, `Sec-Fetch-Site` must be `same-origin` or `none`; with neither
  (non-browser clients) the request passes. Failure → `403 CSRF_CHECK_FAILED`.
- **Login:** lockout per account (`LOGIN_MAX_ATTEMPTS` failures → `LOGIN_LOCKOUT_MINUTES`), the
  password is not checked while locked; unknown, locked or password-less accounts spend one argon2
  verification against a decoy (inactive ones against their own hash), so neither the answer nor its
  timing reveals them. IP rate
  limit `AUTH_RATE_LIMIT_*` in memory; the tracker is `createThrottleTracker` (`common/security`):
  `req.ip`, or the `x-edge-client-ip` header only when `x-edge-proxy-secret` matches `EDGE_PROXY_SECRET`.
- **Password change** (`PUT /api/me/password`, `core/auth/account.service.ts`): the new password
  follows the policy (12–128 code points in the DTO; `differsFromEmail` and `differsFromCurrent` in the
  service, all reported on `newPassword`). A wrong current password → `400 CURRENT_PASSWORD_INCORRECT`
  and counts towards the same lockout as the login; while locked the answer is the same and the
  password is not checked. On success, one transaction stores the hash (`tokenVersion` up,
  `mustChangePassword` and the lockout cleared), revokes every refresh family of the account, records
  `user.passwordChanged` and starts a new family; the old access and refresh tokens answer `401`.
  The store is conditioned on the `tokenVersion` read at the start of the request (optimistic
  concurrency): if another change or a deactivation raised it in between, nothing is written, revoked
  or issued and the answer is `409 PASSWORD_CHANGE_CONFLICT` (audited with reason
  `concurrentChange`). The route is authenticated by the Bearer header (never sent by the browser on
  its own) and does not read the cookie, so it has no `CsrfGuard`; it may still set the cookie for
  `Path=/api/auth`.
- **Password setup links** (`core/auth/password-setup.service.ts`, collection `passwordSetupTokens`):
  256 random bits, returned once as the bare token (`PasswordSetupLinkResponse`) and stored only as
  SHA-256 (unique index), valid 24 hours (`PASSWORD_SETUP_LINK_TTL_MS`, a constant; TTL index). The
  web builds `/reset-password#token=<token>`: the fragment never reaches a server, logs or `Referer`.
  Purposes: `invite` (made with a new account) and `reset` (made by a super admin); a new link deletes
  the account's unused ones, and so does a deactivation. `POST /api/auth/password-reset` checks the
  link (exists, unused, unexpired, account active; one answer for every failure), then the policy
  (`differsFromEmail`), and in one transaction consumes the link with a conditional update
  (`usedAt: null`, not expired: single winner), stores the hash conditioned on the `tokenVersion` it
  read (`tokenVersion` up, `mustChangePassword` and lockout cleared), deletes the other unused links,
  revokes every refresh family and records `user.passwordReset`. An account changed in between →
  transaction aborted, link still usable, `409 PASSWORD_CHANGE_CONFLICT`. No `CsrfGuard`: the route
  neither reads nor sets the cookie, so a cross-site request has no ambient credential to abuse.
- **Audit:** `auth.login.succeeded` (actor: the user), `auth.login.failed` / `auth.login.locked`
  (anonymous actor, the account in `entityId` when it exists, a `reason` code), `auth.logout`,
  `user.passwordChanged`, `auth.passwordChange.failed` (actor: the account, a `reason` code such as
  `concurrentChange` for a lost race; a lock it starts is `auth.login.locked`), `user.passwordReset`
  (reason: the link purpose), `auth.passwordReset.failed` (anonymous actor, the account in `entityId`
  when the link points to one, reason `unknownToken`, `usedToken`, `expiredToken`, `inactiveAccount`,
  `concurrentUse` or `concurrentChange`). Never the typed email, a password or a token.

## Platform administration

Generic endpoints to run the platform. A super admin does everything except the member list, which
is also open to the organization's admins. Every write runs in one transaction with its audit entry
(actor: the caller, with the request id).

| Endpoint                                                              | Policy                       | Success                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/organizations`                                             | `@PlatformRoles(superAdmin)` | `201` `OrganizationResponse` (`409 ORGANIZATION_SLUG_TAKEN`)                                                                                                                                                                              |
| `GET /api/organizations`                                              | `@PlatformRoles(superAdmin)` | `200` page of `OrganizationResponse`, oldest first                                                                                                                                                                                        |
| `PATCH /api/organizations/:organizationId`                            | `@PlatformRoles(superAdmin)` | `200` `OrganizationResponse` with the new `name` / `slug` (only those two; empty body → `400` `atLeastOneField`; nothing changes → unchanged, not audited; `409 ORGANIZATION_SLUG_TAKEN`)                                                 |
| `POST /api/organizations/:organizationId/memberships`                 | `@PlatformRoles(superAdmin)` | `201` `MembershipResponse` (unregistered role → `400` `isOrganizationRole` on `role`; deactivated account → `409` `USER_INACTIVE`)                                                                                                        |
| `DELETE /api/organizations/:organizationId/memberships/:membershipId` | `@PlatformRoles(superAdmin)` | `204` (another organization's membership → `404 MEMBERSHIP_NOT_FOUND`)                                                                                                                                                                    |
| `GET /api/organizations/:organizationId/memberships`                  | `@OrganizationAdmin`         | `200` page of `MembershipResponse` of that organization                                                                                                                                                                                   |
| `GET /api/organizations/:organizationId/members`                      | `@PlatformRoles(superAdmin)` | `200` page of `MembershipWithAccountResponse` (each with `account`: email, display name, active); never the board; `no-store`                                                                                                             |
| `GET /api/users`                                                      | `@PlatformRoles(superAdmin)` | `200` page of `UserResponse` by email; `?email` is a literal, case-insensitive prefix; `no-store`                                                                                                                                         |
| `POST /api/users`                                                     | `@PlatformRoles(superAdmin)` | `201` `{ user, setupLink }` (`invite`), no password, `no-store`                                                                                                                                                                           |
| `PATCH /api/users/:id/status`                                         | `@PlatformRoles(superAdmin)` | `200` `UserResponse`; `inactive` raises `tokenVersion`, revokes every refresh family and deletes unused links; the same status again is a no-op (`200`, nothing written or audited); the last active super admin → `409 LAST_SUPER_ADMIN` |
| `POST /api/users/:id/password-setup-links`                            | `@PlatformRoles(superAdmin)` | `201` `PasswordSetupLinkResponse` (`reset`), `no-store`; earlier unused links stop working; an inactive account → `409 USER_INACTIVE` (nothing written)                                                                                   |

**Last active super admin.** Deactivating the only active super admin (itself included) answers
`409 LAST_SUPER_ADMIN` and writes nothing; the refusal is recorded after the transaction as
`user.statusChange.failed` (actor: the admin, entity: the target, reason `lastSuperAdmin`, no expiry
like the other `user.*` entries). MongoDB transactions use snapshot isolation, which does not
prevent write skew: two super admins deactivating each other would each see the other active and
write a different account. So every deactivation of an active super admin first writes (`$inc`) one
shared document, `platformLocks/activeSuperAdmins`, in its transaction, then counts the other active
super admins. Two such transactions write the same document: one gets a write conflict and is retried
on a fresh snapshot, where it sees the other's change and is refused. Any future path that removes the
role or deactivates a super admin must take the same lock.

**Links of an inactive account.** `POST /api/users/:id/password-setup-links` checks, in its
transaction, an unknown id (`404 USER_NOT_FOUND`) and then an inactive account (`409 USER_INACTIVE`); a
refusal writes nothing (no token, the earlier links kept) and is not audited, like the 404. A
deactivation deletes the unused links, but it cannot see a link a concurrent transaction inserts after
reading the account active, and the reactivation would revive it. So the link transaction first writes
the account (`claimActive`: `$inc` of the internal `revision`, never in a response, matched only while
active; `updatedAt` stays as it is): the two transactions write the same document, one gets a write
conflict and is retried, and either the link is refused or the retried deactivation deletes it. It is
an increment, not a date or a same-value `$set`, because an update that leaves the document unchanged
raises no write conflict. The deactivation needs no increment: it already changes `status` and
`tokenVersion`.

Only a super admin issues setup links: an organization admin resetting a super admin's password would
be a privilege escalation. `POST /api/users` accepts only `email` and `displayName`: platform roles are
never granted through the API. Audit: `organization.created` / `.updated` (changed field names only), `membership.created` / `.deleted`,
`user.created`, `user.activated` / `.deactivated`, `user.statusChange.failed`, `user.passwordSetupLinkCreated` (reason: purpose).

## CI and supply chain

Every change reaches `main` through a pull request. The `main` ruleset
(`.github/rulesets/main.json`) requires seven GitHub Actions checks: quality (`npm run check`),
tests with coverage thresholds, build, CodeQL, `npm audit` with signatures, gitleaks and dependency
review. Actions are pinned by commit SHA and CI installs with `npm ci --ignore-scripts`. How it works
and how to adapt it: [CI guide](guides/ci-and-branch-protection.md); why:
[ADR 0009](decisions/0009-ci-and-supply-chain.md).

## Deployment (demo)

Web on Cloudflare Pages, API on Render, database on MongoDB Atlas free tiers (H7). A Pages Function
proxies `/api/*` to the API, so the web keeps a relative `/api` and the refresh cookie stays
first-party. Variables, first deploy, verification, rotation and rollback:
[deploy guide](guides/deploy.md). Why: [ADR 0011](decisions/0011-demo-deployment.md).
