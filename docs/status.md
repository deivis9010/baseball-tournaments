# Status

Updated: 2026-12-31. Phase: **B4, result capture and review**. B3 is merged (PR3 #42). B4 PR1 (tasks
1–3: shared admin check, result statuses and schedule lock, "Mis partidos" for the scorer) is merged
(#43). B4 PR2 in progress: tasks 4 (draft capture), 5 (submit to review), 6 (board review) and 7 (board
correction of a published result) done.

The orchestrator (`/iterate`) updates this file when an iteration closes.

## Done

- **H0 — Monorepo skeleton** (2026-11-26): npm workspaces, strict TypeScript, ESLint (no `any`, undeclared
  dependencies, generic/domain boundary), Prettier, husky + lint-staged + commitlint, VS Code settings,
  local MongoDB replica set.
- **H1 — AI tooling and project memory** (2026-11-26): `CLAUDE.md`, `docs/` (architecture, status,
  glossary, standards, AI workflow guide, domain), ADRs 0001–0005, `.claude/` (agents, skills, rules,
  settings, hooks, `educational` output style), root `npm run check` script. Validated by a trial
  `/iterate` run (planner → developer → tester) that added `npm run check`.
- **H2 — API base (NestJS)** (2026-11-30): `apps/api` with NestJS 12, validated config (`NODE_ENV`
  required), coded errors through a global filter, pino logs with request id and redaction, HTTP
  security (helmet, CORS allow-list, rate limit, body limit, JSON 404 outside `/api`), MongoDB
  connection with query hardening, `GET /api/health`, the reference `example` module (development and
  test only) and Jest unit, integration and e2e tests with thresholds. Decisions in
  [ADR 0006](decisions/0006-api-foundation.md).
- **H3 — Web base (React + Vite + Bootstrap)** (2026-12-01): `apps/web` with React 19, Vite 8,
  react-bootstrap and react-router 8 (data router, two-level error boundary, focus moved to the `h1`
  and tab title per route), own typed i18n es/en with a language selector and the Pokbol brand, coded
  errors translated (plus client-only `NETWORK_ERROR` and `UNEXPECTED_RESPONSE`), an HTTP client with a
  dev `/api` proxy, an in-memory access token with a single-flight refresh seam, public and admin
  layouts with a skip link and a bottom nav on phones, a 404 page, a PWA manifest with provisional own
  icons (no service worker), and accessibility fixes (focus visible above the bottom bar, strong focus
  rings, darker primary). Vitest and Testing Library tests with thresholds. Decisions in
  [ADR 0007](decisions/0007-web-foundation.md).
- **H4 — Shared contracts** (2026-12-05): `packages/contracts` built as an ESM package to `dist` with
  only the `./core` and `./baseball` entry points; generic error codes grouped by area, error body and
  validation `details` types, pagination, health and `example` shapes, platform roles and a generic
  `Membership`, and the league roles on the baseball side. The API DTOs `implements` the contracts and
  the web takes its codes from them (plus its client-only codes), parses error bodies with
  `parseErrorResponse` and narrows validation `details` with `isValidationErrorDetails`. Root scripts
  build the contracts first. Vitest and type tests in the package. Decisions in
  [ADR 0008](decisions/0008-contracts-package.md).
