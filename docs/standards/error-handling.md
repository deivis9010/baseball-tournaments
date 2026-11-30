# Error handling standard

Applies from H2.

## Shape

Every error response has the same body:

```json
{ "code": "ROSTER_DEADLINE_PASSED", "message": "optional, for developers", "details": {} }
```

- `code` is stable and `UPPER_SNAKE_CASE`. The web translates it; users never see `message`.
- `details` carries data the UI needs, such as the invalid fields of a validation error.
- Codes are listed in `packages/contracts` (from H4); a test checks that each one has a translation in `es` and `en`.

## In the API

- Services throw `AppError` (in `common/errors`) with a code and an HTTP status. They never throw Nest
  `HttpException` directly, so business logic does not depend on HTTP.
- A global exception filter (`common/filters/all-exceptions.filter.ts`) turns `AppError`, `HttpException`,
  validation errors and unknown errors into the shape above. Only an `AppError` keeps its `message`; the
  message of any other error is dropped.
- A repository turns a unique index violation into `DuplicateKeyError` (`common/database`), and the
  service maps it to a domain `409` code. If a service forgets, the filter answers `500`.
- A Mongoose `CastError` or `ValidationError` (a value the DTO let through but the schema rejects)
  answers `400 VALIDATION_FAILED`, with the constraint `cast` or the validator kind (`required`,
  `maxlength`…, or `isValid` when the kind is not a plain identifier). A `StrictModeError` is a bug in
  our query and answers `500`.
- Unknown errors return `500` with code `INTERNAL_ERROR` and are logged with a request id; the stack trace
  never reaches the client. Every error response carries the `x-request-id` header.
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
