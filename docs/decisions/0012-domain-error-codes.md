# 0012 — Let domain modules declare their own error codes through branded values

- Status: accepted
- Date: 2026-12-15

## Context

The API returns errors as `{ code, message?, details? }` and the web translates `code`
([error-handling standard](../standards/error-handling.md)). The codes live in
`packages/contracts/src/core/errors` and `AppError` types its code as the core `ErrorCode`.

The baseball domain (`modules/`, `contracts/src/baseball`) needs codes of its own, such as
`ROSTER_DEADLINE_PASSED`. Generic code (`common/`, `core/`, `contracts/src/core`) must not import
baseball code ([ADR 0004](0004-generic-domain-boundary.md)), so `AppError` cannot list the domain codes,
and the web core cannot hold their texts. [ADR 0008](0008-contracts-package.md) left this open until
the first domain module that throws its own codes.

The audit log already solved the same shape of problem for actions: `defineAuditActions` in
`core/audit-log/audit-actions.ts` checks the names at module load and returns them typed with a brand
that a plain string literal does not have.

Domain records also carry calendar dates without a time (a tournament's `startsOn` and `endsOn`),
which the API standard did not cover: it only said "dates as ISO 8601 strings in UTC".

## Decision

### API

- `common/errors/domain-error-codes.ts` exports `DomainErrorCode`, a branded string
  (`string & { readonly [brand]: true }`), and `defineErrorCodes<const T>(codes)`.
- `defineErrorCodes` checks at module load that every value is `UPPER_SNAKE_CASE` (at most 64
  characters), is not one of the core `ERROR_CODES` and is not repeated within the same call, and throws
  otherwise. It returns a frozen copy
  typed so each value is a `DomainErrorCode`. Example, in a domain module:
  `export const TEAM_ERROR_CODES = defineErrorCodes({ TEAM_NOT_FOUND: 'TEAM_NOT_FOUND' })`.
- `AppError.code` is `ErrorCode | DomainErrorCode`. `new AppError('ANY_LITERAL', 404)` fails
  typecheck; a type test with `@ts-expect-error` proves it.
- `ErrorResponse<TCode extends string = ErrorCode>` in contracts is generic. The default keeps every
  current consumer unchanged; the exception filter types its body as
  `ErrorResponse<ErrorCode | DomainErrorCode>`.
- The string values that the web needs are also published in `contracts/src/baseball`, as `as const`
  objects; the API module passes the same object to `defineErrorCodes`, so both sides share one list.

### Web

- The composition (`app/`) injects an `ErrorTextResolver` into core:
  `(code: string) => TranslationKey | undefined`, the same shape as `RoleLabelResolver`. The lookup
  order is: core's own `errors.<CODE>` text first, then the resolver, then the generic `errors.UNKNOWN`.
- Unlike `RoleLabelResolver` (a page prop), it is delivered through React context: `ErrorTextProvider`
  is mounted in `app/App.tsx`, and `useTranslateError` reads it in `ErrorAlert` and `SignInPage`.
  `ErrorAlert` is used in many places, and a prop would have to be threaded through each of them.
  Without the provider only core codes have texts; any other code shows `errors.UNKNOWN`.
- `app/error-texts.ts` maps every `BaseballErrorCode` to `baseballErrors.<CODE>` with a `satisfies`
  record, so a code without a text fails typecheck.
- Domain texts live in their own message group (`baseballErrors`), because `mergeMessages`
  forbids an app group with the name of a core group, so the core `errors` group cannot be extended.
- This part was built in milestone B1.

### Dates

- Date-only fields (`startsOn`, `endsOn`) are `YYYY-MM-DD` strings: calendar dates in the league's
  calendar, not UTC instants. They are compared as dates, never converted to a time zone. Fields that
  mark a moment (`createdAt`, a game's start) stay ISO 8601 instants in UTC.

## Alternatives considered

- **A registry interface in core that the domain augments with `declare module`:** the set of valid
  codes would depend on which files enter each TypeScript program (the API build, a test, the web),
  a global effect that is hard to see and can differ between programs.
- **`code: string` in `AppError`:** simplest, but a typo in a code compiles and only shows up as an
  untranslated error in the web.
- **Moving every domain code into core `ERROR_CODES`:** breaks the generic/domain boundary and makes
  the base carry baseball codes.

## Consequences

- A domain module declares its codes once with `defineErrorCodes`; a malformed code, a code repeated
  within one module, or one that repeats a core code stops the API at startup, and the tests that
  import the module fail. Duplicates across domain modules are prevented by the area prefix.
- The brand exists only at compile time. `'X' as DomainErrorCode` would bypass the check, so reviews
  reject such casts outside `defineErrorCodes`.
- Uniqueness between two domain modules is not checked by `defineErrorCodes`; domain codes are
  prefixed by their area (`TEAM_`, `ROSTER_`) to avoid clashes.
- The web resolver was built in milestone B1, so every baseball code has a text in `es` and `en`
  before any domain screen shows it.
- The open question of [ADR 0008](0008-contracts-package.md) is settled by this ADR.
