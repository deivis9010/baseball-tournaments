# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Monorepo skeleton with npm workspaces, strict TypeScript, ESLint, Prettier, husky, lint-staged and commitlint.
- Local MongoDB replica set with Docker Compose.
- Project memory for AI and people: `CLAUDE.md`, architecture, status, glossary, standards, AI workflow guide and domain docs.
- ADRs 0001–0005: recording decisions, stack, npm workspaces, generic/domain boundary, languages.
- Claude Code tooling: `planner`, `developer` and `tester` agents, eight skills (`/iterate` and others), rules by folder, `educational` output style, and hooks that format edited files and block access to secrets.
- `npm run check` script that runs lint, typecheck and format check in sequence.
- API base in `apps/api` (NestJS 12): environment validated at startup (`NODE_ENV` required), coded error
  responses `{ code, message?, details? }`, structured logs with pino and `x-request-id`, helmet, CORS
  allow-list, rate limit, 100 kb JSON body limit, JSON 404 outside `/api`, MongoDB connection with
  `sanitizeFilter` and `strictQuery: 'throw'`, `GET /api/health`, Swagger at `/api/docs` in development,
  and the reference `/api/examples` module (development and test only). Jest unit, integration and e2e
  tests on an in-memory MongoDB. `npm run dev -w @baseball-tournaments/api` starts it in watch mode.
- ADR 0006: API foundation.
- Web base in `apps/web` (React 19 + Vite + react-bootstrap): own typed i18n es/en with a language
  selector, coded errors shown as translated text, an HTTP client with a dev `/api` proxy to the API,
  an in-memory access token with a single-flight refresh, public and admin layouts with a skip link and
  a bottom nav on phones, a router with home, admin placeholder and 404 pages, focus moved to the page
  heading and a tab title per route, a PWA manifest with provisional Pokbol icons (no service worker),
  and accessibility fixes (focus visible above the bottom bar, strong focus rings, darker primary
  color). Vitest and Testing Library tests. `npm run dev -w @baseball-tournaments/web` starts it.
- ADR 0007: web foundation.
- Shared contracts package `packages/contracts`, built as ESM to `dist` with the `./core` and
  `./baseball` entry points only: generic error codes grouped by area, error body and validation
  `details` types, pagination, health and `example` shapes, the platform roles and a generic
  `Membership`. Vitest and type tests. `npm run build:contracts` builds it and
  `npm run dev -w @baseball-tournaments/contracts` rebuilds it on change.
- League roles (`board`, `scorer`, `manager`) and `LeagueMembership` on the baseball side of the
  contracts.
- `isValidationErrorDetails` in the web to narrow the `details` of a `VALIDATION_FAILED` error.
- Spanish and English texts for the `example` module error codes.
- ADR 0008: contracts package.
- GitHub Actions workflows: CI (`ci-quality`, `ci-test` with the coverage reports as an artifact,
  `ci-build`), CodeQL (`codeql-analyze`, `security-extended`) and Security (`security-audit` with
  `npm audit` and `npm audit signatures`, `security-gitleaks`, `security-dependency-review` for runtime and development dependencies). Actions
  are pinned by commit SHA, tokens are read-only by default and dependencies install with
  `npm ci --ignore-scripts`.
- Dependabot version updates for npm and GitHub Actions, weekly, grouped, with a cooldown.
- Pull request template with the definition of done, issue forms for bugs and features, and
  `SECURITY.md` with private vulnerability reporting.
- Ruleset for `main` as code in `.github/rulesets/main.json`: pull requests only, the seven checks
  required, branch up to date, no force push or deletion, no bypass.
- CI and branch protection guide (`docs/guides/ci-and-branch-protection.md`) and ADR 0009: CI and
  supply chain.
- API authentication: `POST /api/auth/login`, `/refresh` and `/logout` with short-lived HS256 access
  tokens and a rotated refresh token in a `__Secure-refresh_token` cookie (reuse detection, idle and
  absolute expiry), CSRF checks on the cookie routes, argon2id password hashing, account lockout after
  5 failures and a separate auth rate limit.
- Users, organizations and memberships with opaque organization roles registered by the app; global
  deny-by-default guards that require exactly one access policy per route (`@Authenticated`,
  `@PlatformRoles`, `@OrganizationMember`, `@OrganizationAdmin`, `@OrganizationRoles`).
