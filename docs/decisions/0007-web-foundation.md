# 0007 — Build the generic web base on React, Vite and Bootstrap

- Status: accepted
- Date: 2026-12-01

## Context

Milestone H3 creates `apps/web`, the generic web base that every later screen (sign in in H6, then the
baseball features) builds on: configuration, HTTP client, session seam, i18n, layouts, routing, shared
UI and the PWA manifest. ADR 0002 already chose React + Vite + react-bootstrap and Vitest; this ADR
records how the base is built on top of them. The app is used mostly from phones at the field, often
in sunlight, so accessibility and contrast are part of the base, not a later polish. The repository is
public, so nothing in the web (texts, icons, env) may contain private data, and every `VITE_*` variable
ends up in the JavaScript sent to the browser.

## Decision

### Toolchain

- React 19, Vite 8, react-bootstrap 2 on Bootstrap 5.3, react-router 8. Vitest 5 with Testing Library
  on jsdom, the same coverage thresholds as the API (70 / 70 / 69 / 60).
- `core/config/env.ts` is the only module that reads `import.meta.env`. `VITE_API_BASE_URL` (default
  `/api`) must be a same-origin path or an http(s) URL without credentials, query or hash; any other
  value throws at startup.

### i18n

- **Own small engine** in `core/i18n`: `I18nProvider` (context with `locale`, `setLocale`, `t`),
  `{name}` interpolation rendered as plain text, the locale detected from the stored choice, then the
  browser languages, then Spanish, and stored in `localStorage` (not sensitive). `<html lang>` follows
  the locale for screen readers. A native `LanguageSelector` names each language in its own language.
- **Typed keys.** The app registers its composed messages by module augmentation of `I18nRegister`,
  so `TranslationKey` is the union of every leaf path and `t()` rejects an unknown key at typecheck,
  in core code too, without core importing app code.
- **Core texts vs app texts.** Generic texts (language, layout, pages, errors) live in
  `core/i18n/locales/{es,en}.ts`; the app's own groups live in `src/i18n/{es,en}.ts` and are added with
  `mergeMessages`. The merge is shallow, so its type forbids an app group with the name of a core group;
  a runtime test (`test/i18n/messages.spec.ts`) checks that every core text survives, as a safety net.
  Spanish defines the shape; English is typed against it, so a missing or extra key fails typecheck.
