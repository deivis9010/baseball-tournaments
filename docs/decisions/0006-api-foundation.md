# 0006 — Build the generic API base on NestJS 12

- Status: accepted
- Date: 2026-11-30

## Context

Milestone H2 creates `apps/api`, the generic NestJS base that every later module (auth in H6, then the
baseball domain) builds on: configuration, errors, logging, HTTP security, database, health check and a
reference layered module. These choices are copied by every module and are hard to change later, and
several of them close security gaps (OWASP A02, A05, A09, A10) that are easy to reopen by accident.

## Decision

### Toolchain

- **Nest 12 is ESM-only.** The app itself compiles to CommonJS (`module: nodenext`, no `"type": "module"`)
  and Node 24 loads the Nest packages with `require(esm)`. Jest can only load them through Node's VM
  modules, so `apps/api/scripts/jest.mjs` starts Jest with `--experimental-vm-modules` and
  `--disable-warning=ExperimentalWarning` (only that warning type is hidden). Revisit in H5.
  _Note (H5, 2026-12-06): CI runs it on Linux (`ubuntu-24.04`) as well as on Windows locally
  ([ADR 0009](0009-ci-and-supply-chain.md)); move to Vitest through an ADR if VM modules cause problems._
- **Nest CLI build with the `tsc` builder** (`nest build`, `nest start --watch`, `deleteOutDir`): the
  output is plain `tsc` output, and the CLI adds the watch mode for `npm run dev` and cleans `dist`.

### Configuration

- The environment is validated once at startup with class-validator (`core/config/env.schema.ts`); an
  invalid value stops the API and the error names the variable and constraint, never the value. Only
  `core/config` reads `process.env`; the rest uses `AppConfigService`.
- **`NODE_ENV` is required, with no default** (fail closed). Before, a deployment that forgot it started
  as development and exposed Swagger and the unauthenticated `example` module.
- The local env file is read only in development; production and tests use only real variables.
- `CORS_ORIGINS` holds exact origins and is required in production.
- **`TRUST_PROXY=true` means exactly one hop** (`trust proxy` = `1`). `true` in Express would trust the
  first `X-Forwarded-For` entry, which the client can forge to dodge the rate limit (it tracks `req.ip`).

### Errors

- Every error body is `{ code, message?, details? }`, built by one global filter
  (`AllExceptionsFilter`, an `APP_FILTER` provider so e2e apps get it too). Services throw `AppError`;
  Nest `HttpException`s keep their status and get a generic code per status
  ([error-handling.md](../standards/error-handling.md)). Unknown errors answer `500 INTERNAL_ERROR`.
- Mongoose `CastError`/`ValidationError` → `400 VALIDATION_FAILED` with field paths and constraint keys
  only, never values or Mongoose messages. `StrictModeError` stays a `500`: it is a bug in our query.
- A unique index violation becomes `DuplicateKeyError` in the repository, **without the driver error as
  `cause`** (its message holds the duplicated value); the service turns it into a domain `409`.

### Logging

- pino through nestjs-pino: JSON lines (pino-pretty only in development), a validated `x-request-id` on
  every response, redaction of `authorization`, `cookie`, `set-cookie`, `*.password` and `*.token`.
- The `req` serializer drops the query string and the raw `x-request-id`; bodies are never logged.
- A successful `GET`/`HEAD /api/health` is not logged (probes would flood the logs); a failed one is.
- The `err` serializer is an allow-list: it copies known fields only and replaces the message of
  MongoDB driver errors (`Mongo*`), which quote values or hosts. Together with `DuplicateKeyError`
  without `cause`, this is defense in depth for A09.

### HTTP

- `configureApp` is shared by `main.ts` and the e2e tests: helmet, CORS allow-list with credentials,
  `rejectOutsidePrefix`, a 100 kb JSON-only body parser, the `/api` prefix, shutdown hooks, and Swagger
  at `/api/docs` in development only.
- **`rejectOutsidePrefix`**: any path outside `/api` answers a JSON `404 ROUTE_NOT_FOUND` (Express would
  send an HTML 404), before its body is parsed; it is logged at `debug` because it skips the rate limit.
- **helmet's default CSP is kept**, including `upgrade-insecure-requests`. Two separate facts:
  - Swagger UI has no inline scripts, so `script-src 'self'` does not block it (covered by an e2e test).
  - `upgrade-insecure-requests` makes the browser request the page's assets over https. Browsers do not
    upgrade requests to `localhost`, so the docs work there; over a plain-http LAN IP (for example from
    a phone) the asset requests fail and the page breaks. This is browser behavior: HTTP tests cannot
    observe it and it is not covered by automated tests.

  Accepted: Swagger is a development tool used from `localhost`, and the policy is not relaxed for it.
  If testing from a phone becomes necessary, disable only `upgrade-insecure-requests` in development.

- Rate limit: one global limit per client from the config (`ThrottlerGuard` as `APP_GUARD`).

### Database

- Mongo query hardening on the app's connection: **`sanitizeFilter: true`** (a `$` operator coming from
  input is wrapped in `$eq`; operators built by our code use `mongoose.trusted()`) and
  **`strictQuery: 'throw'`** set on every schema by a connection plugin, so a filter key that is not in
  the schema throws instead of being dropped (fail closed: a typo can no longer match every document).
