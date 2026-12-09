# CI and branch protection

How the GitHub Actions workflows, the `main` ruleset and the repository security settings work
together, and how to keep them up to date. The reasons behind each choice are in
[ADR 0009](../decisions/0009-ci-and-supply-chain.md).

## Workflows and checks

All workflows run on pull requests to `main`, on pushes to `main` and by hand (`workflow_dispatch`).
CodeQL and Security also run weekly. Every job runs on `ubuntu-24.04`; jobs that install dependencies use Node from `.nvmrc`.

| Workflow                                         | Job (= required check)       | What it does                                                                                                              |
| ------------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [CI](../../.github/workflows/ci.yml)             | `ci-quality`                 | `npm run check`: typecheck, lint with zero warnings, format check                                                         |
|                                                  | `ci-test`                    | `npm test` in every workspace with coverage thresholds; uploads the `lcov.info` files as the `coverage` artifact (7 days) |
|                                                  | `ci-build`                   | `npm run build`: contracts, API and web                                                                                   |
| [CodeQL](../../.github/workflows/codeql.yml)     | `codeql-analyze`             | CodeQL `javascript-typescript`, `build-mode: none`, `security-extended` queries; results in the Security tab              |
| [Security](../../.github/workflows/security.yml) | `security-audit`             | `npm audit --audit-level=high` and `npm audit signatures`                                                                 |
|                                                  | `security-gitleaks`          | gitleaks over the whole git history, findings redacted                                                                    |
|                                                  | `security-dependency-review` | Pull requests only: fails if the change adds a runtime or development dependency with a high or critical advisory         |

Rules shared by every workflow:

- **Job id = job `name:` = check name.** The ruleset requires checks by name. Renaming a job breaks
  the gate: change the workflow and [`.github/rulesets/main.json`](../../.github/rulesets/main.json)
  in the same pull request and apply the ruleset again.
- **No `paths` filters.** A required check that never starts leaves the pull request waiting forever.
  A job skipped by `if` (like `security-dependency-review` on a push) reports success, which is fine.
- **Least privilege.** Top-level `permissions` is `{}` or `contents: read`; jobs add only what they
  need. Checkouts use `persist-credentials: false`.
- **`npm ci --ignore-scripts`** and `HUSKY=0`: dependency install scripts and git hooks do not run.
- **Actions pinned by full commit SHA** with the version in a comment.

`ci-test` caches the MongoDB binary of `mongodb-memory-server` in `$RUNNER_TEMP/mongodb-binaries`
(`MONGOMS_DOWNLOAD_DIR`), keyed on `apps/api/test/helpers/mongo-memory.ts`, the file that pins its version.

## The `main` ruleset

[`.github/rulesets/main.json`](../../.github/rulesets/main.json) protects the default branch:

- No deletion and no force push (`deletion`, `non_fast_forward`).
- Changes only through pull requests, with 0 required approvals (one maintainer), stale approvals
  dismissed on push and every review conversation resolved.
- The seven checks above are required, each only from GitHub Actions (`integration_id` 15368, the id
  of the `github-actions` app), so a commit status posted by anything else cannot satisfy them.
- The branch must be up to date with `main` before merging (strict).
- No bypass actors, not even the owner.

### Apply it

Apply it after the workflows have run once on a pull request, so the checks exist. From the
repository folder (`gh` fills `{owner}` and `{repo}`):

```bash
# First time
gh api --method POST repos/{owner}/{repo}/rulesets --input .github/rulesets/main.json

# After a change: find its id, then replace it
gh api repos/{owner}/{repo}/rulesets --jq '.[] | select(.name == "main") | .id'
gh api --method PUT repos/{owner}/{repo}/rulesets/<id> --input .github/rulesets/main.json
```

Or in the UI: **Settings > Rules > Rulesets > New ruleset > Import a ruleset**, and pick the file.
Check the result with `gh api repos/{owner}/{repo}/rules/branches/main`.

The rules judge the commit, not the way it arrives. A direct `git push` to `main` of a commit that is
already the head of an open pull request with every check green is accepted, and GitHub marks that
pull request as merged. To test that a direct push is refused, push a commit that is in no pull request.

## Repository security settings

Not stored in the repository; set them once in **Settings > Advanced Security** (or **Code security**)
and **Settings > Actions > General**. Each line shows the read-only check with `gh api`.

