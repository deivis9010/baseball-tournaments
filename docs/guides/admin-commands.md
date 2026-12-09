# Admin commands (seed and password link)

Two command-line tools of the API, for what no HTTP endpoint can do: create the first super admin
and get back in when no super admin can sign in. Code: `apps/api/src/core/cli` (generic) and the
entry points `apps/api/src/seed.ts` and `apps/api/src/password-link.ts`.

Both run on the built API (`dist`), with the same environment as the API (`MONGODB_URI`,
`JWT_ACCESS_SECRET`... are validated the same way), plus their own variables, which the API never
reads. They print no logs: stdout carries only the result, stderr the reason of a failure. Neither
ever prints a password, and no error shows a value of the environment.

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

In production (a one-off job or shell of the platform, with the API's variables), never type the
password on the command line: it would stay in the shell history and be visible in the process
list. Either set `SEED_ADMIN_PASSWORD` as a secret environment variable of the platform (for example
a Render secret), or read it without echo in the shell:

```bash
read -rs SEED_ADMIN_PASSWORD && export SEED_ADMIN_PASSWORD   # type it; nothing is shown
export SEED_ADMIN_EMAIL=admin@example.com CLI_ALLOW_PRODUCTION=true
npm run seed -w @baseball-tournaments/api -- --allow-production
unset SEED_ADMIN_PASSWORD CLI_ALLOW_PRODUCTION
```

Then sign in and change the password, and remove `SEED_ADMIN_PASSWORD` and `CLI_ALLOW_PRODUCTION`
from the platform's settings if you set them there.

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
