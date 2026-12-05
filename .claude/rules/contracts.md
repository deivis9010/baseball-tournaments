---
paths:
  - 'packages/contracts/**'
---

# Contracts rules

- This package holds only types, enums, constants and pure helpers shared by the API and the web.
  No Nest, React, Mongoose or runtime dependencies.
- `src/core/` is generic (roles, error codes, auth and organization shapes) and never imports
  `src/baseball/`. `src/baseball/` may import `src/core/`.
- Every API request and response shape the web uses is defined here, so a change breaks the typecheck
  of whoever does not adapt.
- Error codes are `UPPER_SNAKE_CASE` string constants grouped by area; each needs a translation in the
  web's `es` and `en` files.
- Changing or removing an exported type is a breaking change: update both apps in the same change.
- The package is ESM (`"type": "module"`), compiled with `tsc -p tsconfig.build.json` to `dist`; the
  consumers read `dist`, not `src`. Relative imports inside `src` end in `.js`.
- Its only entry points are `./core` (`src/core/index.ts`) and `./baseball` (`src/baseball/index.ts`);
  there is no root entry. Export everything public through them; consumers never import internal paths.
- After changing the package run `npm run build:contracts` (the root `typecheck`, `test` and `build`
  do it), or keep `npm run dev -w @baseball-tournaments/contracts` running next to the API dev server.
- Everything here ends up in the public web bundle: nothing internal or secret.
- Tests live in `test/` mirroring `src` (Vitest, plus `expectTypeOf` type tests checked by the package
  typecheck). See [ADR 0008](../../docs/decisions/0008-contracts-package.md).
