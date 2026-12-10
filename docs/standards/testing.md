# Testing standard

## Tools and thresholds

| Workspace    | Runner                   | Thresholds (lines / statements / functions / branches) |
| ------------ | ------------------------ | ------------------------------------------------------ |
| `apps/api`   | Jest                     | 70 / 70 / 69 / 60                                      |
| `apps/web`   | Vitest + Testing Library | 70 / 70 / 69 / 60                                      |
| `packages/*` | Vitest                   | 70 / 70 / 69 / 60                                      |

`npm test` fails below the thresholds, so the `ci-test` check fails and the pull request cannot be
merged ([CI guide](../guides/ci-and-branch-protection.md)). Thresholds may rise; they never drop
without an ADR.

## API test types

| Folder             | What                                        | How                                                |
| ------------------ | ------------------------------------------- | -------------------------------------------------- |
| `test/unit`        | Services and pure functions (`*.spec.ts`)   | Dependencies replaced with fakes; no database      |
| `test/integration` | Repositories and services with the database | `mongodb-memory-server` (`*.spec.ts`)              |
| `test/e2e`         | HTTP endpoints, including guards and errors | `supertest` against the Nest app (`*.e2e-spec.ts`) |

Run one type with `npm run test:unit`, `test:integration` or `test:e2e` in `apps/api`. Integration and
e2e tests share one in-memory MongoDB replica set per run (same major.minor as the Docker image) and a
database per test file; set `MONGODB_TEST_URI` to use a real server instead (see `apps/api/.env.example`).
Unit tests never start MongoDB.

Shared helpers: `test/builders` (test data builders with sensible defaults), `test/helpers` (app and
database setup, for example `createTestApp`), and `test/fixtures` (fixed data sets, created when first
needed).

## Web tests

Specs live in `apps/web/test` and mirror `src` (`src/core/http/http-client.ts` →
`test/core/http/http-client.spec.ts`), named `*.spec.ts` or `*.spec.tsx`. They run with Vitest and
Testing Library on jsdom and import `describe`, `it` and `expect` from `vitest` (no globals).
`test/helpers` holds shared helpers such as `renderWithProviders`. Coverage counts `src` without
`main.tsx` and the translation files, with the thresholds above.

`test/setup.ts` registers the jest-dom matchers by hand (`expect.extend(matchers)` with
`@testing-library/jest-dom/matchers`) and calls `cleanup` in `afterEach`. It does not import
`@testing-library/jest-dom/vitest`: that entry imports its own `vitest`, which on Windows can resolve
to a second module instance (drive letter casing) and leave the test's `expect` without the matchers.
Without Vitest globals, Testing Library cannot register its automatic cleanup, hence the `afterEach`.

jsdom does not lay out or paint, so CSS and layout behavior (focus rings, the bottom bar covering
content, scroll padding, breakpoints) is checked in a real browser (headless Chrome) and the result is
recorded in the pull request.

## Contracts tests

`packages/contracts` runs Vitest in the `node` environment with the thresholds above. Specs live in
`test/` and mirror `src`, importing `describe`, `it` and `expect` from `vitest`. Besides runtime checks
of the constants, they hold type tests with `expectTypeOf`; Vitest does not check those types, so the
package `typecheck` (`tsc --noEmit`) includes the `test` folder and fails when one is wrong.

To prove a contract protects its consumers, run the break drill: change a field or a code in the
contract, run `npm run typecheck`, check that the API (`implements`, `satisfies`) and the web
(`satisfies` record of texts, guards) fail, and revert.

## Rules

- One behavior per test. Name tests by behavior: `rejects a roster entry after the deadline`.
- Arrange, act, assert, separated by a blank line.
- Tests are independent: no order dependency, each cleans its data.
- Test the public behavior, not private details. Do not test the framework.
- Every bug fix comes with a test that fails without the fix.
- Every endpoint has e2e tests for: success, validation error, no session (`401`), wrong role (`403`),
  an organization the account does not belong to (`403 FORBIDDEN`) and a resource of another
  organization reached through the account's own organization route (`404 <RESOURCE>_NOT_FOUND`).
  `test/e2e/example.e2e-spec.ts` is the model. Every route declares either `@Public()` or exactly one
  access policy; `test/unit/route-access-coverage.spec.ts` fails otherwise.
- Test data is invented. Never use real names, phones or CURPs; use builders that generate fake ones.
- No `.only` or skipped tests in committed code without a `TODO` with the reason.
