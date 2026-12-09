---
name: new-module
description: Scaffolds a layered NestJS module (controller, service, repository, schema, DTOs, tests) and, when asked, its web feature folder, following the project's layers and naming. Use when adding a new resource such as teams or venues.
argument-hint: <resource name in English, plural> [generic|domain]
---

# /new-module

Arguments: $ARGUMENTS

## 1. Decide where it lives

- **Domain** (baseball: leagues, teams, games…): `apps/api/src/modules/<name>/` and `apps/web/src/features/<name>/`.
- **Generic** (users, organizations…): `apps/api/src/core/<name>/` and `apps/web/src/core/<name>/`.

If the argument does not say, infer it from `docs/glossary.md` and confirm with the user.
Check the code name in the glossary; if the term is missing, propose one and add it.

## 2. API files

Copy the structure of the reference module `apps/api/src/core/example/` (from H2). For a resource
`teams` with entity `Team`:

```
teams/
├── teams.module.ts
├── teams.controller.ts        # HTTP only: guards, DTO validation, delegate to the service
├── teams.service.ts           # business rules, throws AppError with codes
├── teams.repository.ts        # Mongoose queries only
├── schemas/team.schema.ts     # document shape and indexes
└── dto/
    ├── create-team.dto.ts
    ├── update-team.dto.ts
    └── team-response.dto.ts
```

Access (deny by default, required):

- Every route declares `@Public()` (only with a reviewed reason) or exactly one access policy from
  `core/auth/decorators/access-policy.decorators.ts`: reads usually `@OrganizationMember()`, writes
  `@OrganizationAdmin()` or `@OrganizationRoles(...)` with the domain's roles, platform routes
  `@PlatformRoles(...)`, "my account" routes `@Authenticated()`. A route without one answers 500 and fails
  `test/unit/route-access-coverage.spec.ts`. Add `@ApiBearerAuth()` to the controller.
- Organization resources are scoped by organization: route `organizations/:organizationId/<name>`, an
  `organizationId` field in the schema (required, part of the unique indexes, first key of the list
  index), `@CurrentOrganizationId()` in the controller, and every repository query filters by
  `{ _id, organizationId }` / `{ organizationId }`. A resource of another organization is the same 404
  as a missing one. Writes take the actor from `@CurrentUser()` for the audit log.

Tests in `apps/api/test/`: `unit/teams/teams.service.spec.ts`,
`integration/teams/teams.repository.spec.ts`, `e2e/teams.e2e-spec.ts`, and a builder in `builders/`.
The e2e tests cover success, validation, `401`, `403` (wrong role and an organization the user does
not belong to) and another organization's resource through the user's own organization route (`404`),
like `test/e2e/example.e2e-spec.ts`.

Register the module in `app.module.ts`.

Shared shapes and codes go to `packages/contracts` (see `.claude/rules/contracts.md`), in `src/core` for
a generic module or `src/baseball` for a domain one, exported through that side's `index.ts`:

- The request and response shapes as interfaces (`CreateTeamRequest`, `TeamResponse`…). The DTOs
  `implements` them (`class CreateTeamDto implements CreateTeamRequest`), like `core/example`.
- The module's error codes as an `UPPER_SNAKE_CASE` group (`TEAM_ERROR_CODES`), like
  `EXAMPLE_ERROR_CODES`. Every new code gets an `errors.<CODE>` text in the web's `es` and `en` files,
  or the web typecheck fails. Domain codes cannot reach `AppError` yet: see the open question in
  ADR 0008 and ask the user before choosing a way.
- Run `npm run build:contracts` before typechecking the API and the web.

## 3. Web files (only if asked)

`features/<name>/` (or `core/<name>/`) with `pages/`, `components/`, `services/<name>.service.ts` and
i18n keys in both `es.ts` and `en.ts`.

## 4. Verify

Run `npm run lint` and `npm run typecheck`, then delegate to `tester`. Report in Spanish with the file
tree and a **Para aprender** section.
