# Status

Updated: 2026-11-26. Phase: **generic base** (milestones H0–H7). After the base, the baseball domain starts.

The orchestrator (`/iterate`) updates this file when an iteration closes.

## Done

- **H0 — Monorepo skeleton** (2026-11-26): npm workspaces, strict TypeScript, ESLint (no `any`, undeclared
  dependencies, generic/domain boundary), Prettier, husky + lint-staged + commitlint, VS Code settings,
  local MongoDB replica set.
- **H1 — AI tooling and project memory** (2026-11-26): `CLAUDE.md`, `docs/` (architecture, status,
  glossary, standards, AI workflow guide, domain), ADRs 0001–0005, `.claude/` (agents, skills, rules,
  settings, hooks, `educational` output style), root `npm run check` script. Validated by a trial
  `/iterate` run (planner → developer → tester) that added `npm run check`.

## In progress

- **H2 — API base (NestJS)** (branch `feat/h2-api-base`)
  - [x] Workspace `apps/api` and toolchain (Nest CLI, Jest with thresholds) (2026-11-26)
  - [x] Validated config, coded errors, structured logs, HTTP security (2026-11-27)
  - [ ] Database, health, layered `example` module (disabled in production)
  - [ ] Docs, ADR 0006, OWASP review. The ADR must record: Nest 12 ESM-only + Jest VM modules flag
        (warning silenced, revisit in H5); `rejectOutsidePrefix` (unprefixed routes → JSON 404);
        `TRUST_PROXY=true` means one hop; helmet CSP `upgrade-insecure-requests` breaks Swagger over
        plain-http LAN IPs; health without terminus; `example` disabled in production;
        `strictQuery: 'throw'` (fail closed); tests on mongodb-memory-server (Mongo 8.2.6) with the
        `MONGODB_TEST_URI` opt-in; local Docker Mongo on port 27018 (27017 is often taken by a
        native MongoDB service on Windows).
  - [ ] Task 8: map mongoose `CastError`/`ValidationError` to `400 VALIDATION_FAILED` (no values).

## Pending (deferred on purpose)

- **Field encryption (AES-256-GCM + HMAC fingerprint) is NOT done.** Deferred from H2 to the first
  module that stores sensitive personal data (players' CURP). It must exist before any such field is
  persisted.
- e2e tests for `401`, `403` and another organization on `example`: marked `TODO(H6)` until auth exists.

## Next

| Milestone | Content                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------- |
| H2        | API base (NestJS): validated config, coded errors, security, health, layered `example` module, tests with thresholds |
| H3        | Web base: React + Bootstrap, i18n es/en, public and admin layouts, PWA                                               |
| H4        | Shared contracts used by api and web                                                                                 |
| H5        | CI and security: CodeQL, dependency audit, gitleaks, Dependabot, protected `main`                                    |
| H6        | Auth, users, organizations and audit log                                                                             |
| H7        | Demo deployed on Render, Cloudflare Pages and Atlas                                                                  |

## Open questions with the league

- Tie-break criteria in standings.
- Minimum inning for a rain-shortened game to count.
