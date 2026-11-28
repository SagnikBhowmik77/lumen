# Lumen: working notes for Claude

AI chat app. `server/` Express 5 + zod 4 + mongoose 9 + Gemini (free tier), port 8760.
`client/` Next.js 16 + React 19 + Tailwind **3** (not 4: Smart App Control blocks Tailwind 4's native
module on this machine), port 5230. Browser tests: `cd client && npx playwright test` (own API on 8761,
own Next on 5231). Plan and status: `ROADMAP.md`.

Standing rules: real data only (no fake features, numbers or testimonials); free tiers only, flag
anything paid; the owner pastes keys at the end; never print secrets; do not ask to commit.

## Design system: "Diya"

The style guide lives at `/design` (`client/app/design/page.js`). Tokens: `client/app/globals.css`
(CSS variables, light and dark designed separately) and `client/tailwind.config.js`. Components:
`client/components/ui.js`. The orb: `client/components/Orb.js`.

### Rules
- **Colour.** Use the semantic tokens: `bg`, `surface-1/2/3`, `ink / ink-2 / ink-3`, `line /
  line-strong`, `success / warning / danger / info`, and the one accent `lumen-*` (saffron by default;
  people can pick another accent and festival themes take it over). No new hex colours in components,
  no purple-blue gradients, no per-feature colour schemes. Text on `lumen-500` is `text-stone-950`.
- **Type.** Geist Sans + Geist Mono, with Noto Sans Bengali / Devanagari as fallbacks. Two families
  only. Large headings tight (`tracking-[-0.025em]` or the `display` sizes); numbers use `.tabular`.
  Replies are capped near 72ch.
- **Icons.** Lucide only, `aria-hidden`, 16–18 px in toolbars. No emoji as icons (emoji that are user
  content, reactions or personas are fine). Icon-only buttons get a visible tooltip and an aria-label
  (`IconButton`).
- **Shape and depth.** Radii from the scale only (`rounded-md/lg/xl/2xl`, `rounded-full` for pills).
  Shadows `xs`–`lg` from the config, soft and warm; borders do most of the work. Glass and glow are for
  one or two special places (sticky headers, the primary CTA), never everywhere.
- **Layout.** Left-align content; centre only empty states and single-focus screens. Spacing on the
  4 px grid. Test at 360, 768 and 1440 px, light and dark. Touch targets ≥ 40 px on phones.
- **Motion.** Durations `fast` 120 ms / `base` 200 ms / `slow` 320 ms, easing `out` or `spring`.
  Everything decorative must stop under reduced motion (`prefers-reduced-motion`, the app's own
  `.reduce-motion`, and low-data mode `html.low-data`): use `useCalmMotion()` or CSS guards.
- **States.** Every list has an empty state (`EmptyState`) and a loading skeleton (`.skeleton`); errors
  say what happened and what to do next, in plain words. Full-page states use `StateScreen`
  (404 `app/not-found.js`, `app/error.js`, maintenance, offline strip).
- **Media.** Free sources only. Ask before downloading any video; quote any paid generation cost
  first; never play video behind messages.
- **Accessibility.** WCAG AA contrast in both themes, visible focus (`shadow-ring`), labels on every
  control, live regions for streaming replies. Keep accessible names stable: the Playwright specs
  find controls by role + name.
- **Copy.** Short, warm, specific. No lorem ipsum, no exclamation-mark hype, no fake social proof.

### Patterns worth reusing
- Hover-only actions: `[@media(hover:hover)]:opacity-0 … group-hover/msg:opacity-100`, always visible
  on touch and for the latest reply.
- Menus: Radix via `Dropdown` in `ui.js` (scrolls inside the viewport). Dialogs: `Modal`.
- Spotlight cards: `Card spotlight` or `.spotlight` + `useSpotlight()`. Magnetic CTA: `useMagnetic()`.
- Settings and admin panels: native controls inside `.settings-body` / `.admin-body` pick up the
  token styles from `globals.css` (checkboxes render as switches).
- Delight (`lib/delight.js`): `confetti()` and opt-in `playSound()`; both respect calm motion.
