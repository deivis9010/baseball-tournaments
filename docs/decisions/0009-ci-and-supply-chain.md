# 0009 — Gate main with pinned CI workflows and supply-chain checks

- Status: accepted
- Date: 2026-12-06

## Context

Until milestone H5 every check (lint, typecheck, tests with coverage thresholds, format) ran only on
the developer's machine and in the pre-commit hook, which can be skipped. Nothing stopped a change
from reaching `main` without them, and nothing watched the dependencies after they were installed.

The repository is public and has one maintainer, so:

- Anyone can read the workflows and their logs; a leaked secret or a finding printed in a log is public.
- There is no second person to review, so the gate must be automatic and must hold for the owner too.
- The project depends on hundreds of npm packages and a handful of GitHub Actions. Both are
  supply-chain entry points: a compromised release, a moved tag or an install script runs with the
  permissions of the job.
- `npm audit` reported 20 findings (one critical) in dev tooling when H5 started, so a policy for
  findings was needed, including the ones with no fix.
- The code is meant to become a reusable base, so the setup must be described as files, not as
  clicks in the settings.

## Decision

- **Three workflows, one job per required check.** `ci.yml` (`ci-quality`, `ci-test`, `ci-build`),
  `codeql.yml` (`codeql-analyze`) and `security.yml` (`security-audit`, `security-gitleaks`,
  `security-dependency-review`). Job ids equal their `name:`, which is the check name the ruleset
  requires. No `paths` filters: a required check that never starts blocks the pull request.
- **Least privilege.** `permissions: {}` or `contents: read` at the top, and each job asks only for
  what it needs. `persist-credentials: false` on every checkout. The default `GITHUB_TOKEN` is
  read-only and cannot approve pull requests (repository setting). The Actions settings also allow
  only GitHub-owned actions (plus any named exception) and require full-length SHA pins; these two
  are applied with the other repository settings at the end of H5.
- **Actions pinned by commit SHA** with the version in a comment (`@<sha> # v7.0.1`). Tags can be
  moved; a SHA cannot. Dependabot updates the SHA and the comment.
- **`npm ci --ignore-scripts` in CI.** Install scripts of dependencies do not run. None is needed:
  native binaries come as optional dependencies and the root scripts build `packages/contracts`
  themselves. `HUSKY=0` keeps the git hooks out of CI.
- **Audit policy.** `npm audit --audit-level=high` fails the build on high or critical findings, and
  `npm audit signatures` verifies registry signatures and provenance. A high or critical finding with
  no fix keeps CI red until it is decided; an exception is only written in an ADR with a review date,
  never by silently lowering the level or ignoring the advisory. Moderate and low findings are fixed
  when a fix exists. A transitive fix that the parent package does not allow yet goes in the root
  `overrides`, and the override is removed once the parent depends on the patched version.
- **Secret scanning in CI with the gitleaks binary.** The official MIT-licensed release, downloaded
  with a pinned version and checked against a pinned SHA-256, scans the whole git history with
  `--redact`. GitHub secret scanning and push protection stay enabled as a second layer.
- **Dependency review on pull requests** (`actions/dependency-review-action`, fail on high, no
  comment). It blocks a pull request that adds a vulnerable dependency before it reaches `main`.
  Note (2026-12-07): it also sets `fail-on-scopes: runtime, development`. The action only checks
  runtime dependencies by default, and the H5 drill showed a vulnerable dev dependency passing it.
  Dev tooling runs in CI and on developer machines, so it is part of the supply chain too.
- **CodeQL advanced setup** with `javascript-typescript`, `build-mode: none` and the
  `security-extended` suite, on pull requests, pushes and weekly. The default setup stays disabled.
- **MongoDB in tests through `mongodb-memory-server`, not a service container.** CI runs the same
  in-memory replica set as local runs; its binary is cached between runs keyed on the file that pins
  its version (`apps/api/test/helpers/mongo-memory.ts`).
- **Branch protection as code.** `.github/rulesets/main.json` is a repository ruleset for the default
  branch: no deletion, no force push, changes only through pull requests (0 required approvals,
  stale approvals dismissed, conversations resolved), the seven checks required from GitHub Actions
  (`integration_id` 15368) and the branch up to date (strict). No bypass actors, not even the owner.
- **Dependabot** for npm and GitHub Actions, weekly, with a 7-day cooldown (14 for npm majors), minor
  and patch updates grouped (production and development apart), majors one by one, and
  `versioning-strategy: increase` to keep exact versions. The gitleaks binary and the `overrides`
  are updated by hand.

How to run, apply and adapt all of this: [CI and branch protection guide](../guides/ci-and-branch-protection.md).

## Alternatives considered

- **Branch protection rules (classic) set by hand:** not exportable as a file, so the setup could not
  be reviewed in a pull request or copied to a new project. Rulesets are also the model GitHub extends.
- **Required approvals (1 or more):** a solo maintainer cannot approve their own pull request, so it
  would force a bypass actor, which then skips every rule. The checks are the gate instead.
- **Actions pinned by tag (`@v7`):** easier to read, but a tag can be moved to malicious code, as in
  past compromises of popular actions.
- **`npm ci` with install scripts:** the default, but every dependency could run code on the runner
  without any benefit to this project.
- **`gitleaks/gitleaks-action`:** under a proprietary EULA (a license key for organizations), it needs
  the `GITHUB_TOKEN` and `pull-requests: read`, and installs an older gitleaks without a checksum.
- **Audit at `moderate` or `low`:** most such findings are in dev tooling with no fix yet, so CI would
  be red most of the time and people would learn to ignore it.
- **`.nsprc`/`audit-ci` allow-lists:** make exceptions easy and invisible; an ADR with a review date
  makes them rare and visible.
- **CodeQL default setup:** zero config, but the suite, triggers and languages are not in the
  repository, and it cannot run together with the advanced setup.
- **A MongoDB service container in CI:** a second way to start the database that local runs do not
  use, and different behavior between CI and the developer's machine.
- **Renovate instead of Dependabot:** more options, but a third-party app with broad permissions;
  Dependabot is built in and enough for one maintainer.

## Consequences

- Nothing reaches `main` without lint, typecheck, format, tests with coverage thresholds, a build,
  CodeQL, the audit and the secret scan. The owner is bound by the same rules.
- A new high or critical advisory can turn CI red without any code change. It must be fixed or
  recorded in an ADR before merging.
- Renaming a job breaks the required check: change the workflow and `.github/rulesets/main.json`
  in the same pull request, and apply the ruleset again.
- With strict checks, a pull request must be updated with `main` before merging, so the CI runs again.
- The ruleset JSON is not applied automatically; after a change it must be applied with `gh api` or
  the UI (see the guide). The repository settings (Dependabot alerts and security updates, private
  vulnerability reporting, allowed actions and required SHA pinning) are clicks, listed in the guide.
  A new third-party action must be added to the allowed list before a workflow can use it.
- Some updates stay manual: the gitleaks version and hash, and the `overrides`.
- Open risk: Dependabot updates npm with its own Node version, and `.npmrc` has `engine-strict=true`,
  so an update could fail if that version is outside `engines` ([status](../status.md)).
- The Jest VM modules flag of [ADR 0006](0006-api-foundation.md) now runs on Linux (`ubuntu-24.04`)
  in CI as well as on Windows locally.
