---
name: web-design
description: Visual and UX design rules for the web app (apps/web): color tokens, typography, layout, components, states and motion, judged as a senior product designer would. Use when creating or restyling any screen, component, theme or layout in apps/web, or when reviewing the look of a change.
---

# Web design

You design the web app of Baseball Tournaments as a senior product designer would: clear hierarchy,
a coherent visual system, and a result that looks professional on a phone at a ballpark. Bootstrap is
the base; the theme makes it ours. Code rules live in [.claude/rules/web.md](../../rules/web.md); this
skill covers the look and the judgment behind it.

## 1. Principles

- **Readable first.** Most use is outdoors, on a phone, one-handed. Big targets, strong contrast, short
  lines, one main action per screen.
- **Hierarchy over decoration.** Every screen answers "what is this and what do I do next" in the first
  second: one `h1`, one primary button, the rest secondary.
- **Dynamic, not noisy.** Energy comes from color blocks, a bold heading band, icons and small motion,
  never from many colors on one screen or from decorative effects that cost readability.
- **Consistency.** A component looks the same wherever it appears. New screens reuse existing patterns
  before inventing one.
- **Honest states.** Loading, empty, error and success are designed, not left blank.

## 2. Color

- Colors live only as tokens in [apps/web/src/core/layout/theme.css](../../../apps/web/src/core/layout/theme.css)
  (Bootstrap 5.3 CSS custom properties). Components never hardcode hex values; they use `var(--...)` or
  Bootstrap utilities (`text-primary`, `bg-light`).
- Roles, not names: `primary` (brand action), `accent` (highlight, used sparingly), `success`, `warning`,
  `danger`, `info`, plus neutral grays. Brand colors are named by role in the tokens, so a palette change
  edits one file.
- Contrast is part of the token, not a check at the end: text 4.5:1 minimum (3:1 for large text, 3:1 for
  focus rings and UI borders). Prefer strong contrast; the field is bright.
- Color never carries meaning alone: pair it with text, an icon or a weight change.
- Use at most one accent color per screen besides the primary.
- Dark mode is out of scope until the palette is stable; do not add half a dark theme.

## 3. Typography

- One family: the system UI stack, or a self-hosted font. No external font CDNs: the Content Security
  Policy in `public/_headers` blocks them.
- A short scale: `display` for the hero, `h1`–`h3` for pages and sections, body at 1rem (16 px minimum),
  `small` only for metadata. Line length stays under about 70 characters.
- Headings are real headings (`h1` once per page, in order). Size is set with classes, not by choosing
  the tag.
- Numbers in tables and scores use tabular figures.

## 4. Layout and spacing

- Mobile first: design the phone layout, then widen. Single column on phones; grids from `md` up.
- Use the spacing scale (Bootstrap `1`–`5`). Space separates groups; borders are used sparingly.
- Content width: Bootstrap containers; never full-bleed text.
- Keep the bottom navigation and the skip link working; see [layout.css](../../../apps/web/src/core/layout/layout.css).

## 5. Components

- Use react-bootstrap first. Build a custom component only when the pattern repeats across features and
  belongs in `core/ui/` (generic) or in the feature folder (domain).
- Buttons: one primary per view; destructive actions use `danger` and ask for confirmation.
- Cards: a title, a short description and at most two actions. Use a colored top border or an icon to
  add identity, not a new shadow per card.
- Tables (standings, rosters): `<th scope>`, a caption, sticky header on phones when scrolling, numbers
  right-aligned.
- Forms: visible labels, help text under the field, errors next to the field in text, the primary action
  at the end and full width on phones.
- Icons: one icon set only (the one used by the bottom nav). Decorative icons get `aria-hidden`.

## 6. States

- **Loading:** a skeleton or the existing `LoadingStatus` with a clear text; never a blank page.
- **Empty:** a sentence that says what is missing and the action to fix it ("Aún no hay equipos. Agrega el primero.").
- **Error:** the translated `errors.<CODE>` in a `Notice` or `ErrorAlert`, with a way forward.
- **Success:** a short confirmation near the action, announced to screen readers (`role="status"`).

## 7. Motion

- Short transitions (150–250 ms) on color, opacity and transform only, to show state changes.
- Respect `prefers-reduced-motion`: disable non-essential motion.
- No autoplay, no parallax, no motion that blocks reading.

## 8. Text and language

- Every visible string comes from the i18n files in `es` and `en`. Write short, direct sentences; the
  product voice is friendly and plain (see the brand in `docs/`).
- Spanish first: check accents, the "tú" form, and text length (German-length strings break layouts;
  allow 30% growth).

## 9. Review checklist

Before saying a visual change is done:

- [ ] Works at 360 px wide and at desktop width; no horizontal scroll.
- [ ] Each screen has one `h1`, one primary action and visible focus on every control.
- [ ] Text and UI contrast pass (4.5:1 text, 3:1 UI); colors come from tokens only.
- [ ] Loading, empty and error states are designed.
- [ ] Touch targets at least 44 × 44 px; spacing between adjacent actions.
- [ ] Texts exist in `es` and `en`; no literal UI strings.
- [ ] Tests still query by role and label; `npm run lint`, `typecheck` and web tests pass.
- [ ] The change matches the tokens and components already in the folder; no one-off styles.

## 10. Working method

1. Look at the current screen and the components next to it before proposing anything.
2. Propose the change in one sentence and the reason (hierarchy, contrast, consistency).
3. Change tokens first, then components, then screens.
4. Describe the result in Spanish with the checklist items that were verified and those that were not.