- `GET /api/me` and `PUT /api/me/password`; super admin routes for organizations, users, memberships
  and one-use password setup links; `POST /api/auth/password-reset`.
- Append-only audit log for auth, user and organization events (`auth.*` entries expire after 365 days).
- `seed` and `password-link` commands for the API, guarded in production by a CLI flag plus
  `CLI_ALLOW_PRODUCTION=true` (`docs/guides/admin-commands.md`).
- Web session: the real refresh endpoint with the CSRF header, refreshes serialized across tabs with a
  Web Lock, session events shared across tabs, and no request replayed under another identity.
- Web sign in page, session provider and controller, and protected admin routes that redirect to sign
  in (with a safe `next` path) or show a 403 page.
- Web account pages: my account, change password (forced when required) and reset password with a
  one-use link.
- ADR 0010: authentication and organizations.
- Demo deploy: a Cloudflare Pages Function proxies `/api/*` to the API on Render, so the web keeps a
  relative `/api` and the refresh cookie stays first-party; the API trusts the client IP it forwards
  only with the shared `EDGE_PROXY_SECRET`.
- Security headers (CSP, HSTS, `X-Frame-Options`, `X-Robots-Tag: noindex`) and immutable asset caching
  for the web on Cloudflare Pages (`apps/web/public/_headers`).
- `sync-indexes` command for the API (diff by default, `--apply` to sync, double production key).
- Render Blueprint `render.yaml` for the API (free plan, deploy after CI checks pass).
- Deploy guide (`docs/guides/deploy.md`): variables, first deploy, verification, rotation, rollback
  and troubleshooting, checked on the first deploy.
- ADR 0011: demo deployment.
- Baseball domain base (B1, part 1): domain error codes declared with `defineErrorCodes` (a malformed,
  repeated or core-clashing code stops the API at startup), baseball contracts (area-prefixed error
  codes, season and tournament statuses with one-way transitions, tournament settings with defaults and
  shared limits, text limits, request and response shapes, date helpers for annual seasons), the API
  `BaseballModule` with `LeagueContextService.assertLeagueExists`, domain audit actions and `toConflict`,
  and es/en texts for every baseball error code delivered to the web core by `ErrorTextProvider`.
- ADR 0012: domain error codes.
- Baseball domain API modules (B1, part 2), all under `/api/organizations/:organizationId/...`, scoped
  by league, audited without values and with names unique per league ignoring case: categories (a
  per-league catalog with an optional slug; delete only when unused), seasons (one per year, closed by
  hand), tournaments (dates inside the season year, status transitions, settings with a change history
  that keeps who, when, why and the values), venues (address and location, deactivated instead of
  deleted) and teams (slug given by the board, lowercase `#rrggbb` colors, deactivated instead of
  deleted). New indexes: run `sync-indexes --apply` on deploy.
- Baseball admin screens (B1, part 3) under `/admin/leagues/:leagueId`: a league picker and league home,
  categories (delete offers to deactivate when the category is in use), seasons with the year-end alert,
  tournaments filtered by season with only the valid status changes, tournament settings (grouped form,
  only the changed fields sent with a required reason, change history newest first), venues (optional
  coordinates with a map link) and teams (colors with a color picker and a hex text). Board members
  edit; other members see the screens read-only. Browser test steps in
  `docs/guides/manual-testing.md`.
- Visual identity (ADR 0013): role-named color tokens with a navy primary, a red accent, a green field
  color and a gold highlight, tested for contrast; a stronger header and bottom bar; a home hero; a sign-in
  card; team color bars and a shared header and empty state for the admin lists; notices with color and
  icon; short motion that respects reduced motion. The `web-design` skill holds the rules for new screens.
- One button family for the whole web app: every action has an icon and text, the same size and width
  within a group, and two looks only (a solid primary for the main action of a screen, an outline for the
  rest). Account, sign-in, error and admin screens use it too. The league home lists its sections as cards
  with an icon each.
- Field encryption base (B2, part 1): `FieldEncryptionService` in `core/crypto` (AES-256-GCM bound to its
  record, a keyring that allows rotation, and an HMAC fingerprint for unique indexes and exact search),
  CURP helpers in the contracts (normalize, validate, mask) and CURP fields redacted from the logs. No
  CURP is stored yet. The API now requires `FIELD_ENCRYPTION_KEYS`, `FIELD_ENCRYPTION_ACTIVE_KEY_ID` and
  `FIELD_FINGERPRINT_KEY` in every environment and does not start without them.