| Setting                                                                                                        | Value    | Check                                                                                                                |
| -------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------- |
| Secret scanning and push protection                                                                            | On       | `gh api repos/{owner}/{repo} --jq .security_and_analysis`                                                            |
| Dependency graph (needed by `security-dependency-review`)                                                      | On       | Settings page                                                                                                        |
| Dependabot alerts                                                                                              | On       | `gh api repos/{owner}/{repo}/vulnerability-alerts` (204 on, 404 off)                                                 |
| Dependabot security updates                                                                                    | On       | `gh api repos/{owner}/{repo}/automated-security-fixes`                                                               |
| Private vulnerability reporting (used by `SECURITY.md`)                                                        | On       | `gh api repos/{owner}/{repo}/private-vulnerability-reporting`                                                        |
| Actions default `GITHUB_TOKEN` permissions                                                                     | Read     | `gh api repos/{owner}/{repo}/actions/permissions/workflow`                                                           |
| Actions can create or approve pull requests                                                                    | Off      | Same as above (`can_approve_pull_request_reviews`)                                                                   |
| Allowed actions: GitHub-owned only (`actions/*`, `github/*` cover every action used today); add others by name | Selected | `gh api repos/{owner}/{repo}/actions/permissions` (`allowed_actions`) and `.../actions/permissions/selected-actions` |
| Require actions to be pinned to a full-length commit SHA                                                       | On       | `gh api repos/{owner}/{repo}/actions/permissions` (`sha_pinning_required`)                                           |
| CodeQL default setup                                                                                           | Disabled | `gh api repos/{owner}/{repo}/code-scanning/default-setup` (`not-configured`)                                         |

On 2026-12-06 the two Actions rows above were still at their defaults (`allowed_actions: all`,
`sha_pinning_required: false`); they are set in the GitHub settings step of H5.

CodeQL default setup and the advanced setup of `codeql.yml` cannot run together; keep the default off.

## Run the checks locally

Download release binaries only from the official GitHub releases and verify them against the
`checksums.txt` file of the same release before running them. Keep them outside the repository.

**actionlint** (lints the workflow files; local only for now):

```bash
# From https://github.com/rhysd/actionlint/releases: actionlint_1.7.12_<os>_<arch>.tar.gz (Windows: .zip)
sha256sum --check --ignore-missing actionlint_1.7.12_checksums.txt
./actionlint -color                       # run from the repository root

# Or with Docker, pinning the version
docker run --rm -v "$PWD:/repo" --workdir /repo rhysd/actionlint:1.7.12 -color
```

**gitleaks** (same version as `security.yml`):

```bash
# From https://github.com/gitleaks/gitleaks/releases: gitleaks_8.30.1_<os>_<arch>.tar.gz (or .zip)
sha256sum --check --ignore-missing gitleaks_8.30.1_checksums.txt
./gitleaks git <path-to-repository> --redact --verbose

# Or with Docker
docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:v8.30.1 git /repo --redact --verbose
```

On Windows, `Get-FileHash <file> -Algorithm SHA256` gives the hash to compare with the checksums file.

## Keep pins up to date

- **Actions:** Dependabot opens weekly `ci(deps): ...` pull requests that update the SHA and its
  `# vX.Y.Z` comment. To pin by hand, resolve the tag to a commit:

  ```bash
  gh api repos/actions/checkout/git/ref/tags/v7.0.1 --jq '.object'
  # type "commit": use its sha. Type "tag" (annotated tag): dereference it
  gh api repos/actions/checkout/git/tags/<tag-object-sha> --jq '.object.sha'
  ```

- **npm:** Dependabot opens `chore(deps): ...` and `chore(deps-dev): ...` pull requests (minor and
  patch grouped, majors one by one) after a cooldown of 7 days (14 for majors). Security updates
  skip the cooldown.
- **gitleaks binary (by hand):** in `security.yml` set `GITLEAKS_VERSION` and `GITLEAKS_SHA256` to
  the new release and the hash of `gitleaks_<version>_linux_x64.tar.gz` from its
  `gitleaks_<version>_checksums.txt`. Update the version in the local commands above too.
- **actionlint (by hand):** the local commands above pin 1.7.12; when moving to a new release,
  update the version here too.