- The brand **"Pokbol" is not translated**; the tagline is ("Tu liga, al día" / "Your league, up to
  date").

### Errors

- Every HTTP failure becomes an `ApiError` with `status`, `code`, `details` and the `x-request-id`. It
  never keeps the server `message`: its own `message` is the code, so logging or showing it by mistake
  cannot leak server internals.
- The web knows the API codes plus two **client-only codes**: `NETWORK_ERROR` (no response arrived,
  status `0`) and `UNEXPECTED_RESPONSE` (a body that is not a `{ code }` JSON, or a 2xx that is not
  JSON, for example an HTML page from a proxy). `translateError` shows `errors.<CODE>` for a known code
  and `errors.UNKNOWN` for anything else; every known code must have a text (typecheck and a test).
  `ErrorAlert` shows the translated text and the request id as a support reference.
- The code list is local to the web until H4 moves it to the contracts package. Done in H4: the API
  codes come from the contracts and only the client-only codes stay in the web, see
  [ADR 0008](0008-contracts-package.md).

### HTTP client

- `createHttpClient` is the only way to call the API. It sends `credentials: 'include'`, so it only
  accepts relative paths that stay below the base URL (no absolute URL, `//host`, backslash, dot
  segment, control characters, `?` or `#`; the query goes in `options.query`), checked again on the
  resolved URL. Headers are built by the client; callers cannot set them. Responses are `unknown`
  until H4 types them; callers narrow them. Done in H4: they stay `unknown` and callers narrow them
  with guards typed from the contracts, see [ADR 0008](0008-contracts-package.md).
- **Vite dev proxy:** `vite.config.ts` proxies `/api` to the API on `http://localhost:3000` in `dev`
  and `preview` (the dev server on port 5173 with `strictPort`; `preview` on Vite's default 4173). The API is then same-origin, like the `/api` proxy
  planned for production, so the session cookie is first-party and CORS is not involved.

### Session seam

- **The access token lives only in memory** (`createAccessTokenStore`, a closure), never in
  `localStorage`, `sessionStorage` or a JS cookie: an XSS cannot read it after a reload, and it goes
  away with the tab. The refresh token will be an `httpOnly` cookie set by the API in H6.
- The store has a **session generation** that changes every time a session ends (`clear` on logout,
  `expire` on a lost session), never on `set`. A caller that awaited something compares it, so a late
  result of an ended session is dropped.
- **Single-flight refresh:** on a `401` the client asks the refresh coordinator for a new token; calls
  of the same generation share one in-flight refresh (rotated refresh tokens would otherwise race),
  and a caller of another generation starts its own. The request is retried once; a second `401` or no
  token expires the session. A refresh never rejects: any failure means the session is lost (fail
  closed).
- **A newer login always wins:** a token set during a refresh is kept and used, never overwritten,
  and a failed refresh does not expire it. **Notify once:** `onSessionExpired` runs once however many
  requests fail together, and while expired a `401` is thrown without a new refresh until a token is
  set again.
- In H3 `sessionConfig` is a stub (refresh returns `null`, expiry does nothing); the real behavior is
  H6 work.
  _Note (H6, 2026-12-09): done. The store also has `start` for a new identity (sign in or another
  account): it changes the generation like `clear` and `expire`, while `set` stays for a refresh of the
  same session, see [ADR 0010](0010-authentication-and-organizations.md)._

### Routing

- react-router 8 **data router**: `createBrowserRouter` once at module level (a router built inside a
  component would be created twice under StrictMode) and `RouterProvider` from `react-router/dom`.
  Routes: public home, admin placeholder (`/admin`) and a 404 page in each area.
- **Two-level error boundary:** a pathless route inside each layout catches a failing page and keeps
  the header and navigation; the root boundary catches a failing layout and brings its own `main`.
  It never shows the error message or stack.
- **Focus management:** after a client-side path change, `FocusOnNavigate` moves the focus to the page
  `h1` (or the `main` container), not on the first load and not on a query change. `useDocumentTitle`
  sets `"<page> — Pokbol"` per route, in the current language.

### Layouts and accessibility baseline

- Public and admin layouts share the structure: a skip link as the first focusable element, a header
  with the brand, the section links (from `md` up) and the language selector, `main` and a **bottom
  nav only below `md`** with decorative icons and the text as the name. The admin layout adds a
  visible "Administration area" notice. Core layouts receive their items and keys from the app.
- Touch targets of at least 44 px. Active links do not depend on color alone (bold, underline or a top
  marker).
- **Focus rings** of 3 px `#0a3d91` with a 2 px offset and a white halo on every control in the
  layouts and in `main`, stronger than Bootstrap's focus glow (about 2:1 on white).
- **The bottom bar never hides the focus** (WCAG 2.2, 2.4.11): `main` has bottom padding, and while the
  bar exists the page has `scroll-padding-bottom` with the safe-area inset, so a control scrolled into
  view by Tab stays above it.
- **Darker primary:** Bootstrap's `#0d6efd` is about 4.5:1 on white; the theme primary is `#0a3d91`
  (about 10:1), with `#072c69` for hover and active.

### Styling

- **Compiled Bootstrap CSS plus CSS variable overrides.** `main.tsx` imports
  `bootstrap/dist/css/bootstrap.min.css` and then `core/layout/theme.css`, which overrides Bootstrap
  5.3 custom properties (`--bs-primary`, link colors, `.btn-primary` and `.btn-outline-primary`
  variables) and wins by order. The navbar active link color is set with `--bs-navbar-active-color` in
  `layout.css`. No Sass build.

### PWA

- **Hand-written `public/manifest.webmanifest`** (standalone, `start_url` and `scope` `/`, Spanish,
  navy theme and background) linked from `index.html`, with 192 and 512 icons, a maskable 512 icon, an
  Apple touch icon and an SVG favicon. A test checks the manifest and that its icons exist.
- **No service worker yet:** the app is installable but has no offline cache. Offline support is added
  when there is data worth caching, with its own decision.
- **Provisional own icons:** a shield with crossed bats and a ball, drawn for Pokbol. The league's
  real logo is not committed to this public repository without the league's permission. The sources
  and how to rasterize them are in `apps/web/assets/icons/README.md`.

### Data fetching

- No data-fetching library yet: callers use the `apiClient` directly. Revisit when the features need
  caching, deduplication or background refetch.

### Tests

- Specs live in `apps/web/test`, mirroring `src` ([testing standard](../standards/testing.md)).
- jest-dom matchers are registered manually in `test/setup.ts` (`expect.extend(matchers)` and
  `afterEach(cleanup)`), because the `@testing-library/jest-dom/vitest` entry imports its own `vitest`,
  which on Windows can resolve to a second module instance (drive letter casing).
- Layout behavior that jsdom cannot see (CSS, scroll, focus visibility) is checked in a real browser
  (headless Chrome) and recorded in the pull request.

### Integration points

- **H4:** take the error codes, response types and error `details` from the contracts package. Done in
  H4, see [ADR 0008](0008-contracts-package.md).
- **H6:** call the real refresh endpoint (with CSRF protection on that request), match it in
  `isRefreshRequest`, make sign in call `accessTokenStore.set`, clear state and redirect on expiry,
  guard the admin routes, and decide the retry policy across session generations (do not retry, or
  retry only idempotent methods). Done in H6: the refresh sends `X-Requested-With: fetch` and is
  serialized across tabs with a Web Lock; sign in calls `start`; expiry turns the session anonymous and
  the route guard redirects; `/admin` sits behind `RequireSession`; a `401` from a session endpoint
  (`AUTH_PATHS`, replacing `isRefreshRequest`) never triggers a refresh; a request is retried once, any
  method, and never across generations or identities, see
  [ADR 0010](0010-authentication-and-organizations.md).

## Alternatives considered

- **i18next or react-intl:** mature, but larger than the two locales and plain interpolation the app
  needs, and their keys are not typed against our messages without extra tooling. The own engine is a
  few small files with typed keys; plurals and date or number formats can use `Intl` when needed.
- **One flat message file for core and app:** simpler, but generic texts could not be extracted with
  the core, and the app could overwrite them silently.
- **vite-plugin-pwa or Workbox:** generate the manifest and a service worker; a service worker without
  an offline strategy only adds cache bugs (stale builds) for now.
- **The league's logo as the app icon:** not without permission in a public repository.
- **Bootstrap from Sass sources:** full theming through variables, but one more build step and
  dependency; the CSS custom properties of 5.3 cover the few overrides needed.
- **TanStack Query:** caching and request deduplication, but no feature needs them yet, and it would
  shape every call before the first real one exists.
- **CORS from the Vite dev server to the API:** works, but makes the session cookie third-party in
  development and differs from production.
- **Access token in `localStorage`:** survives a reload, but any XSS can read and exfiltrate it.
- **Refresh without a coordinator:** concurrent `401`s would start parallel refreshes and the rotated
  refresh token would be revoked by the first one.
- **`<BrowserRouter>` (declarative mode):** no route error boundaries; the data router gives them and
  keeps loaders available for later.
- **Keeping Bootstrap's default primary:** borderline contrast (about 4.5:1) outdoors.

## Consequences

- Every visible text needs a key in both locales; an unknown key or a missing translation fails
  typecheck.
- Domain screens go in `src/features/` and register their own message groups, routes and nav items in
  the app layer; core never imports them.
- Every API call goes through `apiClient`; errors are shown with `ErrorAlert` or `translateError`.
- A page reload loses the access token by design; until H6 there is no session to restore. Since H6
  the boot restores it with a silent refresh from the cookie.
- The app is installable but does not work offline.
- Manual checks are pending: install on Android (maskable icon and splash), screen readers (NVDA,
  TalkBack, VoiceOver), and safe area and zoom on a real phone (see [status](../status.md)).
- The H6 items above were done in H6 and their markers removed, see
  [ADR 0010](0010-authentication-and-organizations.md). (The H4 items were done in H4 and their markers
  removed, see [ADR 0008](0008-contracts-package.md).)