- ADR 0014: field encryption.
- League players (B2, part 2): `/api/organizations/:organizationId/players` to list, search by name (any
  word order, case and accents ignored), read, create and edit, with a `revision` that rejects an edit
  based on old data (`409 PLAYER_REVISION_CONFLICT`); and the "Jugadores" screens under
  `/admin/leagues/:leagueId/players` (list with search, and one screen per player). Board members add and
  edit; other members read. New index: run `sync-indexes --apply` on deploy.
- Player CURP (B2, part 2): `GET` and `PUT /api/organizations/:organizationId/players/:id/identity`, board
  only, and the "Identidad" card on the player screen. The CURP is stored encrypted in `playerIdentities`,
  unique in the league, and only ever shown masked. Saving it requires accepting the current privacy notice;
  correcting it is a separate action (`replace: true`); the CURP of a person under 18 is rejected. New
  indexes: run `sync-indexes --apply` on deploy.
- Reveal and search by CURP (B2, part 3), board only and audited: `POST .../players/:id/identity/reveal`
  answers the full CURP (`playerIdentity.revealed`; `404 PLAYER_CURP_NOT_SET` without one) and
  `POST .../players/search-by-curp` finds the player by the fingerprint of the CURP sent in the body
  (`player.searchedByCurp` with `reason` `found`/`notFound`; under an organization that does not exist,
  `404 PLAYER_NOT_FOUND` like the other reads). The audit entry is written before answering;
  if it fails, nothing is returned. On the web, "Ver CURP" on the "Identidad" card shows it for 30 seconds
  (hidden earlier with "Ocultar", a hidden tab or leaving), and "Buscar por CURP" on "Jugadores" opens the
  new search screen. When the stored CURP cannot be read, the card offers "Corregir CURP" next to
  "Intentar de nuevo".
- Teams registered in a tournament (B2, part 4, team entries): `POST` and `GET` under
  `/api/organizations/:organizationId/tournaments/:tournamentId/team-entries` (and `GET .../:id`). The board
  registers an active team of the league in a `draft` or `active` tournament; each entry stores `joinedOn`
  (the league's today) and status `active`, answers the team's name, slug and colors, and records
  `teamEntry.created`. New codes `TEAM_INACTIVE` (409), `TEAM_ENTRY_EXISTS` (409, also between concurrent
  requests, by the unique index `{leagueId, tournamentId, teamId}`) and `TEAM_ENTRY_NOT_FOUND`; a closed
  tournament answers `409 TOURNAMENT_CLOSED`. On the web, "Equipos de …" on each tournament opens its
  teams screen, with "Inscribir equipo" for the board. Deleting a draft tournament with registered teams
  answers `409 TOURNAMENT_HAS_TEAMS` (cancel it instead), also when a registration races the delete. New
  collection and index: run `sync-indexes --apply` on deploy.
- Team managers (B2, team managers): the board assigns an existing, active account as manager of an active team
  of its league by email (`POST /api/organizations/:organizationId/teams/:teamId/managers`), lists them
  with their email (`GET`) and removes them (`DELETE .../:membershipId`). A manager is a core membership
  of role `manager` with scope `{ type: 'team', id }`; creating accounts stays super admin only. Errors:
  `404 TEAM_NOT_FOUND`, `409 TEAM_INACTIVE`, `404 USER_NOT_FOUND` (unknown or inactive account, one
  answer), `409 MEMBERSHIP_EXISTS`, `404 MEMBERSHIP_NOT_FOUND` for any membership that is not a manager
  of that team. The assignment has its own rate limit (30 per client in 15 minutes). The core gains
  `delegableRoles` in `OrganizationsModule.forRoot` (roles an organization admin may grant: registered,
  never an admin role) and `OrganizationsService.addDelegatedMembership` / `removeDelegatedMembership` /
  `listDelegatedMemberships`, which never know what a scope means. `GET /api/organizations/:organizationId/my-teams`
  gives any member the teams it manages there (empty for everyone else) with their draft or active
  tournaments, and `TeamAccessService` (`managedTeamIds`, `assertCanManageTeam`) narrows a manager to its
  team for the coming roster endpoints. On the web, "Mi equipo" on the league home for managers, and
  "Managers de …" on each team (board) opens its managers screen. No new collection or index.
- Roster proposals (B2, task 9): the board or the team's manager proposes a player for a team of an open
  tournament (`POST /api/organizations/:organizationId/tournaments/:tournamentId/team-entries/:teamEntryId/roster-entries`),
  an existing one (`playerId`) or a new one (`newPlayer` with an optional CURP and the privacy notice),
  written with its identity and entry in one transaction; a new CURP already in the league links to the
  player who has it. `GET` on the same path lists the roster, paginated, for the board, scorers and the
  team's managers. New codes `ROSTER_ENTRY_NOT_FOUND`, `ROSTER_PLAYER_ALREADY_REGISTERED` (details only
  for the board), `ROSTER_TRANSFER_LIMIT_REACHED`, `ROSTER_ONE_CATEGORY_PER_SEASON`, `ROSTER_NUMBER_INVALID`
  and `ROSTER_NUMBER_TAKEN`. `PUT .../players/:id/identity` now lets a manager save the first CURP of a
  player on its roster. Audit `rosterEntry.proposed`. On the web, "Nómina" in "Mi equipo" and "Ver nómina"
  on the tournament teams screen open the roster with "Proponer jugador". New collection `rosterEntries`
  with its indexes and the field `players.rosterRevision`: run `sync-indexes --apply` on deploy.
  CURP privacy: a player linked by CURP is named only to the board until approval (`linkedByCurp`,
  `playerId`/`player` `null` for others, and no manager access to it through `PUT .../identity`); the
  number is checked before the CURP; refused proposals with a CURP, or of an existing player by a
  non-board caller, and a manager's `PLAYER_CURP_TAKEN` are audited (`rosterEntry.proposalRejected`,
  `playerIdentity.setRejected`); proposals have their own rate limit (120 per client in 15 minutes) and
  CURP saves another (30 per client in 15 minutes).
