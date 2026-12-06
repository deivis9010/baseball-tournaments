# Security policy

## Reporting a vulnerability

Report vulnerabilities **privately** through GitHub private vulnerability reporting:
[open a private report](https://github.com/deivis9010/baseball-tournaments/security/advisories/new)
(or the **Security** tab, then **Report a vulnerability**).

Never report a vulnerability in a public issue, pull request or discussion. If you opened one by
mistake, delete its details and send a private report instead.

## Supported versions

Only the `main` branch and the latest deployment get security fixes. Older commits, forks and
self-hosted copies are not supported.

## What to include

- The affected component (API, web, CI) and the endpoint, screen or file.
- Steps to reproduce or a proof of concept, and the impact you expect.
- Any suggested fix, if you have one.

Use fake data in the report. Do not include real personal data, and do not access, change or keep
data that is not yours beyond what is needed to show the problem.

## What to expect

This project is maintained by one person in their spare time, so responses are best effort and
there are no guaranteed response or fix times. The aim is to acknowledge the report, confirm or
reject it, and publish a fix and a GitHub security advisory for confirmed issues. Reporters are
credited in the advisory unless they prefer otherwise.

## Scope

In scope: the code in this repository (`apps/api`, `apps/web`, `packages/*`), its GitHub Actions
workflows and the official deployment.

Out of scope:

- Vulnerabilities in dependencies that are already public; Dependabot tracks them. Report them only
  if this project is exploitable in a way the advisory does not cover.
- Denial of service through traffic volume, spam, and social engineering.
- Findings from automated scanners without a demonstrated impact.
- Issues that require a compromised device or browser.
