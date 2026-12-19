# Admin commands (seed, password link, index sync)

Three command-line tools of the API, for what no HTTP endpoint can do: create the first super admin,
get back in when no super admin can sign in, and build the MongoDB indexes in production. Code:
`apps/api/src/core/cli` (generic) and the entry points `apps/api/src/seed.ts`,
`apps/api/src/password-link.ts` and `apps/api/src/sync-indexes.ts`.

All three run on the built API (`dist`), with the same environment as the API (`MONGODB_URI`,
`JWT_ACCESS_SECRET`, the `FIELD_*` keys... are validated the same way), plus their own variables, which the API never
reads. They print no logs: stdout carries only the result, stderr the reason of a failure. None
ever prints a password or the connection string, and no error shows a value of the environment.

| Exit code | Meaning                                                    |
| --------- | ---------------------------------------------------------- |
| `0`       | Done                                                       |
| `1`       | Refused (production guard, invalid variables) or failed    |
| `2`       | Unknown or malformed arguments (only the usage is printed) |

## Production guard

With `NODE_ENV=production` a command refuses to run (exit `1`, before connecting to MongoDB) unless
both keys are present: the `--allow-production` flag **and** `CLI_ALLOW_PRODUCTION=true`. One key
alone is not enough, so a flag left in a shell history or a variable left in the platform settings
cannot run it by accident. Outside production no key is needed.

## `seed`: first super admin and example organization

Variables (see `apps/api/.env.example`): `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`, both required,
no default. The password follows the password policy (12 to 128 characters, not the email); a
password that breaks it is rejected before anything is written.

What it does, idempotently (running it again creates nothing new and changes nothing):

- No account with that email (normalized: trimmed, lowercase): creates it as a super admin with
  `mustChangePassword: true`, audited as `user.created` (actor `system`, reason `seed`).
- An account with that email exists: leaves it untouched, password and roles included. If it is not
  an active super admin, the command says so and exits `1` (the seed never grants roles).
- Creates the organization "Organización de ejemplo" (slug `ejemplo`) when missing, audited as
  `organization.created` (actor `system`). The admin gets no membership: a super admin passes every
  organization access check already.

Locally (with the Docker MongoDB and `apps/api/.env` holding the two variables):

```bash
npm run build -w @baseball-tournaments/api
npm run seed -w @baseball-tournaments/api
```