- Roster decisions (B2, task 10): the board approves or rejects a proposed entry
  (`PATCH /api/organizations/:organizationId/tournaments/:tournamentId/team-entries/:teamEntryId/roster-entries/:id/status`
  with `status`, the `revision` it read, a `reason` to reject and a `curpExceptionReason` to approve a
  player without a CURP). It locks the tournament and the player, checks the roster rules again and the
  number among the approved players. New codes `ROSTER_ENTRY_REVISION_CONFLICT`,
  `ROSTER_STATUS_TRANSITION_INVALID` and `ROSTER_CURP_REQUIRED`. Roster entries now answer `revision`,
  `resolvedAt`, `rejectionReason` (everyone who reads the roster) and `curpExceptionReason` (board only).
  An approved entry linked by CURP names its player to the team. Audit `rosterEntry.approved` /
  `rosterEntry.rejected`, never the texts. On the web, "Aprobar" / "Rechazar" in place on the roster for
  the board. New field `rosterEntries.curpExceptionReason`; no index change.
- Roster releases and history (B2, task 11): the board or the team's manager releases an approved entry
  with the same status route (`status: released`, the `revision` it read and a `reason` for the team);
  scorers cannot. The number is free again and the player may be proposed again (another team only
  within `transfersPerPlayer`). `rejected` and `released` are final. Roster entries now answer
  `releaseReason`, `from` (league date of the approval) and `to` (league date of the release); entries
  approved earlier have no `from` (no backfill). New `GET /api/organizations/:organizationId/players/:playerId/roster-entries`
  (board, scorers and managers; a manager only sees its own teams, nobody but the board an entry that
  hides its player). Audit `rosterEntry.released`, never the text. On the web, "Dar de baja" on approved
  players, a "Historial" section on the roster and a roster history on the player's page. New fields
  `rosterEntries.from`, `to`, `releasedAt`, `releasedBy`; no index change.
- Accounts screens for the super admin (admin web, PR A). New `GET /api/users` (super admin, `no-store`)
  lists accounts by email and searches by email prefix, matched literally on the email index. The web
  page `/admin/accounts`, linked from a "Cuentas" card on the league picker, creates an account and
  shows its invitation link once (the token stays in memory and travels in the URL fragment), issues a
  new link (the earlier ones stop working), deactivates (closes the sessions and voids the links; your
  own account signs you out) and reactivates. New error code `USER_INACTIVE` (409): a setup link for a
  deactivated account is refused and nothing is written. New internal `users.revision`, bumped when a
  link is issued so a concurrent deactivation always conflicts; never in a response, no index change.
  New `danger` variant of `ActionButton`.
