# TVET Track design

Recorded from the live Bolpatra theme (`src/theme-bolpatra.css`, over the tokens in `src/index.css`). Code uses tokens, never hand-typed colours. The shared pieces live in `src/components/ui/kit.jsx` with styles in `src/ui-kit.css` (classes prefixed `k-`). To see them all: `demo/style-guide.html` on the dev server.

## Colour roles
| Role | Token | Value |
| --- | --- | --- |
| Page | `--bg` | #f4f7fb |
| Panel | `--surface` | #ffffff |
| Border | `--border`, `--border2` | #d9e2ef, #c4d1e4 |
| Text | `--text`, `--text2`, `--text3` | #14284b, #3e5073, #667a99 |
| Primary | `--primary`, `--primary-dark`, `--primary-light` | #1d4fb8, #153b8c, #e6eefb |
| Ready | `--success`, `--success-light` | #1a7f4b, #e3f4ea |
| Expiring | `--warning`, `--warning-light` | #a86200, #fdf0d9 |
| Missing, Expired | `--error`, `--error-light` | #c0392b, #fbe9e6 |

One accent (blue). Colour carries status only, and always with an icon and a word.

## Status words
Ready, Missing, Expiring, Expired, Draft, Approved, Not needed: `StatusChip` in `kit.jsx` (`STATUS`). "Expiring" means ends within 60 days; `statusFromDates` computes it.

## Type
Inter with Noto Sans Devanagari. Sizes 12 (meta), 13 (body), 14 (card), 15 (panel title), 18, 24 (page title). Weights 400, 500, 600, 700. Numbers in columns use tabular figures.

## Spacing, radius, depth
Steps of 4: 4, 8, 12, 16, 24, 32. Radius 8 (inputs, buttons), 10 (panels), 12 and 14 (dialogs). Shadows: `--shadow` (panel), `--lift` (hover), `--shadow-lg` (menus, dialogs).

## Page layout
1. `PageHeader`: title, one primary action, the rest in `MoreMenu`.
2. `Toolbar`: search, filter chips, layout toggle.
3. Content inside `Panel`s.
4. Multi-step flows: `Stepper` on top, Back and Continue at the bottom.

## Rules
- Interface text is English. Where the printed document is Nepali, Nepali is the main label and English sits under it.
- Nepali inputs use `NepaliInput`.
- Targets at least 32px high, visible focus ring, no information by colour alone.
- Check at 1024, 1280 and 1440px.
