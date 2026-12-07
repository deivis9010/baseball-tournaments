# Status

Updated: 2026-12-07. Phase: **generic base** (milestones H0–H7). After the base, the baseball domain starts.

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

## In progress

Nothing. Next is H6.

## Pending (deferred on purpose)

- **Field encryption (AES-256-GCM + HMAC fingerprint) is NOT done.** Deferred from H2 to the first
  module that stores sensitive personal data (players' CURP). It must exist before any such field is
  persisted.
- e2e tests for `401`, `403` and another organization on `example`: marked `TODO(H6)` until auth exists.
  The session guard must also honor `@Public()` (`TODO(H6)`).
- Web session work for H6 (`TODO(H6)` in `apps/web`, see [ADR 0007](decisions/0007-web-foundation.md)):
  guard the admin routes with the session; make sign in call `accessTokenStore.set`; call the real
  refresh endpoint and match it in `isRefreshRequest`; clear state and redirect on expiry; do not
  retry a request across session generations (or retry only idempotent methods). CSRF protection on
  the refresh request is also pending; it has no `TODO` in the code yet.
- Baseball error codes: `AppError` is generic and cannot import `contracts/baseball`, so how a domain
  module throws its own codes is an open question (for example a code registry interface in core that
  the domain augments). To decide with the first domain module ([ADR 0008](decisions/0008-contracts-package.md)).
- The web does not translate validation constraint keys yet (`details.fields[].constraints`); forms
  will need texts for them.
- `npm audit` was clean on 2026-12-05 (0 vulnerabilities, from 20 in dev tooling). `npm audit fix` moved
  `cross-spawn` to 7.1.2 (critical). Root `overrides` pin `glob` 14.0.7 and `minimatch` 11.0.10 (moderate),
  because Jest 30.5.2, `test-exclude` 7 and `@nestjs/cli` 12.0.15, the latest releases, still ask for older
  majors. Remove the overrides once those packages depend on the patched versions (Dependabot does not
  edit them; see the [CI guide](guides/ci-and-branch-protection.md)).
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

| Milestone | Content                                                                         |
| --------- | ------------------------------------------------------------------------------- |
| H6        | Auth, users, organizations and audit log                                        |
| H7        | Demo deployed on Render, Cloudflare Pages and Atlas (build the contracts first) |

## Open questions with the league

- Tie-break criteria in standings.
- Minimum inning for a rain-shortened game to count.