- League roles screens for the super admin (admin web, PR B). New `GET /api/organizations/:id/members`
  (super admin only, `no-store`) returns each membership with its account (email, display name,
  active); the board keeps `GET …/memberships` without emails. The web page "Roles de la liga", linked
  from a card on the league home only for the super admin, lists the board and the scorers, assigns a
  role to an existing account searched by email (inactive accounts disabled) and removes a role
  (removing the last board member warns). `POST …/memberships` now refuses an inactive account with
  `409 USER_INACTIVE` and writes the account, so a concurrent deactivation conflicts. The web has a
  text for the `isOrganizationRole` constraint on `role`.
- Buscar for the team manager form (board). New `POST …/teams/:teamId/managers/candidate` takes the
  email in the body and answers the active account (`userId`, email, display name), or
  `404 USER_NOT_FOUND` alike for an unknown and an inactive account. It writes nothing and shares the
  assignment rate limit. The form shows whether the account is valid before the board assigns it.
- Leagues screen for the super admin (B3, PR1). New `PATCH /api/organizations/:organizationId` (super
  admin only) renames a league or changes its slug: a request that changes nothing writes nothing, a
  slug of another league answers `409 ORGANIZATION_SLUG_TAKEN`, and each real change records
  `organization.updated` with field names only. The contracts export `UpdateOrganizationRequest`,
  `ORGANIZATION_LIMITS` and `ORGANIZATION_SLUG_PATTERN`, read by the schema, the DTOs and the web.
  The web "Ligas" card in Administration lists the leagues, creates one and renames it inline; the
  identifier is written in lowercase while typing.
- Umpires catalog per league (B3, PR2). `…/organizations/:organizationId/umpires` lists, creates,
  renames, deactivates and reactivates umpires: only a name, unique in the league with case ignored,
  never deleted; every member reads, the board writes; audited as `umpire.*` with field names only.
  The web "Árbitros" section has an active/inactive filter.
- Scheduled games (B3, PR2). `…/tournaments/:tournamentId/games` lets the board schedule a game with
  home and away entries, a league date and time (stored as a UTC instant, returned on the league's wall
  clock) and an active venue; the date must be inside the tournament. Every member lists the games. A
  team within 120 minutes of another scheduled game of the tournament (`409 GAME_TEAM_BUSY`) or a venue
  within 120 minutes anywhere in the league (`409 GAME_VENUE_BUSY`) is refused, with the clashing game
  in `details`; a unique partial index stops the same venue and start. The web "Partidos" page groups
  games by date and links to the clashing game. New indexes need `sync-indexes --apply`.
- Edit and reschedule a game with a reason (B3, PR3). `PATCH …/games/:id` lets the board change the
  start, the venue or the teams; each real change needs a reason (`400 GAME_REASON_REQUIRED`) and adds
  an item to the game's change history, which every member sees (who made it is never returned). The
  request carries the `revision` it read (`409 GAME_REVISION_CONFLICT`, the web offers "Recargar").
  Past dates are allowed; the tournament dates are checked only when the start changes.
- Postpone, reschedule and cancel a game (B3, PR3). `PATCH …/games/:id/status` follows
  `GAME_STATUS_TRANSITIONS`, always with a reason: a postponed game frees its slot and its date is to be
  defined, a reschedule checks every scheduling rule again, and a cancellation is final. The web asks
  in a dialog and shows "Pospuesto (fecha por definir)"; audited as `game.statusChanged`.
- Umpires on games (B3, PR3). The board assigns up to 4 umpires per game, without positions, when it
  schedules or edits it (`400 GAME_UMPIRES_INVALID`); an umpire with another scheduled game within 120
  minutes anywhere in the league is refused (`409 GAME_UMPIRE_BUSY`, with the clashing game). Every
  member sees the names. New multikey index `games {leagueId, umpires, startsAt}` needs
  `sync-indexes --apply`.
- Optional scorer on games (B3, PR3). The board picks one scorer of the league per game
  (`GET …/organizations/:organizationId/scorers`, board only, `no-store`; `409 GAME_SCORER_INVALID`
  otherwise). Only the board and the super admin see who it is; a scorer whose role is removed later
  stays on the game until the board changes it.
