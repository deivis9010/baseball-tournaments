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
├── docs/             project memory: architecture, status, glossary, decisions, standards
└── .claude/          agents, skills, rules, hooks and output style for Claude Code
```

Workspaces are managed with npm ([ADR 0003](decisions/0003-npm-workspaces-monorepo.md)).
Packages are imported by name, for example `@baseball-tournaments/contracts`.

## Generic and domain code

The repository is built so that its generic part can later be extracted into a reusable starter
([ADR 0004](decisions/0004-generic-domain-boundary.md)).

| Layer    | Generic                                                                              | Baseball                                               |
| -------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| API      | `apps/api/src/core/` (config, database, health; auth, users… from H6), `src/common/` | `apps/api/src/modules/` (leagues, tournaments, teams…) |
| Web      | `apps/web/src/core/` (HTTP client, session, layouts, i18n base, shared UI)           | `apps/web/src/features/`                               |
| Packages | `packages/contracts/src/core`                                                        | `packages/rules`, `packages/contracts/src/baseball`    |

Generic code never imports domain code; ESLint fails otherwise. Domain code may import generic code.
The generic "organization" is the league: memberships are `{ organizationId, role, scope? }`, where
`scope` is generic (`{ type: 'team', id }`) and the domain gives it meaning.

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

| Folder              | Contains                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------- |
| `main.ts`           | Creates the app (logs buffered, body parser off), applies `configureApp`, listens           |
| `app.module.ts`     | Imports the core modules; global filter, `ValidationPipe` and rate limit guard as providers |
| `core/config`       | Environment schema validated at startup, `AppConfigService`, `importInNodeEnvs`             |
| `core/bootstrap`    | `configureApp`: HTTP middleware, `/api` prefix and Swagger, shared by `main.ts` and e2e     |
| `core/database`     | Mongoose connection with `sanitizeFilter` and `strictQuery: 'throw'`, fail-fast startup     |
| `core/health`       | `GET /api/health`: connection state and MongoDB ping, `503` when down                       |
| `core/example`      | Reference layered module, imported only in `development` and `test`                         |
| `common/errors`     | `AppError`, error codes, error body types, `ValidationPipe` exception factory               |
| `common/filters`    | `AllExceptionsFilter`: every error → `{ code, message?, details? }`                         |
| `common/logging`    | pino logger module, request id, redaction, request and error serializers                    |
| `common/security`   | Rate limit (`ThrottlerModule`) from the config                                              |
| `common/database`   | `DuplicateKeyError`, Mongoose validation error details, page types for repositories         |
| `common/dto`        | `PaginationQueryDto` and `PaginatedResponse`                                                |
| `common/decorators` | `@Public()` (read by the H6 session guard) and `@ApiPaginatedResponse()`                    |
| `common/pipes`      | `ParseObjectIdPipe`                                                                         |
| `common/validation` | `@IsOptionalButNotNull()`, `@Trim()`, `assertAtLeastOneField`                               |
| `modules/` (domain) | Baseball modules, from the domain phase                                                     |

Decisions behind this base: [ADR 0006](decisions/0006-api-foundation.md).

## Request flow

```
client ──HTTP──▶ helmet ─▶ CORS allow-list ─▶ rejectOutsidePrefix (outside /api → 404)
          ──▶ JSON body parser (100 kb) ─▶ pino-http (request id, request log)
          ──▶ rate limit guard ─▶ guards (session, role, organization membership; from H6)
          ──▶ ValidationPipe (whitelist, forbidNonWhitelisted, transform)
          ──▶ controller ──▶ service ──▶ repository ──▶ MongoDB
          ◀── response DTO, or error ──▶ AllExceptionsFilter ──▶ { code, message?, details? }
```

Every response carries `x-request-id`. Body parser errors (invalid JSON, too large) reach the filter
before the request logger, so the filter logs them itself. The web shows translated text for each
`code`; the API never returns user-facing sentences.

## Web folders (`apps/web/src`)

| Folder               | Contains                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `main.tsx`           | Imports Bootstrap CSS and the theme, wraps `App` in `I18nProvider` with the app messages        |
| `core/config`        | `env.ts`: the only reader of `import.meta.env`, validates `VITE_API_BASE_URL` (default `/api`)  |
| `core/http`          | `createHttpClient`, the app's `apiClient`, `ApiError`, error codes and `translateError`         |
| `core/session`       | In-memory access token store with session generation, single-flight refresh coordinator, config |
| `core/i18n`          | Typed i18n engine, provider, language detection and selector, core texts in `locales/`          |
| `core/layout`        | Public and admin layouts, header, bottom nav, skip link, `layout.css` and `theme.css`           |
| `core/ui`            | Shared components, for example `ErrorAlert`                                                     |
| `core/pages`         | Generic pages, for example `NotFoundPage`                                                       |
| `core/routing`       | `FocusOnNavigate` (focus to the `h1` after a navigation) and `useDocumentTitle`                 |
| `app/`               | Composition: route tree, nav items, error boundary, app pages (home, admin placeholder)         |
| `i18n/`              | App texts merged with the core ones (`mergeMessages`) and registered for typed keys             |
| `features/` (domain) | Baseball features (screens, their texts and API calls), from the domain phase; not created yet  |

Core receives what it shows from the app (nav items, brand and title keys), so it never imports
`app/`, `i18n/` or `features/`. Decisions behind this base: [ADR 0007](decisions/0007-web-foundation.md).

## Web request flow

```
component ──▶ apiClient (core/http/api-client.ts) ──▶ createHttpClient
          ──▶ fetch /api/... with credentials and Authorization: Bearer <in-memory token>
          ──▶ dev: Vite proxy /api ──▶ API on http://localhost:3000
          ◀── 2xx JSON ──▶ unknown body, narrowed by the caller
          ◀── 401 ──▶ refresh coordinator (one refresh per session generation) ──▶ retry once
                      no token or 401 again ──▶ session expired (notified once)
          ◀── error ──▶ ApiError { status, code, details?, requestId? }
                        (no response → NETWORK_ERROR, body not { code } → UNEXPECTED_RESPONSE)
          ──▶ translateError / ErrorAlert ──▶ errors.<CODE> text in the current language
```

The server `message` is never kept or shown. Until H6 the refresh is a stub that returns no token.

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
([ADR 0007](decisions/0007-web-foundation.md)).

## Deployment (demo)

Web on Cloudflare Pages, API on Render, database on MongoDB Atlas free tiers (H7).