- **H5 — CI and security** (2026-12-07): `npm audit` cleaned (0 findings); GitHub Actions workflows
  `ci.yml` (`ci-quality`, `ci-test`, `ci-build`), `codeql.yml` (`codeql-analyze`) and `security.yml`
  (`security-audit`, `security-gitleaks`, `security-dependency-review` on runtime and development
  dependencies) with actions pinned by SHA and `npm ci --ignore-scripts`; Dependabot for npm and
  actions; pull request template, issue forms and `SECURITY.md`; the web `typecheck` runs all three
  projects before failing; the `main` ruleset as code, applied with no bypass; repository settings
  (private vulnerability reporting, Dependabot alerts and security updates, GitHub-owned actions only
  with SHA pinning, read-only workflow token). A drill pull request (#6, closed without merge) made
  `ci-test`, `security-audit`, `security-dependency-review` and `security-gitleaks` fail and the merge
  was refused. The [CI guide](guides/ci-and-branch-protection.md) and
  [ADR 0009](decisions/0009-ci-and-supply-chain.md) record it.
- **H6 — Auth, users, organizations and audit log** (2026-12-09): API (PR #11): accounts with argon2id
  and an atomic login lockout; HS256 access tokens with only `sub`/`tv`, rotated refresh tokens in a
  `__Secure-` cookie with reuse detection, CSRF checks and an auth rate limit; global deny-by-default
  guards (session, then exactly one access policy per route); organizations and memberships with opaque
  roles registered by the app (403 for a non-member organization, 404 for another organization's
  resource); append-only audit log; `GET /api/me`, `PUT /api/me/password` with optimistic concurrency;
  super admin routes for organizations, users, memberships and one-use password setup links; the last
  active super admin protected; `seed` and `password-link` commands with a double production key.
  Web: real refresh with the CSRF header, serialized across tabs with a Web Lock, no replay under
  another identity; session provider and controller, sign in, protected routes, my account, password
  change and reset by link. Decisions in
  [ADR 0010](decisions/0010-authentication-and-organizations.md).
- **H7 — Demo deploy** (2026-12-14): API (PR #16): the client IP from the edge proxy is trusted only
  with a shared secret (`EDGE_PROXY_SECRET`, startup warning in production when missing, header
  redacted in logs); `autoIndex` off in production and the `sync-indexes` command (diff, `--apply`,
  double production key); `render.yaml` Blueprint (free, virginia, deploy after checks pass). Web
  (PR #17): a Pages Function proxies `/api/*` to the API so the refresh cookie stays first-party;
  security headers (CSP, HSTS, `X-Frame-Options`, `noindex`) and immutable asset caching in
  `public/_headers`. Live on Cloudflare Pages, Render free and MongoDB Atlas M0; sign in, forced
  password change, reload and sign out checked on the public URL. Steps and the problems met:
  [deploy guide](guides/deploy.md). Decisions in [ADR 0011](decisions/0011-demo-deployment.md).

- **B1 — Domain base** (2026-12-17): baseball error codes, categories (per-league catalog), seasons,
  tournaments with settings, venues and teams. Docs in [docs/domain](domain/). Three pull requests:
  - PR1 (#21, tasks 1–5): domain docs, ADR 0012 and domain error codes, baseball contracts, the API
    domain base (`BaseballModule`, `LeagueContextService`), web domain error texts and organization
    names in `GET /api/me`.
  - PR2 (#22, tasks 6–11): API modules for categories, seasons, tournaments with settings, venues and
    teams, with an OWASP review of the five modules. The new collections and indexes need
    `sync-indexes --apply` in production (`autoIndex` is off there); applied on 2026-12-21.
  - PR3 (tasks 12–16): admin screens for the league, categories, seasons, tournaments, tournament
    settings, venues and teams; text lengths counted in code points in the web, DTOs and schemas.
    Browser steps in [manual testing](guides/manual-testing.md).
  - Deferred: the team logo (needs file storage) and the public portal.

- **V1 — Visual identity** (2026-12-18): role-named color tokens in `theme.css` (navy primary, red seam
  accent, green field, gold highlight) with a test that fails on low contrast; a stronger header and
  bottom bar; a home hero with the sections to come; the sign-in card; a shared list header and empty
  state for the admin lists (teams with the team color bar, venues, categories, seasons, tournaments);
  notices with color and icon; short motion that respects reduced motion. The `web-design` skill holds
  the rules for new screens. Decisions in [ADR 0013](decisions/0013-visual-identity-and-color-tokens.md).

- **B2 — Players and rosters** (2026-12-24), in three pull requests:
  - PR1 (#30, tasks 1–3, merged 2026-12-21): field encryption keys and
    `FieldEncryptionService` ([ADR 0014](decisions/0014-field-encryption.md)), CURP helpers in the
    contracts. No screen and no stored CURP yet.
  - PR2 (#31, tasks 4–6, merged 2026-12-22): league players with search by name, the CURP
    encrypted with the privacy notice and shown masked (a minor's CURP is rejected), reveal for 30 s and
    search by CURP, both audited. Logged paths mask segments that could hold personal data and every
    error response is `no-store`. Browser steps in [manual testing](guides/manual-testing.md) 4.8–4.10.
  - PR3 (#32, tasks 7–11, merged 2026-12-24): the board registers teams in
    tournaments; the board assigns existing accounts as team managers and managers see "my team"; the
    board or the team's manager proposes players (existing, or new with an optional CURP that links to the
    league's player, hidden from non-board roles until approved); the board approves (CURP or a written
    exception) or rejects; the board or the manager releases an approved player; roster and player
    history. Browser steps in [manual testing](guides/manual-testing.md) 4.11–4.15.

- **Admin web — super admin screens** (2026-12-28), in three pull requests:
  - PR A (#33, tasks 1–5, merged 2026-12-27): accounts. `GET /api/users` lists and searches by
    email prefix (escaped, anchored, uses the email index); the web accounts page creates an account and
    shows its invitation link once (token only in memory, in the URL fragment), issues a new link,
    deactivates and reactivates. A setup link for an inactive account answers `409 USER_INACTIVE`;
    issuing a link bumps an internal `revision` of the account so a concurrent deactivation always
    conflicts. Browser steps in [manual testing](guides/manual-testing.md) 4.16.
  - PR B (#34, tasks 6–9, merged 2026-12-27): league roles (board, scorer) of a league. Decided
    2026-12-24: the accounts behind the memberships are shown only to the super admin, and the API
    refuses a role for an inactive account. `GET /api/organizations/:id/members` (super admin only,
    `no-store`) returns each membership with its account; the board keeps `GET …/memberships`, ids only.
    The web roles page lists the board and the scorers, assigns a role to an existing account (inactive
    accounts disabled; the API answers `409 USER_INACTIVE` and writes the account so a concurrent
    deactivation conflicts) and removes a role (removing the last board member only warns). Browser
    steps in [manual testing](guides/manual-testing.md) 4.17.
  - #39 (merged 2026-12-28): the accounts search runs while typing; the board checks an email before
    assigning a manager (`POST …/teams/:teamId/managers/candidate`, writes nothing, `404` alike for an
    unknown and an inactive account); slug fields write lowercase identifiers while typing.
- **B3 — Umpires and scheduled games** (2026-12-29), plan approved 2026-12-28, in three pull
  requests. Decided with the user: the board sees the scorers of its league (scorer assignment stays
  in B3), the UI says "Ligas" everywhere, and umpires have no positions (they rotate).
  - PR1 (#40, tasks 1–2, merged 2026-12-28): `PATCH /api/organizations/:organizationId` renames
    a league (super admin only, no-op writes nothing, `409 ORGANIZATION_SLUG_TAKEN`, audited with field
    names only) and the web "Ligas" screen creates and renames leagues. A slug with capitals is never
    valid. No index change. Browser steps in [manual testing](guides/manual-testing.md) 4.18.
  - PR2 (#41, tasks 3–5, merged 2026-12-29): a per-league umpires catalog (name only, unique with
    case ignored, deactivated never deleted, read by every member, written by the board); the board
    schedules a game (home and away entries, league date and time stored as a UTC instant, active venue,
    date inside the tournament) and every member lists a tournament's games; a team within 120 minutes
    of another scheduled game of the tournament (`409 GAME_TEAM_BUSY`) or a venue within 120 minutes
    anywhere in the league (`409 GAME_VENUE_BUSY`) is refused, with the clashing game in `details`.
    Postponed and cancelled games never block. Needs `sync-indexes --apply` in production: `umpires
{leagueId, name}` (unique, name collation), `games {leagueId, tournamentId, startsAt, _id}` and
    `games {leagueId, venueId, startsAt}` (unique, partial `status: scheduled`). Browser steps in
    [manual testing](guides/manual-testing.md) 4.19–4.21.
  - PR3 (#42, tasks 6–10, merged 2026-12-29): the board edits a game (start, venue, teams)
    with a reason, kept in a `changeHistory` every member sees (who made it is never returned), with a
    `revision` check (`409 GAME_REVISION_CONFLICT`, "Recargar"); the date rule runs on an edit only when
    the start changes, and past dates are allowed. The board postpones (no date needed), reschedules and
    cancels (final) along `GAME_STATUS_TRANSITIONS`, always with a reason. Up to 4 umpires per game, no
    positions, busy within 120 minutes anywhere in the league (`409 GAME_UMPIRE_BUSY`). An optional scorer
    per game (`409 GAME_SCORER_INVALID`), picked from `GET …/scorers` and shown only to the board and the
    super admin; a scorer whose role is removed later stays until the board changes it. Docs closed
    (task 10). Needs `sync-indexes --apply` in production for `games {leagueId, umpires, startsAt}`
    (multikey, partial `status: scheduled`, not unique). Browser steps in
    [manual testing](guides/manual-testing.md) 4.22–4.25.
  - Decided 2026-12-28: the board sees the scorers of its own league with their name and email
    (`GET /api/organizations/:organizationId/scorers`, board and super admin, `no-store`), which partly
    reverses the 2026-12-24 rule that only the super admin sees the accounts behind memberships. Reason:
    the board must pick a scorer per game, and it already sees the name and email of its team managers.
    `GET …/members` stays super admin only. The scorer of a game is returned only to the board and the
    super admin ([scorer assignment](domain/rules.md#scorer-assignment-d)).

## In progress

- **B4 — Result capture and review**, plan approved 2026-12-29, in three pull requests (provisional
  players, roster deadline and forfeit by offense moved to B4b). PR1 (tasks 1–3, done 2026-12-30,
  pending merge). Task 1 (refactor, shared organization admin check) done. Task 2 done:
  `GAME_STATUSES` adds `submitted`, `returned` and `published` with their own
  `GAME_RESULT_TRANSITIONS`; the board's status changes never reach them; a game in a result status has
  its schedule locked (`409 GAME_RESULT_LOCKED`) and no longer blocks a slot. The report shapes
  (`GameResult`, `GameParticipant`, `GameReportResponse`) are in the contracts, not used by an endpoint
  yet. Browser steps in [manual testing](guides/manual-testing.md) 4.26 (through MongoDB until task 5).
  Task 3 done: N1 "Mis partidos" for the scorer. `GET /api/organizations/:organizationId/my-games`
  (scorer role, `no-store`, paged) lists the caller's games of every tournament of the league,
  `scheduled`, `returned` and `submitted` by default (`?status=` also takes `published`); the service
  checks the scorer membership again (empty page without it). The league home shows a "Mis partidos"
  card only to scorers; the page groups "Por capturar", "Devueltos" and "Enviados". New index
  `games {leagueId, scorerId, startsAt, _id}` (partial on `scorerId`, not unique). Browser steps in
  [manual testing](guides/manual-testing.md) 4.27.
  PR2 (tasks 4–8) in progress. Task 4 done: the scorer saves a draft of a `scheduled` or `returned` game
  (`PUT …/games/:gameId/report`, one draft per game with its `revision`; reads `GET …/report` and
  `GET …/report/roster`), with the [capture rules](domain/rules.md#result-capture-scorer-d-built-draft-and-submission)
  (score, innings, coin toss only on a tie and when the tournament allows it, players who may play that
  day). New collection `gameReports` and 8 error codes. "Mis partidos" hides the games of finished or
  cancelled tournaments (decided 2026-12-30) and offers "Capturar". Screen N2 built as a draft. Browser
  steps in [manual testing](guides/manual-testing.md) 4.28.
  Task 5 done: the scorer submits the draft to review (`POST …/report/submission` with the game and draft
  revisions, one transaction): the draft becomes version N, `submitted` and immutable; the game moves to
  `submitted` with the next revision and a history item; audit `gameReport.submitted`. The rules of a save
  run again on the stored draft. The page confirms in a dialog and then shows the submission read-only.
  Browser steps in [manual testing](guides/manual-testing.md) 4.29.
  Task 6 done: the board reviews a submitted result (D9) and returns it with a required comment
  (`POST …/report/return`) or approves and publishes it (`POST …/report/approval`), each in one
  transaction with the [review rules](domain/rules.md#result-review-board-d-built). Publishing writes
  `games.result`, one `scoresheet` appearance per player (new collection `appearances`) and the audit
  `game.published` (reason `selfApproved` when the approver submitted it). Every member sees the score;
  `GET …/participants` shows who played to the board, the scorers and the managers of both teams. The
  draft of a returned game shows the board's comment. Browser steps in
  [manual testing](guides/manual-testing.md) 4.30.
  Task 7 done: the board corrects a published result (`POST …/report/correction`, the whole report and a
  reason, one transaction) with the [correction rules](domain/rules.md#result-correction-board-d-built):
  also in a finished tournament, never in a cancelled one. The correction is the next version, directly
  approved; the previous one becomes `superseded`; the appearances and `games.result` are replaced, the
  history shows `5-3 → 6-3` with the code `resultCorrected`, and `game.resultCorrected` is audited
  without the reason text. New error code `GAME_CORRECTION_UNCHANGED`. The approval dialog now points the
  board to "Devolver al anotador" when the players are refused. Browser steps in
  [manual testing](guides/manual-testing.md) 4.31.

## Pending (deferred on purpose)

- **Scheduling, to confirm with the league:** the 120-minute gap between games is an assumption (it may
  become a tournament setting). A game left `scheduled` in a finished tournament still holds its venue;
  the board cancels it (task 7). Not enforced yet: the same club in two tournaments at once, scorer
  double booking, same-day warnings.
- **Production indexes for B3 (merged):** run `sync-indexes` (diff, `--apply`, diff) as
  in [deploy guide](guides/deploy.md) 4.5. PR2: `umpires {leagueId, name}` (unique, name collation),
  `games {leagueId, tournamentId, startsAt, _id}` and `games {leagueId, venueId, startsAt}` (unique,
  partial). PR3: `games {leagueId, umpires, startsAt}` (multikey, partial, not unique);
  without it the "umpire busy" check scans the league's games.
- **Production indexes for B4 (PR1 merged):** run `sync-indexes` (diff, `--apply`, diff) as in
  [deploy guide](guides/deploy.md) 4.5 for `games {leagueId, scorerId, startsAt, _id}` (partial on
  `scorerId` existing, not unique); the query is not hinted, so without it "my games" still answers,
  reading every game of the league's open tournaments through another index.
- **Production indexes for B4 PR2 (after it merges):** run `sync-indexes` for
  `gameReports {leagueId, gameId, version}` (unique, partial on `version` existing) and
  `gameReports {leagueId, gameId}` (unique, partial `status: draft`); without the second one two first saves at once could create two drafts.
  Task 6 adds `appearances {leagueId, gameId, playerId}` (unique); without it a duplicated appearance
  would not be refused.
- **Browser checks of B3 and B4 not done yet:** manual testing 4.18–4.31, phone view (360 px) and keyboard.
- Known limit: `OrganizationsService.listMembershipsOfRole` reads at most `ROLE_MEMBERS_LIMIT` (500)
  memberships and truncates silently, so a league with more scorers would not list them all in
  `GET …/scorers`. Far above a league's size; page it or report the truncation if it ever matters.
- Deferred in the games screen: a "Ver partido" link in the reschedule dialog when it answers a double
  booking (the form has it; the dialog shows only the text). Move `.choice-check` (league roles) and
  `.game-umpire-check` (games), which are the same checkbox row, into `core/ui`.
- `CategoriesRepository.bumpRevision` does not pass `timestamps: false`, so locking a category bumps its
  `updatedAt`; venues, umpires and tournaments already skip it.
- **The board creating accounts (D12):** decided 2026-12-23, only the super admin creates accounts; the
  board assigns roles to accounts that exist. The board creating a manager's account is left for later.
- **Production indexes for B2 PR2 (merged, not applied yet):** run `sync-indexes` (diff, `--apply`, diff) against
  production as in [deploy guide](guides/deploy.md) 4.5, before the players screens are used there.
  Expected to create `players {leagueId, normalizedName, _id}` (name collation, not unique),
  `playerIdentities {playerId}` (unique) and `playerIdentities {leagueId, curpHash}` (unique, partial).
  Without them a CURP is not unique in the league. In Git Bash, call `command node` inside `$(...)`,
  because `node` may be an alias of `winpty node` there and returns nothing when captured.
- **Production indexes for B2 PR3 (merged, not applied yet):** run `sync-indexes` the same way.
  Expected to create `teamEntries {leagueId, tournamentId, teamId}` (unique), `rosterEntries
{leagueId, tournamentId, playerId}` (unique, partial `active: true`), `rosterEntries {leagueId,
teamEntryId, number}` (unique, partial `status: approved`), `rosterEntries {leagueId, teamEntryId,
number, _id}` and `rosterEntries {leagueId, playerId, tournamentId}`. Without the unique ones two teams
  could hold the same player in a tournament.
- **Browser checks of B2 PR3 not done yet:** manual testing 4.11–4.15, phone view and keyboard.
- **Browser checks of the accounts screens not done yet:** manual testing 4.16, phone view, keyboard and
  the focus ring of the new `danger` button.
- **Browser checks of the league roles screens not done yet:** manual testing 4.17, phone view (360 px)
  and keyboard.
- `apps/api/test/integration/auth/refresh-tokens.spec.ts` (rotation) failed a few times under a loaded full
  run during the admin web PR A and passed alone every time. Review it with the other flaky tests.
- Deferred in the admin web: an "invitation pending" mark on accounts (needs a `passwordSet` field),
  the `invite` purpose for a new link of an account that never set a password (today `reset`), and the
  email and display name limits shared through the contracts (the web repeats 254 and 80), and the
  `isOrganizationRole` constraint name, which the web repeats too.
- Three API tests failed once each under a loaded full run and passed on rerun (B2 PR3): `tournaments.spec.ts:686`,
  `tournaments.e2e-spec.ts:601` and an earlier `venues.e2e-spec.ts` (fixed). Review e2e timeouts and isolation together.
- **Browser checks of B2 PR2 not done yet:** manual testing 4.8–4.10, phone view and keyboard.
- A focused API test run during the B2 task 6 review hung for over an hour once and passed on rerun;
  watch for an open handle if it repeats.

- **Visual identity checks not done yet (V1):** open the screens at 360 px and on a real phone in sunlight,
  check the red accent and the palette with the brand owner, and check the reduced-motion setting in the
  browser. The contrast of the text tokens is tested; the look is not.
- The web reads the leagues and roles from `GET /api/me` once per session, so a role change shows after
  the next sign in. Only what the UI offers is stale: the API checks the role on every request.

- **Field encryption keys:** set in Render on 2026-12-21 ([deploy guide](guides/deploy.md)); keep the
  backup outside Render. There is no command yet to re-encrypt values or to recompute fingerprints.
- A name made only of invisible characters (for example a zero-width space) is accepted: `@Trim` is
  shared by every DTO, so fix it there in a separate task.
- The CURP check accepts sex `X`; not confirmed yet with an official source.
- The per-IP auth rate limit is in memory, for one instance (the account lockout is stored in
  MongoDB). A second API instance needs a shared store.
- Deploy checks not done yet ([deploy guide](guides/deploy.md), section 5): refresh cookie
  attributes in DevTools, `/assets/*` caching and `/api/*` headers, a large JSON response through the
  proxy (`content-encoding`), the per-client rate limit from two networks, the cold start retry, and
  what `req.ip` is on a direct call to Render.
- `sync-indexes` and `seed` accept a `MONGODB_URI` without a database name and then work on `test`;
  in production they could refuse it. Seen on the first deploy (the commands failed with
  `not authorized`, nothing was written).
- Rotating `JWT_ACCESS_SECRET` does not sign anyone out (refresh tokens are not signed with it), and
  there is no command to end every session at once.
- Audit log read endpoint and screen (D14): entries are written and indexed by organization, but
  nothing reads them yet.
- A super admin passes every organization policy, even for an organization id that does not exist:
  domain services must check that the organization exists before writing under it
  ([ADR 0010](decisions/0010-authentication-and-organizations.md)). B1 adds
  `LeagueContextService.assertLeagueExists` for that; every domain write must call it.
- Three near-identical `toConflict` helpers (core organizations, the `example` module and
  `modules/league`). Unify them in `common/` (accepting core and domain codes) in a separate cleanup.
- `apps/api/test/integration/modules/tournaments/tournaments.spec.ts:686` (audit entry with only generic keys)
  failed once in a full API run (B2 PR3, 2026-12-23) and passed alone 3/3. Likely cause: `find({ entityId })`
  without `sort` picks one entry of a set that is not unique.
- `apps/web/test/core/auth/pages/ChangePasswordPage.spec.tsx` hit the 5 s test timeout once under a
  full monorepo run (B1, 2026-12-15) and passed on every rerun. Watch it in CI; raise its timeout or
  split it if it repeats.
- `PasswordHasher.needsRehash` exists but the login does not call it yet; wire it before changing the
  argon2id parameters.
- Accepted: a password reset by link while another account's session is open in the browser signs out
  every tab.
- Deferred on purpose after H6: emails (invitations and resets by email), breached password checks
  (HIBP), MFA, and a list of active sessions.
- The web translates validation constraint keys (`details.fields[].constraints`) only for the password
  fields and the membership `role` (`isOrganizationRole`); other forms will need texts for theirs.
- `npm audit` was clean on 2026-12-05 (0 vulnerabilities, from 20 in dev tooling). `npm audit fix` moved
  `cross-spawn` to 7.1.2 (critical). Root `overrides` pin `glob` 14.0.7 and `minimatch` 11.0.10 (moderate),
  because Jest 30.5.2, `test-exclude` 7 and `@nestjs/cli` 12.0.15, the latest releases, still ask for older
  majors. Remove the overrides once those packages depend on the patched versions (Dependabot does not
  edit them; see the [CI guide](guides/ci-and-branch-protection.md)).
- Dependabot ignores major updates of `typescript` (TypeScript 7 breaks the `typescript-eslint` peer
  range, PR #10) and of `@types/node` (pinned to the runtime major, Node 24). Revisit when
  `typescript-eslint` supports TypeScript 7 or when `engines` moves to a new Node major
  (`.github/dependabot.yml`).
- Dependabot runs npm with its own Node version and `.npmrc` has `engine-strict=true`, so its npm
  updates may fail if that version is outside `engines` (Node `>=24 <25`). Watch the first Dependabot
  pull requests.
- The first Dependabot runs (2026-12-07) hit a GitHub Actions outage: one ended in `startup_failure`
  with no log and the rest stayed queued. Its alerts are all fixed. Check that the Monday run
  completes; if `startup_failure` repeats, look at the allowed actions and SHA pinning settings first.
- A disabled ruleset named "main rule" exists next to the active `main` ruleset (created in the UI).
  Delete it or keep it disabled; the active one is `.github/rulesets/main.json`.
- The app icons are provisional own artwork. The league's real logo replaces them only after the league
  gives permission to publish it.
- Manual checks of the web not done yet: install on Android (maskable icon and splash), screen readers
  (NVDA, TalkBack, VoiceOver), and safe area and zoom on a real phone.

## Next

| Milestone | Content                                                                                  |
| --------- | ---------------------------------------------------------------------------------------- |
| B3        | Apply the B3 indexes in production; run the browser checks 4.18–4.25.                    |
| B4        | Apply the PR1 index; PR2 task 8 (tasks 4–7, draft, submit, review and correction, done). |

## Open questions with the league

- Tie-break criteria in standings.
- Minimum inning for a rain-shortened game to count.
- Minors (children's category): is the consent of a parent or guardian needed to store their CURP?
  Until the league answers, a minor's CURP is rejected, from task 5 on ([rules](domain/rules.md#curp-privacy)).
- Can the board still reject a pending proposal once its tournament is finished or cancelled? Today it
  answers `409 TOURNAMENT_CLOSED`.
- Can the number of games of a tournament be changed once the tournament has started? Not modeled yet.
