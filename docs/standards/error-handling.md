# Error handling standard

Applies from H2.

## Shape

Every error response has the same body:

```json
{ "code": "ROSTER_DEADLINE_PASSED", "message": "optional, for developers", "details": {} }
```

- `code` is stable and `UPPER_SNAKE_CASE`. The web translates it; users never see `message`.
- `details` carries data the UI needs, such as the invalid fields of a validation error.
- Codes live in `packages/contracts/src/core/errors`, grouped by area in `UPPER_SNAKE_CASE` constants
  (`COMMON_ERROR_CODES`, `EXAMPLE_ERROR_CODES`…) and merged into `ERROR_CODES`. A code is never renamed
  once released. See [ADR 0008](../decisions/0008-contracts-package.md).
- The body types (`ErrorResponse`, `ErrorDetails`, `ValidationErrorDetails`, `FieldError`) and the
  validation constants (`MAX_FIELD_ERRORS`, `INVALID_FIELD_PLACEHOLDER`) come from the same place; the
  API and the web import them from `@baseball-tournaments/contracts/core`.
- A new code needs an `errors.<CODE>` text in the web's `es` and `en` files, or the web typecheck fails
  (the texts are a `satisfies` record over every known code); a test checks it too.

## In the API

- Services throw `AppError` (in `common/errors`) with a code and an HTTP status. They never throw Nest
  `HttpException` directly, so business logic does not depend on HTTP.
- A domain module declares its codes with `defineErrorCodes` (`common/errors/domain-error-codes.ts`),
  which checks them at startup and types them as `DomainErrorCode`; `AppError` accepts only those and
  the core codes ([ADR 0012](../decisions/0012-domain-error-codes.md)).
- A global exception filter (`common/filters/all-exceptions.filter.ts`) turns `AppError`, `HttpException`,
  validation errors and unknown errors into the shape above. Only an `AppError` keeps its `message`; the
  message of any other error is dropped.
- A repository turns a unique index violation into `DuplicateKeyError` (`common/database`), and the
  service maps it to a domain `409` code. If a service forgets, the filter answers `500`.
- A Mongoose `CastError` or `ValidationError` (a value the DTO let through but the schema rejects)
  answers `400 VALIDATION_FAILED`, with the constraint `cast` or the validator kind (`required`,
  `enum`…, or `isValid` when the kind is not a plain identifier). Text limits use
  `textLengthValidators`, whose kinds are the DTO keys `minLength`/`maxLength`, so the web maps a
  database rejection to the field like a DTO one. A `StrictModeError` is a bug in
  our query and answers `500`.
- Unknown errors return `500` with code `INTERNAL_ERROR` and are logged with a request id; the stack trace
  never reaches the client. Every error response carries the `x-request-id` header and
  `Cache-Control: no-store`, set by the filter, because guards (401, 403, 429) reject a request before a
  handler's `@Header` runs.
- Do not catch an error only to rethrow it unchanged. Catch only to add context or recover.

## Generic codes

The filter keeps the HTTP status of an `HttpException` and maps it to a generic code:

| Status                       | Code                                                         |
| ---------------------------- | ------------------------------------------------------------ |
| 400                          | `VALIDATION_FAILED`, or `REQUEST_MALFORMED` when unparseable |
| 401                          | `UNAUTHENTICATED`                                            |
| 403                          | `FORBIDDEN`                                                  |
| 404                          | `ROUTE_NOT_FOUND`                                            |
| 409                          | `CONFLICT`                                                   |
| 413                          | `PAYLOAD_TOO_LARGE`                                          |
| 415                          | `REQUEST_MALFORMED`                                          |
| 429                          | `RATE_LIMIT_EXCEEDED`                                        |
| 503                          | `SERVICE_UNAVAILABLE`                                        |
| any other 4xx                | `REQUEST_REJECTED`                                           |
| any other 5xx, unknown error | `INTERNAL_ERROR` (`500` for unknown errors)                  |

`REQUEST_MALFORMED` is only for a body or URL that cannot be parsed (invalid JSON, bad
percent-encoding) and for `415`.

### `VALIDATION_FAILED` details

- `details.fields` lists `{ field, constraints }` (constraint keys, never messages or values). It is
  present for DTO validation of body, query and params, for `ParseObjectIdPipe` (`isMongoId`) and for
  Mongoose validation errors, and may be absent for other `400`s (for example a built-in `Parse*Pipe`).
  The web must not assume it exists.
- Field paths come from the client, so a path that does not match `^[A-Za-z0-9_.]{1,64}$` is replaced
  by `<invalid-field>`.
- At most 50 fields are reported; when more failed, `details.truncated` is `true`.
- A partial update (`PATCH`) that changes no field is rejected with every updatable field and the
  constraint `atLeastOneField` (`assertAtLeastOneField` in `common/validation`, called in the
  DTO → input mapping).

## In the web

- The web knows the contract codes plus two client-only codes, `NETWORK_ERROR` (no response) and
  `UNEXPECTED_RESPONSE` (a body that is not a `{ code }` JSON). They live only in the web
  (`core/http/error-codes.ts`), and a type check fails if one of them reuses a contract code.
- `parseErrorResponse` builds `{ code, details? }` from an error body: it never copies the server
  `message`, and it keeps `details` only when it is a plain object.
- `details` is narrowed with guards typed from the contracts before use, for example
  `isValidationErrorDetails`, which also rejects more than `MAX_FIELD_ERRORS` fields.
- Domain codes have their texts in the `baseballErrors` group, mapped in `app/error-texts.ts` and
  delivered to core by `ErrorTextProvider` ([ADR 0012](../decisions/0012-domain-error-codes.md)); a
  code without a text fails typecheck.

## Validation results versus errors

Game capture distinguishes two levels:

- **Warnings** (unusual but possible data) are returned as part of a successful response and only inform.
- **Errors** (impossible data, broken rules) block the operation and use the error shape.

## Logging

Log with the structured logger (pino). Never log passwords, tokens, cookies or CURPs.

- Errors are logged under the `err` key, which goes through `serializeError`
  (`common/logging/error-serializer.ts`). It copies known fields only and drops the message of MongoDB
  driver errors (`Mongo*`), which quotes the offending value (`dup key: { email: "..." }`) or hosts.
- Do not attach a driver error as `cause` of our own errors, and do not log objects such as `keyValue`
  or a request body directly: the serializer only protects what is logged as `err`.
- Request paths are logged masked (`safePathOf` in `common/logging/logger-params.ts`): the query string is
  dropped and each segment that is not a 24-character lowercase hex ObjectId or a route word (lowercase
  letters joined by hyphens, such as `search-by-curp`) becomes `:masked`. A CURP always has digits, so it
  is always masked, in any case. pino-http serializes the request when it arrives, before Express matches
  the route, so the response line adds the template of the matched route as `route`
  (`/api/organizations/:organizationId/players/:id`); a 404 has none. The filter masks the path of the
  requests it logs itself the same way. Still, never design a route with personal data in the path: send
  it in a body (`POST .../players/search-by-curp`).