- Startup fails fast when MongoDB is unreachable (5 s server selection, 3 attempts), so the platform
  restarts the process instead of serving without a database.
- **Health without `@nestjs/terminus`**: `GET /api/health` is a small service that checks the connection
  state and a `ping` with a 1.5 s timeout, answers `{ status, checks }` or
  `503 SERVICE_UNAVAILABLE` with `details: { checks: { mongo: 'down' } }` and no driver details. It is
  `@Public()`, `Cache-Control: no-store`, with its own limit of 300 requests per minute.

### Reference module and validation conventions

- **`core/example`** is the layered pattern that `/new-module` copies (controller → service →
  repository → schema). AppModule imports it only when `NODE_ENV` is `development` or `test`, through
  `importInNodeEnvs` (an allow-list decided on the validated `NODE_ENV`), so it does not exist in
  production. Its routes are public until the session guard of H6.
  _Note (H6, 2026-12-09): done. It moved to `/api/organizations/:organizationId/examples`, scoped by
  organization behind the global guards, see [ADR 0010](0010-authentication-and-organizations.md)._
- Absent is not `null`: optional body fields use `@IsOptionalButNotNull()`, and PATCH DTOs use
  `PartialType(..., { skipNullProperties: false })`, so an explicit `null` is rejected instead of being
  stored.
- `@Trim()` trims strings before validation, so a value of only spaces fails `@IsNotEmpty()`.
- A PATCH that changes no field → `400 VALIDATION_FAILED` with the constraint `atLeastOneField`.
- An empty optional string in a PATCH removes the field (`$unset`); `''` is never stored.
- The controller maps each validated DTO to a plain input interface (`example.types.ts`); the service
  never receives a DTO class. Repositories return plain records, never Mongoose documents.

### Tests

- Integration and e2e tests run on mongodb-memory-server (one in-memory replica set per run, a database
  per test file), pinned to MongoDB 8.2.6, the same major.minor as the Docker image (`mongo:8.2`).
  `MONGODB_TEST_URI` opts into a real server instead. Unit tests never start MongoDB.
- The local Docker replica set uses port **27019** end to end (mongod, mapping and advertised member
  host): 27017 is often taken by a native MongoDB service on Windows, and 27018 by other local
  projects' containers. The port is published on `127.0.0.1` only: the database has no
  authentication, so it must not be reachable from the LAN.

### Deferred

- **Field encryption (AES-256-GCM + HMAC fingerprint)** moves from H2 to the first module that stores
  sensitive personal data (players' CURP). It must exist before any such field is persisted.

## Alternatives considered

- **Vitest in the API instead of Jest with VM modules:** native ESM, but ADR 0002 chose Jest for the API;
  changing it needs its own ADR if VM modules cause problems.
- **Plain `tsc` plus `node --watch`:** same output, but more scripts to keep and no `dist` cleanup;
  the Nest CLI webpack/SWC builders were not needed.
- **`NODE_ENV` defaulting to `production`:** safe in a deployment, but local development would silently
  lose Swagger and the example module and run with production settings.
- **`NODE_ENV` defaulting to `development`:** the previous behavior; a forgotten variable exposes
  development-only features.
- **Express `trust proxy = true`:** the client could pick its own IP through `X-Forwarded-For`.
- **Relaxing helmet's CSP for Swagger:** weakens the policy of the whole API for a development tool.
- **express-mongo-sanitize:** a middleware that strips `$` keys from request input only; `sanitizeFilter`
  protects every query at the driver boundary, whatever the source of the value.
- **`strictQuery: true`:** silently drops unknown filter keys, so a typo widens the query.
- **`@nestjs/terminus`:** one more dependency for a single ping check.
- **Disabling `example` only in production (deny-list):** any new environment would expose it.
- **`@IsOptional()`:** also skips validation for `null`, which then reaches `$set`.
- **Passing DTOs to services:** ties the business layer to class-validator and HTTP shapes.
- **Docker MongoDB on 27017:** clashes with a native service; a different host-only mapping would send
  drivers to the advertised `localhost:27017`.

## Consequences

- Every new module copies `core/example`: DTO → input mapping, plain records, coded errors, e2e tests.
- A deployment must set `NODE_ENV`, `MONGODB_URI` and `CORS_ORIGINS`, or the API does not start.
- Queries with real operators must be wrapped in `mongoose.trusted()`; filters on unknown keys throw.
- Swagger cannot be opened over a plain-http LAN IP; use `localhost`.
- New secrets in requests must be added to `LOG_REDACT_PATHS` (H6: auth).
  _Note (H6, 2026-12-09): done; `*.currentPassword`, `*.newPassword`, `*.passwordHash`, `*.tokenHash`,
  `*.accessToken` and `*.refreshToken` were added ([ADR 0010](0010-authentication-and-organizations.md))._
- Revisit the Jest VM modules flag in H5. Field encryption is pending (see [status](../status.md)).
  _Note (H5, 2026-12-06): see the note in Toolchain; CI runs the flag on Linux (`ubuntu-24.04`)._