- Result statuses for games (B4, PR1). A game may now be `submitted`, `returned` or `published`; once
  it has a result its schedule, umpires, scorer and status are locked (`409 GAME_RESULT_LOCKED`, with
  "Recargar" in the web) and it no longer blocks a team, venue or umpire slot. Badges Enviado,
  Devuelto and Publicado in the games list.
- "Mis partidos" for scorers (B4, PR1). `GET …/organizations/:organizationId/my-games` (scorer role,
  `no-store`, paged, optional `?status=`) lists the games assigned to the caller across the league; the
  league home shows a card only to scorers and the page groups games to capture, returned and
  submitted. New partial index `games {leagueId, scorerId, startsAt, _id}` needs `sync-indexes --apply`.
- Result capture as a draft (B4, PR2). "Capturar" in "Mis partidos" opens the quick capture of a
  `scheduled` or `returned` game once its day has come: runs and innings with steppers, the coin-toss
  winner only on a tie and only when the tournament allows it, and the players who may play that day
  with the optional number written on the sheet. `PUT …/games/:gameId/report` saves one draft per game
  with a `revision` check (`409 GAME_REPORT_REVISION_CONFLICT`, "Recargar"); `GET …/report` and
  `GET …/report/roster` read it. "Mis partidos" hides the games of finished or cancelled tournaments.
- Submit a result for review (B4, PR2). "Enviar a revisión" confirms in a dialog and sends the saved
  draft (`POST …/report/submission`): it becomes version 1, 2… and read-only, and the game moves to
  `submitted` with a history item; audited as `gameReport.submitted`.
- Board review of a submitted result (B4, PR2). "Revisar" on a submitted game shows the score, the
  players and informational warnings, then "Devolver al anotador" with a required comment
  (`POST …/report/return`, the scorer sees the comment on the returned game) or "Aprobar y publicar"
  (`POST …/report/approval`), which checks the rules again, writes the game's result and one appearance
  per player; audited as `gameReport.returned` and `game.published` (reason `selfApproved` when the
  approver submitted it). When the players are refused, the dialog points to "Devolver al anotador".
- New scorer for a returned game (B4, PR2). "Cambiar anotador" on a `returned` game lets the board
  replace a scorer who can no longer resubmit (`PATCH …/games/:gameId` with only `revision` and
  `scorerId`); the new scorer continues the saved draft and the old one loses access. Any other field, a
  reason or `scorerId: null` on a returned game stays `409 GAME_RESULT_LOCKED`, and `submitted` and
  `published` games stay fully locked.
- Published results visible to the league (B4, PR2). Every member sees the score, the innings and the
  coin-toss winner of a published game; "Ver jugadores" (`GET …/games/:gameId/participants`, `no-store`)
  lists who played to the board, the scorers and the managers of both teams.
- Correction of a published result by the board (B4, PR2). "Corregir resultado" (also in a finished
  tournament, never in a cancelled one) takes the whole report and a required reason
  (`POST …/report/correction`): a new approved version replaces the previous one (`superseded`), the
  appearances and the result are replaced, and the history reads `5-3 → 6-3`; audited as
  `game.resultCorrected` without the reason text. A correction that changes nothing is
  `400 GAME_CORRECTION_UNCHANGED`.
- New error codes for the capture (B4, PR2): `GAME_NOT_CAPTURABLE`, `GAME_NOT_STARTED`,
  `GAME_REPORT_NOT_FOUND`, `GAME_REPORT_REVISION_CONFLICT`, `GAME_RESULT_TIED`,
  `GAME_TIEBREAK_NOT_ALLOWED`, `GAME_PARTICIPANTS_INVALID`, `GAME_PARTICIPANT_INVALID` and
  `GAME_CORRECTION_UNCHANGED`, with texts in Spanish and English.
- New collections `gameReports` and `appearances` (B4, PR2). Their indexes need `sync-indexes --apply`:
  `gameReports {leagueId, gameId, version}` (unique, partial on `version`), `gameReports {leagueId,
gameId}` (unique, partial `status: draft`) and `appearances {leagueId, gameId, playerId}` (unique).
  `GameResponse` gains `result` for published games.

### Changed

