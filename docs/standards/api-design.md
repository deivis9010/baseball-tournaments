# API design standard

Applies from H2.

## Routes

- Every route is under `/api`. Resources are plural nouns; actions that are not CRUD are sub-resources
  with a verb only when unavoidable: `POST /api/games/:gameId/reports/:reportId/approval`.
- Nest resources under their owner when the owner is always known:
  `/api/tournaments/:tournamentId/team-entries`.
- IDs in paths are validated (Mongo `ObjectId`) before reaching the service.

## Methods and status codes

| Method   | Use                       | Success                                               |
| -------- | ------------------------- | ----------------------------------------------------- |
| `GET`    | Read; never changes state | `200`                                                 |
| `POST`   | Create or run an action   | `201` with the created resource, or `200` for actions |
| `PATCH`  | Partial update            | `200` with the updated resource                       |
| `PUT`    | Replace a whole value     | `200` (`/api/me/password`)                            |
| `DELETE` | Remove or deactivate      | `204`                                                 |

Errors follow [error-handling.md](error-handling.md): `400` validation, `401` no session, `403` no permission,
`404` not found (also when the resource exists in another organization), `409` conflict with a rule, `429` rate limit.

## Access

- Every route is protected by default. It declares either `@Public()` (reviewed) or exactly one access
  policy: `@Authenticated()`, `@PlatformRoles(...)`, `@OrganizationMember()`, `@OrganizationAdmin()` or
  `@OrganizationRoles(...)`. A route without one, with several, or public with a policy answers `500`
  (fail closed) and fails the route-coverage unit test.
- A policy on the controller is the default of its handlers; a policy on a handler replaces it (they
  are not merged). Public routes go in controllers without a class policy.
- Resources of an organization live under `/api/organizations/:organizationId/...`. The controller
  takes the id with `@CurrentOrganizationId()` and the service filters every query by it.
- Two different answers for "another organization": the route names an organization the account does
  not belong to → `403 FORBIDDEN`; the resource exists but belongs to another organization →
  `404 <RESOURCE>_NOT_FOUND`, the same as a missing one, so nothing about it leaks.
- A `superAdmin` passes the organization policies for any id, even one that does not exist, so a service
  that writes under an organization checks that it exists first
  ([ADR 0010](../decisions/0010-authentication-and-organizations.md)).

## Payloads

- Input is a DTO validated with `class-validator`; the global `ValidationPipe` uses `whitelist`,
  `forbidNonWhitelisted` and `transform`, so unknown fields are rejected and the DTO is a class instance.
  JSON bodies only, at most 100 kb.
- Absent is not `null`: optional fields use `@IsOptionalButNotNull()` and PATCH DTOs
  `PartialType(..., { skipNullProperties: false })`, so `null` is rejected. Strings use `@Trim()`.
- Text limits count Unicode code points (`textLength` of `contracts/core`, what `Array.from(s).length`
  returns), the same in the web forms, the DTOs and the schemas: DTOs use `@MinTextLength`/`@MaxTextLength`
  (`common/validation`), never class-validator's `@MinLength`/`@MaxLength`/`@Length`, and schemas use
  `validate: textLengthValidators({ min, max })` (`common/database`), never `minlength`/`maxlength`. Both
  report the constraint keys `minLength`/`maxLength`, so a value fails, or passes, every layer alike.
- A `PATCH` that changes no field answers `400` with the constraint `atLeastOneField`; an empty optional
  string removes the field. The controller maps the DTO to a plain input interface for the service.
- Output is a response DTO, never a raw Mongoose document. Internal fields (`passwordHash`, encrypted CURP,
  `__v`) are never returned.
- JSON in `camelCase`. Dates as ISO 8601 strings in UTC. Date-only fields (`startsOn`, `endsOn`) are
  `YYYY-MM-DD` strings in the league's calendar, not UTC instants
  ([ADR 0012](../decisions/0012-domain-error-codes.md)). Money is out of scope.
- Lists are paginated with `?page` (maximum 1000, `MAX_PAGE`, so one request skips under 100 000 documents) and
  `?limit` (default 20, maximum 100) and return `{ items, total, page, limit }`.

## Contracts

Request and response shapes that the web uses live in `packages/contracts`, so a change breaks the
typecheck on both sides ([ADR 0008](../decisions/0008-contracts-package.md)).

- Contracts are plain interfaces and `as const` objects. The class DTOs stay in the API for Swagger and
  `class-validator`, and each one `implements` its contract (`CreateExampleDto` implements
  `CreateExampleRequest`); a DTO that drifts from the contract fails typecheck.
- Constant objects that must match a contract use `satisfies` (for example the `details` of the health
  `503` against `HealthDownDetails`).
- Import from the entry points only: `@baseball-tournaments/contracts/core` or
  `@baseball-tournaments/contracts/baseball`. There is no root entry, and generic code only uses `/core`.

## Documentation

OpenAPI is generated from Nest decorators and served only in development, at `/api/docs`. List
endpoints use `@ApiPaginatedResponse(ItemDto)`.
