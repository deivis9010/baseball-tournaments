# 0008 — Build the shared contracts as an ESM package with subpath entry points

- Status: accepted
- Date: 2026-12-05

## Context

Milestone H4 moves the shapes and codes that the API and the web share into `packages/contracts`:
error codes, error bodies and validation `details`, pagination, health, the reference `example`
resource and the roles. Until then the API kept its codes in `common/errors` and the web had its own
copy of the list, so a renamed code or field broke nothing at build time and failed only at runtime.

The package's `main` and `types` pointed at `src/index.ts`. That works for the type checker of the
web, but not for the API:

- `nest build` runs `tsc` with `rootDir: src`. Following the workspace link into the package source
  pulls files outside `rootDir` into the program and fails (`TS6059`).
- At runtime the compiled API would have to load `.ts` files through Node's type stripping. It only
  erases erasable syntax, and Node refuses it for files whose resolved path is under `node_modules`
  (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`). A workspace link resolves to `packages/contracts`
  today, so it works, but it breaks with `--preserve-symlinks` or any install that copies the package
  into `node_modules`, so relying on it is fragile.

The package also holds both sides of the generic/domain boundary
([ADR 0004](0004-generic-domain-boundary.md)): `src/core` and `src/baseball`. A single root entry
would let generic code reach baseball contracts through it. Everything in the package ends up in the
web bundle, which is public.

## Decision

- **ESM package compiled to `dist`.** `packages/contracts/package.json` has `"type": "module"`. The
  `build` script cleans `dist` and runs `tsc -p tsconfig.build.json` (`rootDir: src`, `outDir: dist`,
  `declaration`, `declarationMap` and `sourceMap`). `dev` runs the same build with `--watch`.
- **Two subpath entry points, no root entry.** `exports` lists only `./core` and `./baseball`, each with
  `types` first and then `default`, pointing into `dist`. Every import states its side
  (`@baseball-tournaments/contracts/core`), and deep imports of internal files fail to resolve.
  ESLint forbids generic code from importing `/baseball`, and inside the package forbids
  `src/core` from importing `../baseball`.
- **How each consumer loads it.**
  - The API is CommonJS (`module: nodenext`) and loads the ESM build with `require(esm)`, enabled
    without a flag on Node 24 (the version in `engines`). `nest build` sees only `.d.ts` files of the package.
  - Jest (with VM modules) loads `dist` directly; no `moduleNameMapper` is needed.
  - Vite and Vitest consume it as native ESM and tree-shake it.
- **What goes in.** Plain interfaces, `as const` objects and the types derived from them; no runtime
  dependencies. The API DTOs `implements` the contract types and constants use `satisfies`; the web
  error texts are a `satisfies` record over every known code.
- **Root scripts build it first.** `build:contracts` builds the package. `typecheck` and `test` run
  it before the workspaces; `check` is `typecheck && lint && format:check`; `build` builds the
  contracts, then the API, then the web; `prepare` runs `husky` and `build:contracts`, so `npm ci`
  leaves a usable `dist`; the pre-commit hook runs `build:contracts` before `lint-staged`.

## Alternatives considered

- **Source TypeScript only (`main` at `src/index.ts`):** no build step, but it breaks `nest build`
  (`TS6059`) and the API could load it at runtime only through type stripping (see Context).
- **CommonJS build:** the API would load it natively, but the Vite docs say linked workspace packages
  are treated as source and not pre-bundled, so they must be ESM unless they are added to
  `optimizeDeps.include` and `build.commonjsOptions.include`; that is extra config to keep in sync.
- **Dual CommonJS and ESM build:** every consumer gets its native format, at the cost of two builds,
  conditional `exports` per format and the dual package hazard (two copies of the same module).
- **TypeScript project references (`tsc -b`):** keeps the type checker in sync, but still needs a
  built `dist` for runtime, and `nest build` does not use `-b`.
- **A custom `source` export condition for Vite and Vitest:** would let the web read the sources
  without a build, but does not help the API's `rootDir`, and adds a second resolution path.

## Consequences

- A change to a contract breaks the typecheck of the API (DTOs that `implements` it, `satisfies`
  constants) and of the web (the `satisfies` record of error texts, typed guards) in the same change.
  This is the point of the package; it is proved with the break drill in the
  [testing standard](../standards/testing.md).
- Consumers read `dist`, which can be stale in development. Run
  `npm run dev -w @baseball-tournaments/contracts` next to the API dev server: `nest --watch` does not
  rebuild the contracts, while Vite picks up changes in `dist` by itself.
- The deployment (H7) must build the contracts before the API, as the root `build` script does.
- Everything in the package reaches the public web bundle, so nothing internal or secret goes in it.
- The generic/domain boundary holds inside the package as well as between packages.
- **Open question:** `AppError` is generic and types its code as the core `ErrorCode`, so it cannot
  accept baseball codes without importing `contracts/baseball`. One option is a code registry
  interface in core that the domain augments. Not decided; it is settled with the first domain module
  that throws its own codes ([status](../status.md)).