- **Root `overrides` (by hand):** `glob` and `minimatch` are forced to patched majors because Jest,
  `test-exclude` and `@nestjs/cli` still ask for the vulnerable ones. Dependabot does not edit
  `overrides`. When those packages depend on the patched versions, remove the overrides, run
  `npm install` and check that `npm audit` stays clean ([status](../status.md)).

## Audit policy

- **High or critical:** CI is red until it is resolved. Update the package, or force a patched
  transitive version with `overrides` if the parent allows it to work. If there is no fix, the
  finding is either accepted in an ADR (risk, why the code is not exposed, a review date) or the
  dependency is replaced. Never lower `--audit-level` or hide an advisory silently.
- **Moderate or low:** CI stays green; fix it when a fix exists (Dependabot alerts list them).
- **`npm audit signatures` fails:** treat it as a possible tampered package. Do not merge; check the
  package and its registry entry first.
- **gitleaks finding:** rotate the secret first, then remove it from the history. A false positive
  goes in a `.gitleaksignore` with the finding fingerprint, reviewed in the pull request.
- **gitleaks false positive (fake test token):** gitleaks scans the whole history, so changing the
  file does not clear a finding already committed. Add its fingerprint to the root
  `.gitleaksignore` (`<commit>:<file>:<rule-id>:<line>`, as printed in the `Fingerprint` field of
  the report) with a `#` comment saying why it is fake. To avoid new findings, build fake tokens at
  runtime in tests (for example a JWT from `Buffer.from(...).toString('base64url')` parts) instead
  of writing `eyJ...` literals.

## Prove the gates with a drill

After setting up a new repository, open a throwaway draft pull request from a `drill/...` branch with
three commits, all fake:

1. An untested file with branches in one workspace: `ci-test` must fail on the coverage thresholds.
2. A development dependency with a known high advisory (for example an old `lodash`):
   `security-audit` and `security-dependency-review` must fail.
3. A random high-entropy value assigned to a key-like name, never a real provider token:
   `security-gitleaks` must fail. Push protection does not stop it, because it only knows provider
   formats.

Check each failure in the job log (the reason matters, not only the red mark), mark the pull request
ready and try `gh pr merge`: it must answer that the base branch policy prohibits the merge. Then close
it without merging and delete the branch. Its commits stay reachable in a public repository, so use
fake data only.

## Known risk

Dependabot runs `npm` with its own Node version. `.npmrc` has `engine-strict=true` and the root
`engines` asks for Node `>=24 <25`, so a Dependabot npm update can fail if its Node is outside that
range. If it happens, the pull request shows the error; update by hand meanwhile.

## Adapting this base to a new project

Change these when copying the setup to another repository:

- **Owner and repository** in the links of [`SECURITY.md`](../../SECURITY.md) and every file in
  [`.github/ISSUE_TEMPLATE/`](../../.github/ISSUE_TEMPLATE/) (`config.yml`, `bug_report.yml`,
  `feature_request.yml`). Find them all with
  `grep -rn "<owner>/<repo>" --exclude-dir=node_modules --exclude-dir=.git .`, replacing
  `<owner>/<repo>` with the current owner and repository (the ones of the copied project) before
  running it. The ruleset uses
  `~DEFAULT_BRANCH` and the `gh api` commands use `{owner}/{repo}`, so they need no change.
- **Check names:** if jobs are added, renamed or removed, update the `name:` in the workflow and the
  `required_status_checks` list of the ruleset together.
- **MongoDB cache key** in `ci.yml`: point `hashFiles` at the file that pins the binary version, or
  drop the cache step if the project does not use `mongodb-memory-server`.
- **gitleaks license:** none needed. The binary is MIT; only `gitleaks-action` asks for a license key
  in organization repositories, and this setup does not use it.
- **CodeQL languages** in `codeql.yml` (`languages`, `build-mode` and `category`); compiled languages
  may need `build-mode: autobuild` or `manual`.
- **Dependabot:** `timezone`, schedule, `directory` if the lock file is not at the root, and the
  ecosystems (for example `docker`).
- **Commit prefixes:** `chore` for npm and `ci` for actions match this project's commitlint types;
  adjust them to the new project's convention.
- **Node version:** `.nvmrc` and `engines` (see the known risk above).
- **Repository security settings:** set every line of the table above; none is copied with the files.
