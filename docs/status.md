# Status

Updated: 2026-11-30. Phase: **generic base** (milestones H0–H7). After the base, the baseball domain starts.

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

## Pending (deferred on purpose)

- **Field encryption (AES-256-GCM + HMAC fingerprint) is NOT done.** Deferred from H2 to the first
  module that stores sensitive personal data (players' CURP). It must exist before any such field is
  persisted.
- e2e tests for `401`, `403` and another organization on `example`: marked `TODO(H6)` until auth exists.
  The session guard must also honor `@Public()` (`TODO(H6)`).

## Next

| Milestone | Content                                                                           |
| --------- | --------------------------------------------------------------------------------- |
| H3        | Web base: React + Bootstrap, i18n es/en, public and admin layouts, PWA            |
| H4        | Shared contracts used by api and web                                              |
| H5        | CI and security: CodeQL, dependency audit, gitleaks, Dependabot, protected `main` |
| H6        | Auth, users, organizations and audit log                                          |
| H7        | Demo deployed on Render, Cloudflare Pages and Atlas                               |

## Open questions with the league

- Tie-break criteria in standings.
- Minimum inning for a rain-shortened game to count.