- Every visible text says "liga" (en: "league") instead of "organización": My account and the
  organization and membership error texts. Code names stay `organization`.
- The accounts search runs while typing, from three characters, after a short pause. The Buscar button
  is gone; Enter still searches at once.
- The slug fields of categories, teams and tournaments write a valid identifier while typing: lowercase,
  no accents, spaces become hyphens and other characters are dropped. The API keeps the same pattern.
- An entry linked by CURP keeps naming its player to managers and scorers once released: only entries
  never approved (`proposed`, `rejected`) hide it. The decision route now admits managers, but only for a
  release; approving and rejecting stay board only (`403`). An approval records `from` in its
  `changedFields`.

- The teams screen of a tournament reads the entries and the team selector again when registering
  answers `409 TEAM_ENTRY_EXISTS` (the list was stale, for example after a registration in another tab):
  the team shows as registered and leaves the selector, and the message stays.
- Registering a team locks the tournament and the team for the rest of its transaction (a new internal
  `revision` counter on both, never returned and without moving `updatedAt`), so a concurrent status
  change, delete or deactivation conflicts with it instead of both committing.
- The text of `TOURNAMENT_CLOSED` no longer speaks only of the rules: "El torneo está terminado o
  cancelado y ya no acepta cambios."

- Request logs keep no personal data typed in a path: every segment that is not an ObjectId or a lowercase
  route word is logged as `:masked`, and the response line adds the matched route template as `route`.
  The early logs of the exception filter mask the path the same way.
- `ParseObjectIdPipe` returns ids in lowercase (uppercase hex is still accepted), and the CURP is bound
  (AAD, fingerprint, audit entry) to the ids of the stored player, so an id written in uppercase no longer
  stores a CURP that the lowercase id cannot decrypt. Nothing was in production, so no data needs fixing.
- Every error response carries `Cache-Control: no-store`, set by the exception filter (401, 403 and 429
  lacked it).
- A typed CURP longer than 64 characters (`CURP_INPUT_MAX_LENGTH`) is `400 VALIDATION_FAILED`
  (`maxLength`) in `PUT .../identity` and in the search by CURP.

- The local MongoDB of Docker Compose listens on port 27019 (was 27017), published on `127.0.0.1` only,
  and pins the `mongo:8.2` image (was `mongo:8`), the same version as the test server.
- The API and the web take their error codes and request and response shapes from the contracts
  package; the API DTOs implement the contract types.
- The root `typecheck`, `test` and `build` scripts, `prepare` and the pre-commit hook build the
  contracts first; `check` runs typecheck, then lint, then format check.
- The web's error body parser keeps `details` only when it is a plain object.
- The web `typecheck` script runs the app, node and test projects and fails at the end, so an error in
  one no longer hides the others.
- The reference `example` module moves to `/api/organizations/:organizationId/examples` and is scoped
  by organization; `ExampleResponse` gains `organizationId`.
- Pagination caps `page` at `MAX_PAGE` (1000).
- Mongoose `autoIndex` is off in production; indexes are built with `sync-indexes`.
- `GET /api/me` memberships carry `organizationName` and `organizationSlug`; My account shows the
  organization name. `AppError` accepts core and domain codes, and `ErrorResponse` is generic over its
  code.
- Domain model: categories are a per-league catalog, seasons are annual and closed by hand, and
  tournaments have their own dates, a slug and a change history.

### Fixed

- Text limits count Unicode code points in every layer (`textLength` in the contracts, used by the web
  forms, the DTO decorators `@MinTextLength`/`@MaxTextLength` and the schema `textLengthValidators`).
  Before, a name of 60 emoji passed the web and the DTO and failed in the schema (which counted UTF-16
  units) with the unmapped key `maxlength`; class-validator also did not count variation selectors. A
  schema rejection now reports `minLength`/`maxLength`, like the DTO.

### Security

- `npm audit` findings in dev tooling fixed (20 to 0, one critical): `cross-spawn` updated, and root
  `overrides` force patched `glob` and `minimatch` until Jest, `test-exclude` and `@nestjs/cli` use them.
- `mongodb-memory-server-core` 12 for the API tests drops a nested `mongodb` driver 7.5.0 with critical
  advisories (GHSA-qmhq-mh7j-xr7c, GHSA-77w5-j825-v4qm); the tests keep the MongoDB 8.2.6 server.
