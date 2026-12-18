# 0013 — Visual identity: role-named color tokens and a red accent

- Status: accepted
- Date: 2026-12-18

## Context

The web base (ADR 0007) works, but it looks like a default Bootstrap app: one blue, gray text and no
clear hierarchy. The app is used mostly on phones, at the field, often in sunlight, and it must look
professional to the league's players, managers and families. The brand is "Pokbol" with the tagline
"Tu liga, al día". The league's logo is not published yet (its permission is pending), so the palette
must not depend on it.

## Decision

- **Colors are named by role, in one file.** `apps/web/src/core/layout/theme.css` defines the `--app-*`
  tokens (navy, navy-deep, navy-darker, navy-ink, red, green, gold, ink, surface) and maps Bootstrap's
  primary, success, danger, link and button variables to them. Components never write a hex value.
- **Navy is the primary.** `#0a3d91` (about 10:1 on white) stays as the brand primary, as ADR 0007
  already set for contrast.
- **Red is the accent**, the color of the seam of the ball: `#b42318` (about 6.5:1 on white). It is used
  sparingly: the brand bar, the active link mark, the stripe of the hero and the account card, and the
  danger role.
- **Green is the field** (`#1b6e3a`, about 6:1) for success. **Gold** (`#f2b705`) is a highlight: it is
  never text on white, only navy text on it or gold text on the deep navy.
- **Contrast is tested.** `test/layout/theme-tokens.spec.ts` reads the token values from the CSS and
  fails if a text token is under 4.5:1 on white, if navy text is under 4.5:1 on gold, or if gold text is
  not readable on the deep navy. A palette change that breaks contrast fails the tests.
- **Shared look, no shared components yet.** The admin lists share `core/ui/list-page.css` (header and
  empty state) and the notices share `Notice` with an icon, so a notice never depends on color alone.
- **Motion is short and optional.** A fade-in of the page content and hover lifts, all disabled by
  `prefers-reduced-motion: reduce`; the loading spinner stays moving, more slowly.

The `web-design` skill (`.claude/skills/web-design/SKILL.md`) holds the rules that apply to new screens.

## Alternatives considered

- **Keep Bootstrap's default palette.** Rejected: it looks generic, and its default danger red is about
  4:1 on white, below the AA text target.
- **Hard-code hex values per component.** Rejected: a palette change would touch every screen, and
  nothing would catch a contrast regression.
- **A Sass build of the theme.** Rejected for now: the CSS custom properties already cover the theme, and
  the project avoids a new build step (see the comment at the top of `theme.css`).
- **A dark theme.** Deferred: the palette must be stable first.

## Consequences

- Changing a color is a one-file change, and the tests say whether the new color is readable.
- The red accent is part of the brand; if the league's real logo uses other colors, the tokens change
  and this ADR is updated.
- The palette is provisional until the brand owner reviews it on real phones in sunlight.
