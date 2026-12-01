# Status

Updated: 2026-12-01. Phase: **generic base** (milestones H0–H7). After the base, the baseball domain starts.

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
- Web error codes, response types and error `details` come from a web-local list until H4 moves them
  to the contracts package (`TODO(H4)`).
- The app icons are provisional own artwork. The league's real logo replaces them only after the league
  gives permission to publish it.
- Manual checks of the web not done yet: install on Android (maskable icon and splash), screen readers
  (NVDA, TalkBack, VoiceOver), and safe area and zoom on a real phone.

## Next

| Milestone | Content                                                                           |
| --------- | --------------------------------------------------------------------------------- |
| H4        | Shared contracts used by api and web                                              |
| H5        | CI and security: CodeQL, dependency audit, gitleaks, Dependabot, protected `main` |
| H6        | Auth, users, organizations and audit log                                          |
| H7        | Demo deployed on Render, Cloudflare Pages and Atlas                               |

## Open questions with the league

- Tie-break criteria in standings.
- Minimum inning for a rain-shortened game to count.
