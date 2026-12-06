<!--
Title: Conventional Commits, for example `feat(api): add team rosters`.
Do not include real personal data (names, phones, CURP, photos of score sheets) in the description,
screenshots or test data. Report security vulnerabilities privately, see SECURITY.md.
-->

## What changes

<!-- What this pull request does and why. Link the task or issue, for example `Closes #12`. -->

## How it was tested

<!-- Commands run, tests added, manual checks. Screenshots for UI changes (fake data only). -->

## Definition of done

<!--
Copied from docs/standards/definition-of-done.md, keep both in sync.
Tick what is true; for "When it applies", strike out or leave a note on items that do not apply.
-->

### Always

- [ ] The acceptance criteria of the task are met.
- [ ] `npm run lint` passes with zero warnings (no `any`, boundary respected).
- [ ] `npm run typecheck` passes.
- [ ] `npm test` passes and coverage is at or above the thresholds.
- [ ] `npm run format:check` passes.
- [ ] No secrets, `.env` files or real personal data in the change.

### When it applies

- [ ] New behavior has tests; a bug fix has a test that failed before the fix.
- [ ] Endpoints: e2e tests for success, validation, `401`, `403` and another organization.
- [ ] Changes to the API, session or personal data: OWASP checklist reviewed with the `owasp-review` skill.
- [ ] Shared shapes and error codes are in `packages/contracts`.
- [ ] Visible text exists in `es` and `en`; new error codes have translations.
- [ ] Accessibility checklist for new screens.
- [ ] `docs/status.md` updated; `docs/glossary.md` updated for new domain terms.
- [ ] An ADR for any significant decision.
- [ ] `CHANGELOG.md` updated under `Unreleased` for user-visible or structural changes.

The CI checks (CI, CodeQL and Security workflows) must be green before merging.
