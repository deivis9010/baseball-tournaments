---
paths:
  - 'apps/api/**'
---

# API rules (NestJS)

- Layers: controller → service → repository → schema. Controllers only handle HTTP, guards and DTOs;
  services hold business rules and throw `AppError` with a code; repositories only query Mongo.
- Generic code in `src/core/` and `src/common/` never imports from `src/modules/`.
- Every input is a DTO with `class-validator` decorators; the global `ValidationPipe` rejects unknown fields.
- Every output is a response DTO. Never return a Mongoose document or internal fields (`passwordHash`,
  encrypted CURP, `__v`).
- Every endpoint is protected by default (global `SessionGuard` + `AccessPolicyGuard`) and declares
  `@Public()` (reviewed) or exactly one access policy: `@Authenticated()`, `@PlatformRoles(...)`,
  `@OrganizationMember()`, `@OrganizationAdmin()` or `@OrganizationRoles(...)`. Organization resources
  live under `/organizations/:organizationId/...` and every query filters by it: an organization the
  user does not belong to answers `403 FORBIDDEN`; a resource of another organization answers
  `404 <RESOURCE>_NOT_FOUND`. A handler policy replaces the controller's (no merge); a route with
  none, two, or `@Public()` plus a policy answers `500`. A `superAdmin` passes any organization id,
  so services check that the organization exists before writing (ADR 0010).
- Errors use the shape `{ code, message?, details? }` (`docs/standards/error-handling.md`).
- Configuration comes from the validated config module, never from `process.env` directly.
- Use the structured logger; never log passwords, tokens, cookies or CURPs.
- Rules that must never break (unique CURP per tournament, one team per player and tournament) are backed
  by unique indexes in the schema.
- Multi-document writes use a transaction.
- Follow `docs/standards/api-design.md` for routes, status codes and pagination.