In production, run it from your machine against the production database, as in
[step 4.5 of the deploy guide](deploy.md#45-indexes-and-first-super-admin-from-your-machine): the
API's variables in shell variables only, the password read without echo, never typed on the command
line (it would stay in the shell history and be visible in the process list). Do not set
`SEED_ADMIN_PASSWORD` or `CLI_ALLOW_PRODUCTION` on the platform: a production key left there weakens
the double-key guard, and Render's free plan has no shell or one-off jobs anyway.

```bash
read -rs SEED_ADMIN_PASSWORD && export SEED_ADMIN_PASSWORD   # type it; nothing is shown
export SEED_ADMIN_EMAIL=admin@example.com CLI_ALLOW_PRODUCTION=true
# plus MONGODB_URI, NODE_ENV=production, CORS_ORIGINS, a throwaway JWT_ACCESS_SECRET and throwaway
# FIELD_* keys (see deploy guide, step 4.5)
npm run seed -w @baseball-tournaments/api -- --allow-production
unset SEED_ADMIN_PASSWORD SEED_ADMIN_EMAIL CLI_ALLOW_PRODUCTION
```

Then sign in and change the password.

## `password-link`: reset link from the command line

Makes a one-use `reset` link for the active account with that email, through the same service as
`POST /api/users/:id/password-setup-links` (valid 24 hours: the fixed `PASSWORD_SETUP_LINK_TTL_MS`
of `password-setup.service.ts`; earlier unused links of the account stop working; audited as `user.passwordSetupLinkCreated` with actor `system`). It prints two lines:

```text
token: <43 characters>
expiresAt: <ISO date>
```

Pass the token to its owner through a private channel; whoever has it can set the password. An
unknown email and an inactive account get the same message and exit `1`, and no link is made.

```bash
npm run password-link -w @baseball-tournaments/api -- --email admin@example.com
# production: also CLI_ALLOW_PRODUCTION=true and --allow-production
```

## `sync-indexes`: MongoDB indexes in production

In production the API never builds indexes by itself (`autoIndex` is off, see
`buildMongooseOptions`): a unique index that fails to build there would only emit an event and the
API would keep serving without the rule, and the builds slow down cold starts. Nor does it sync them
at startup, which would drop indexes the old instance still uses during a deploy. Development and
tests keep `autoIndex` on, so this command is only needed against production.

It loads the whole `AppModule` (without HTTP server), so it covers every model the API registers in
that environment. Run it from your machine, on a checkout of **the commit that is deployed**: the
indexes come from the schemas of that code.

- Default (diff): compares, model by model, the indexes of the schemas with those in MongoDB and
  prints what is missing (`to create`, with its keys) and what the schemas do not declare
  (`to drop`, by name). Writes nothing: in this command the models are compiled without creating
  collections or building indexes, so a missing collection stays missing. Exits `0` also when it finds differences: the last line says
  whether `--apply` is needed.
- `--apply`: makes MongoDB match the schemas: builds the missing indexes and **drops** the ones the
  schemas do not declare (never `_id`); a missing collection is created with its indexes. Read the diff first; an index created by hand in Atlas is
  dropped too.
- A model that fails (for example a unique index that cannot be built because duplicated documents
  are stored) is printed on stderr, the other models still run, and the command exits `1`. Fix the
  data and run it again.

Order in a deploy that adds or changes an index: deploy, run the diff, run `--apply`, run the diff
again (it should say `All indexes in sync`). A new unique index is in force only after `--apply`.

Set the variables only in the shell, never in a file of the repo. Use the Atlas connection string
of a user with rights to create and drop indexes, **with the database name as path** (without it the
driver uses the database `test` and every model fails with `not authorized`); `<...>` are placeholders:

```bash
npm ci --ignore-scripts && npm run build:contracts && npm run build -w @baseball-tournaments/api
read -rs MONGODB_URI && export MONGODB_URI   # paste the Atlas URI; nothing is shown
export NODE_ENV=production CLI_ALLOW_PRODUCTION=true
export JWT_ACCESS_SECRET=<any 32+ characters> CORS_ORIGINS=<https://app.example.com>
export FIELD_ENCRYPTION_KEYS=k1:<throwaway 32-byte base64 key> FIELD_ENCRYPTION_ACTIVE_KEY_ID=k1
export FIELD_FINGERPRINT_KEY=<another throwaway 32-byte base64 key>
npm run sync-indexes -w @baseball-tournaments/api -- --allow-production           # diff
npm run sync-indexes -w @baseball-tournaments/api -- --allow-production --apply   # sync
unset MONGODB_URI NODE_ENV CLI_ALLOW_PRODUCTION JWT_ACCESS_SECRET CORS_ORIGINS
unset FIELD_ENCRYPTION_KEYS FIELD_ENCRYPTION_ACTIVE_KEY_ID FIELD_FINGERPRINT_KEY
```

```powershell
npm ci --ignore-scripts; npm run build:contracts; npm run build -w @baseball-tournaments/api
$env:MONGODB_URI = Read-Host -MaskInput 'Atlas URI'   # PowerShell 7.1+; nothing is shown
$env:NODE_ENV = 'production'; $env:CLI_ALLOW_PRODUCTION = 'true'
$env:JWT_ACCESS_SECRET = '<any 32+ characters>'; $env:CORS_ORIGINS = '<https://app.example.com>'
$env:FIELD_ENCRYPTION_KEYS = 'k1:<throwaway 32-byte base64 key>'; $env:FIELD_ENCRYPTION_ACTIVE_KEY_ID = 'k1'
$env:FIELD_FINGERPRINT_KEY = '<another throwaway 32-byte base64 key>'
npm run sync-indexes -w @baseball-tournaments/api -- --allow-production           # diff
npm run sync-indexes -w @baseball-tournaments/api -- --allow-production --apply   # sync
Remove-Item Env:MONGODB_URI, Env:NODE_ENV, Env:CLI_ALLOW_PRODUCTION, Env:JWT_ACCESS_SECRET, Env:CORS_ORIGINS
Remove-Item Env:FIELD_ENCRYPTION_KEYS, Env:FIELD_ENCRYPTION_ACTIVE_KEY_ID, Env:FIELD_FINGERPRINT_KEY
```

The command validates the whole API environment, as the other commands do, so the other required
variables must be set too; their values do not matter to the index sync (the secret is never used to
sign anything here). Locally, against the Docker MongoDB, no key is needed:
`npm run sync-indexes -w @baseball-tournaments/api`.
