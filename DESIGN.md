# Księgowy Vibe Design System (Aurora Solid)

This file is the single source of truth for the Księgowy Vibe interface. It covers both product modes, business and personal (household), on desktop and on mobile.

| Source | Role |
| --- | --- |
| Claude Design project "Ksiegowy Vibe redesign" (exported 2026-11-07): pages Design System, Platform, Platform Mobile, Household, Household Mobile, Logo, Redesign | Visual intent: 40 numbered artboards plus the system, logo and history pages |
| `docs/specs/aurora-solid-tokens.md` | Canonical token values, including the contrast corrections F1 to F9 |
| `apps/web/src/app/globals.css` | Shipped tokens. Where it differs from the design, **the shipped value wins** |
| `docs/specs/mobile-first-remediation.md` | Mobile interaction contract and data state contract |
| `docs/specs/household-frontend.md`, `docs/household-mode.md` | Shipped personal-mode behavior, import limits, formatting |
| `docs/redesign/*.html` | Earlier static exports. These cover artboards 01 to 37 only; 38 to 40 exist only in the Claude Design project |

Conventions used in this file:

- **Delta** marks a place where the design differs from what ships. The shipped, accessible value is the one documented.
- **Unknown** marks a value that neither the design nor the repository defines. Do not fill it in by guessing.
- `ink X` means the foreground color at opacity X: `rgba(236,238,247,X)` on dark, `rgba(20,23,49,X)` on light.

---

## 1. Principles and structural rules

1. **Clearance state is the primary object.** On every business screen, the first thing the user sees is the state of a document in KSeF: accepted, in clearance, rejected or offline24. In personal mode the equivalent is "safe to spend": the money the household can still use this month.
2. **Solid, not glass.** The redesign history explored three directions: 1a Aurora Glass, 1b Daylight and 1c Deep Field. Aurora Solid was chosen as "the 1a look, 1c speed". Performance rules from the Design System page:
   - **Never** `backdrop-filter`, never blur.
   - **Limit** shadows to one per frame: dark `0 30px 90px rgba(0,0,0,0.6)`, light `0 24px 64px rgba(20,23,49,0.14)`. Dialogs that render inside the frame get no shadow of their own.
   - **Always** use opaque fills on anything that scrolls. Animate only `opacity` and `transform`.
3. **Depth comes from the surface ladder, not from shadows.** The ladder runs canvas, chrome, card (panel), inset (raised). A child surface sits one step above its parent.
4. **State color is a tint, never a block.** Show a state with a 14–16% tinted fill, a 28–34% border and full-strength text, or with a 3px rail. Never use a large filled block of state color.
5. **Every amount uses tabular numerals** (`tabular-nums`), in tables, KPIs, rails and charts.
6. **The advisor is a layer, not a chat window.**
   - It appears in a fixed set of ways: a strip above a table, inside the preflight rail, as an explanation on a number, as a proposed match, or as a panel summoned with ⌘J.
   - Each view shows at most one strip, and the user can dismiss it.
   - **The advisor never acts on its own.**
   - Answers say "not tax advice".
7. **The modes never mix.** Personal mode uses green across the whole primary family (decided; see section 3.3), and business figures never appear in it. Each mode has its own shell (`DashboardShell`, `HouseholdShell`) and its own data.
8. **Secure by default and least surprise.** These rules are shared with the security auditor:
   - The KSeF production environment always reads as a high-attention tone.
   - Tokens are shown masked ("STORED ENCRYPTED, AES-256").
   - Destructive actions use an in-app dialog, never `window.confirm`.
   - Private goals that the backend omits render the generic error, so their existence is not leaked.
   - Advisor output never claims certainty it does not have; certainty chips are mandatory.
9. **Every data-driven component has loading, empty, filtered-empty, error and success states** (section 7.9).

```mermaid
flowchart TB
    Canvas["Canvas: gradient #0D1024 to #080A14 (light #ECEEF8 to #E4E8F4)"] --> Chrome["Chrome: header and rail, #0A0C18 (light #F4F6FC)"]
    Chrome --> Panel["Card / panel: #10132A (light #FFFFFF)"]
    Panel --> Raised["Inset / raised: #171B36 (light #F0F2FA)"]
    Panel --> Muted["Table header / muted: #0D1024 (light #F5F7FD)"]
    Raised -.-> Rule["One frame shadow only; every other edge is a 1px hairline"]
```

---

## 2. Brand and logo usage

**Geometry.** The mark is built from rising bars, a sweeping arrow and a cleared checkmark badge. The badge is cut out with a mask gap. There is no blur and no shadow. Bars have `rx 4`.

**Lockups.**

| Lockup | Use | Minimum width |
| --- | --- | --- |
| Stacked (mark above the wordmark) | Sign-in, marketing panel | 120px |
| Horizontal | The 60px chrome bar | 160px |
| Mark only | App tile, favicon, small slots | 20px |

- Designed mark sizes are 96, 48, 28 and 20px. Below 48px, drop the "ghost plates".
- Clear space equals the width of the shortest bar, on all sides.

**Wordmark.** The wordmark is live Sora text, not outlined paths.

- "Księgowy" is weight 700 with the brand gradient.
- "Vibe" is weight 300 in muted ink: `rgba(236,238,247,0.62)` on dark, `rgba(20,24,48,0.5)` on light.
- The light presentation background is `#f4f5fa`.

**Gradients.**

| Context | Gradient |
| --- | --- |
| Dark | `#A78BFA → #5EB8F0` |
| Light | `#7C4DF5 → #2E86C8` |
| Personal mode, both themes (Logo page) | Same geometry with the green ramp `#3FBF8C → #86E0B4`. **Decided: the personal-mode mark is green.** |

**App tile.**

- Inset tile: `linear-gradient(150deg,#171b36,#0d1024)`, radius 18, 76px.
- Alternative: a gradient tile with a single-color knockout mark.

**Rules.**

- Never place the wordmark on an image. Put the mark on a solid tile instead.
- Never recolor the checkmark separately. It follows the mode accent.
- The household desktop mocks still draw a violet chrome mark (`#a78bfa → #5eb8f0`). **They are superseded:** in personal mode the mark is green in both themes. See D2.
- The personal mark ramp (`#3FBF8C → #86E0B4`, from the Logo page) is a logo asset color. It is separate from the personal `--brand-gradient` token in section 3.3, which drives progress bars and the live wordmark.
- The wordmark in personal mode uses `--brand-gradient`, so it turns green with the rest of the accent family.

**Shipped assets.** In `apps/web/src/components/brand/assets/`:

- Present: `horizontal-dark.svg`, `horizontal-light.svg`, `lockup-dark.svg`, `lockup-light.svg`, `mark.svg`, `logo.png`.
- `BrandImage.tsx` renders `horizontal` or `lockup`, switches with the theme through the `ksiegowy-theme-change` event, and defaults to 168px wide.
- Missing compared with the design file list: `ksiegowy-vibe-mark-light.svg`. Gap G1.
- **Required:** a green personal mark set: mark, horizontal and lockup, each in dark and light. Until it exists, personal mode shows the violet mark, which contradicts the decision. Gap G1.
- The shipped mark paints its bars `#7AA7F2 → #B39CFB` and its arrow `#8FB6F7 → #C0AEFF`. That is the primary-gradient family, not the brand gradient `#A78BFA → #5EB8F0`. Delta D3.

---

## 3. Color tokens

The tokens live in `apps/web/src/app/globals.css`. They are selected by two attributes:

- `data-theme`: `light` or `dark`. Light is the default; the choice is stored in `localStorage` under `ksiegowy-theme`.
- `data-mode='personal'`: rendered by `app/household/layout.tsx` and selected with `html:has(...)`, so it follows the route through client-side navigation. Every other route uses the business accent. It is not on `<html>`, and the `active_mode` cookie does not select tokens.

```mermaid
flowchart LR
    Route["/household segment layout"] --> Mode["data-mode='personal' marker"]
    Storage["localStorage ksiegowy-theme (bootstrap script)"] --> Theme["data-theme attribute"]
    Mode --> Root
    Theme --> Root
    Root[":root: light, business, violet primary family"] --> Dark["html[data-theme='dark']: dark, business, violet primary family"]
    Root --> PersonalLight["html:has([data-mode='personal']): light, whole primary family green (#0F6B45)"]
    Dark --> PersonalDark["html[data-theme='dark']:has([data-mode='personal']): dark, whole primary family green (#58CF9A)"]
    PersonalLight --> Overridden["Overridden: primary, primary-strong, primary-gradient, brand-gradient, primary-ink, primary-soft, primary-soft-ink, nav-active, nav-active-border"]
    PersonalDark --> Overridden
    Overridden -.-> Untouched["Untouched: surfaces, ink ladder, borders, state tokens"]
```

### 3.1 Surfaces and lines

| Role | CSS variable | Dark | Light |
| --- | --- | --- | --- |
| Canvas (gradient, frame background) | `--canvas` | `linear-gradient(155deg,#0D1024,#080A14 45%,#0F1226)` | `linear-gradient(155deg,#ECEEF8,#E4E8F4 45%,#E9ECF7)` |
| Canvas base (solid) | `--canvas-base` | `#0D1024` | from tokens spec |
| Page background | `--background` | `#080A14` | `#E4E8F4` |
| Chrome (header, rail, mobile bottom navigation) | `--chrome` | `#0A0C18` | `#F4F6FC` |
| Card / panel | `--surface-panel`, `--surface` | `#10132A` | `#FFFFFF` |
| Inset / raised (fields, KPI cells, rail widgets) | `--surface-raised` | `#171B36` | `#F0F2FA` |
| Muted (table header) | `--surface-muted` | `#0D1024` | `#F5F7FD` |
| Table row hover | `--surface-row-hover` | `#131734` | `#F6F8FD` |
| Hairline border (decorative) | `--outline` / `--border` | ink 0.10 | ink 0.10 equivalent |
| Strong border | `--border-strong` | ink 0.14 | as spec |
| Control border (fields, at least 3:1) | `--border-control` | `#6B7398` | `#7F86A2` |
| Skeleton | `--skeleton` | ink 0.08 | ink 0.08 |
| Modal scrim | `--scrim` | `rgba(8,10,20,0.72)` | `rgba(20,23,49,0.72)` |

### 3.2 Ink ladder

| Role | Variable | Dark | Light | Contrast fix |
| --- | --- | --- | --- | --- |
| Primary text | `--foreground` | `#ECEEF7` | `#141731` | |
| Secondary text | `--foreground-secondary` | ink 0.72 | ink 0.72 | |
| Muted text, captions | `--muted` | ink 0.60 | ink 0.64 | F1: the design uses 0.45 or 0.55 |
| Disabled text | `--foreground-disabled` | ink 0.45 | ink 0.55 | F4: design 0.35; F9 on light |
| Draft chip ink | `--draft-ink` | ink 0.60 | ink 0.70 | F2, F7 |
| Read-only field text | uses `--muted` | 0.60 | 0.64 | F3: design 0.45 |

### 3.3 Primary (accent) family, per mode

| Variable | Business, dark | Business, light | Personal, dark | Personal, light |
| --- | --- | --- | --- | --- |
| `--primary` (links, focus, active label) | `#A78BFA` | `#6D3AE0` | `#58CF9A` | `#0F6B45` |
| `--primary-strong` | `#C4B1FD` | `#5A2BC4` | `#7FE0B5` | `#0B5636` |
| `--primary-gradient` (primary button) | `#B39CFB → #7AA7F2` | `#7C4DF5 → #4468DE` (F8) | `#58CF9A → #5EB8F0` | `#1B7F57 → #2A70B0` (G17 resolved) |
| `--brand-gradient` (progress, wordmark) | `#A78BFA → #5EB8F0` | `#7C4DF5 → #2E86C8` | `#58CF9A → #5EB8F0` | `#1B7F57 → #2A70B0` |
| `--primary-ink` (text on primary) | `#0C0D1C` | `#FFFFFF` | `#0C0D1C` | `#FFFFFF` |
| `--primary-soft` | primary at 0.14 | primary at 0.14 | `rgba(88,207,154,0.14)` | `rgba(15,107,69,0.14)` |
| `--primary-soft-ink` | `#A78BFA` | `#6D3AE0` | `#58CF9A` | `#0F6B45` |
| `--primary-border` | `rgba(167,139,250,0.34)` | `#D3C4F6` | `rgba(88,207,154,0.34)` | `#BCE0CF` (G19 resolved) |
| `--nav-active` | `rgba(167,139,250,0.24) → rgba(94,184,240,0.12)` | `rgba(109,58,224,0.16) → rgba(46,134,200,0.09)` | `rgba(88,207,154,0.2) → rgba(94,184,240,0.1)` | `rgba(15,107,69,0.16) → rgba(46,134,200,0.09)` |
| `--nav-active-border` | 0.34 | `rgba(109,58,224,0.30)` | `rgba(88,207,154,0.32)` | `rgba(15,107,69,0.30)` |

**Decision (resolves D1): personal mode is green across the whole primary family.** In personal mode, every element that consumes the primary family renders green. That includes:

- primary buttons
- links and ghost buttons
- focus rings
- the active rail item and mobile active label
- the centered mobile "+" / `Dodaj płatność` action
- the advisor tip rail (`border-l-primary`)
- progress fills
- the wordmark gradient
- the logo mark

This matches the shipped CSS. Where the household mocks draw violet on these elements (primary gradient `#B39CFB → #7AA7F2`, advisor rail `#A78BFA`, the 52px "+"), the mocks are superseded. The surfaces, ink ladder, borders and state tokens do not change between modes.

### 3.4 Secondary and buttons

| Variable | Dark | Light |
| --- | --- | --- |
| `--secondary-surface` | `rgba(236,238,247,0.06)` | `rgba(20,23,49,0.05)` |
| `--secondary-ink` | `#ECEEF7` | `#141731` |
| `--button-secondary-border` | in globals.css | in globals.css |
| `--button-disabled`, `--button-disabled-border` | in globals.css | in globals.css |
| `--danger-fill`, `--danger-border` | in globals.css | in globals.css |

### 3.5 State colors

The shipped fills are **opaque hexes**. They give the same visual tint as the design's rgba tints, but stay correct on any surface. This is delta D4.

| State | Design (dark) | Fill dark / light | Ink dark / light | Border dark / light |
| --- | --- | --- | --- | --- |
| Success: accepted, paid, on track | `#58CF9A` at 16% | `#1A2D3A` / `#DDEAE5` | `#58CF9A` / `#0F6B45` | `#264B4C` / `#B7D3C7` |
| Warning: in clearance, due, near limit, KSeF TEST | `#F5BE5A` at 16% | `#302B31` / `#EFE7DB` | `#F5BE5A` / `#8A5300` | `#554638` / `#DCCBB3` |
| Error: rejected, over budget, KSeF production | `#F07A6A` at 16% | `#342334` / `#F3DCD9` | `#F07A6A` / `#B32410` | `#58343E` / `#E7B9B3` |
| Neutral status: offline24, info | `rgba(143,150,192,0.16)` with `#B6BCE0` | `#242842` / `#E1E2E9` | `#B6BCE0` / `#454C73` | none |
| Draft | ink 0.08 with ink 0.55 | `#22253A` / `#ECECEF` | ink 0.60 / ink 0.70 | none |

**Delta D5: KSeF production tone.** The design's "KSeF PROD" chip is green. The shipped chip uses the **error** tone, labelled `PRODUKCJA`, so that real-money actions are never shown as "safe". This follows `mobile-first-remediation.md`. Do not map production to success.

### 3.6 Colors used in mocks with no token (gap G2)

| Usage in design | Value | Shipped substitute |
| --- | --- | --- |
| Chart bar "Money out" (artboard 20) | `#6F8FF0` | `bg-foreground/20` |
| Chart bar "Money in" | `#58CF9A` | `bg-primary` |
| Past-period chart bars | `#3a3f66` | none |
| Investing value bars | `#2c3157 → #1d2140` | none |
| Forecast hatch | `#2a2f52` / `#232848` | none |
| NEW import chip | `#8CC9F5` on `rgba(94,184,240,0.16)` | none (use `primary` tone) |
| Envelope progress | `#7AA7F2 → #B39CFB` | `--brand-gradient` |
| Account swatches | `#23503f` (savings), `#4a3f66` (credit) | none |
| Avatar | `linear-gradient(140deg,#3a3f66,#22263f)` | none |
| Mobile sheet ground and sheet | `#08090f`, `#0D1024` | `--scrim`, `--surface-muted` |

Light-theme values for these do not exist. They are unknown.

### 3.7 Contrast notes

- Fixes F1 to F9 are recorded in `docs/specs/aurora-solid-tokens.md`, with measured ratios. Use only the shipped values listed above.
- The canvas-to-card luminance step on dark (1.029) is accepted. Card edges get a hairline.
- Hairlines under 3:1 are decorative. Any boundary that identifies a control uses `--border-control`, which is at least 3:1.
- Text on `--primary-gradient` uses `--primary-ink`. The light gradient's dark stop was moved to `#4468DE` (F8) so that white text passes.
- Muted text at 0.45 (as drawn in the design) fails WCAG AA. Never reintroduce it.

### 3.8 Green accent compared with success semantics (personal mode)

In personal mode the accent is green, and green also means success, income and "on track". The rules below keep those two meanings apart.

1. **Green is never the only signal for positive, income or success.**
   - Every income amount carries a `+` sign. Every expense carries a minus sign (the `-` that `Intl` `pl-PL` outputs).
   - Every success state carries a text label (chip text such as "Przyjęta" or "Na dobrej drodze") or an icon with an accessible name.
   - Charts label their series in a legend and in text, not only by bar color.
2. **The success tone must stay distinguishable from the accent.** A success chip must never look like an accent chip or a primary button.
   - Success must use a separate token, with a different lightness or hue from `--primary`.
   - Do not reuse `--primary` or `--primary-soft` to mean "success", and do not reuse `--success-ink` as an accent.
3. **Resolved (gap G18).** Personal mode overrides the success tokens with a lime-green, distinct from the emerald accent:

   | Token | Light | Dark |
   | --- | --- | --- |
   | `--primary` (accent) | `#0F6B45` | `#58CF9A` |
   | `--success-ink` (personal) | `#3D6B0A` | `#A3D977` |
   | `--success` fill (personal) | `#E4EADD` | `#252F35` |
   | `--success-border` (personal) | `#C5D3B6` | `#3C4E41` |

   Business mode keeps its original success tokens (`#0F6B45` / `#58CF9A`), which already differ from its violet accent. Rule 1 (sign, icon or label) still applies, because lime and emerald remain close for color-blind users.
4. **Text on green buttons and green text on surfaces must meet WCAG AA.** That means at least 4.5:1 for button text and body text, and at least 3:1 for large text and non-text boundaries.

**Measured contrast of shipped personal tokens** (WCAG 2.1 relative luminance, computed from `globals.css` values):

| Pair | Ratio | AA result |
| --- | --- | --- |
| Light: white text on `--primary` `#0F6B45` (`primaryQuiet` button, mobile `Dodaj płatność`) | 6.54:1 | Pass |
| Light: white text on gradient start `#1B7F57` (`primary` button) | 4.98:1 | Pass |
| Light: white text on gradient end `#2A70B0` | 5.19:1 | Pass |
| Light: `#0F6B45` text on card `#FFFFFF` | 6.54:1 | Pass |
| Light: `#0F6B45` text on inset `#F0F2FA` | 5.85:1 | Pass |
| Light: `#0F6B45` text on chrome `#F4F6FC` | 6.06:1 | Pass |
| Light: `#0F6B45` text on background `#E4E8F4` | 5.34:1 | Pass |
| Light: `#0F6B45` text on `--primary-soft` over white | 5.29:1 | Pass |
| Light: `--primary-strong` `#0B5636` on white | 8.76:1 | Pass |
| Dark: `#0C0D1C` text on gradient start `#58CF9A` | 9.91:1 | Pass |
| Dark: `#0C0D1C` text on gradient end `#5EB8F0` | 8.80:1 | Pass |
| Dark: `#58CF9A` text on card `#10132A` | 9.41:1 | Pass |
| Dark: `#58CF9A` text on inset `#171B36` | 8.67:1 | Pass |
| Dark: `#58CF9A` text on chrome `#0A0C18` | 10.02:1 | Pass |
| Dark: `#58CF9A` text on background `#080A14` | 10.16:1 | Pass |
| Dark: `#58CF9A` text on `--primary-soft` over the card | 7.30:1 | Pass |
| Dark: `--primary-strong` `#7FE0B5` on card | 11.52:1 | Pass |
| Light: `--success-ink` `#3D6B0A` on card / inset / chrome / background | 6.35 / 5.68 / 5.88 / 5.19:1 | Pass |
| Light: `#3D6B0A` on `--success` `#E4EADD` | 5.18:1 | Pass |
| Dark: `--success-ink` `#A3D977` on card / inset / chrome / background | 11.10 / 10.23 / 11.82 / 11.98:1 | Pass |
| Dark: `#A3D977` on `--success` `#252F35` | 8.30:1 | Pass |
| Reference, business light: white on `#7C4DF5` / `#4468DE` | 4.96:1 / 4.91:1 | Pass |

**Resolved (gap G17).** The light personal `--primary-gradient` and `--brand-gradient` use `#1B7F57 → #2A70B0`; both stops clear 4.5:1 with white text.

---

## 4. Typography

**Families**

- Sora, weights 300 to 700, for interface text.
- IBM Plex Mono, weights 400 to 600, for references, eyebrows, chips, codes and numeric metadata.

Both load through `next/font` with the **latin-ext** subset, which Polish diacritics require. Their CSS variables are `--font-sora` and `--font-ibm-plex-mono`, mapped to `font-sans` and `font-mono`.

| Token | Family | Size / weight / tracking | Line height | Example |
| --- | --- | --- | --- | --- |
| Display | Sora | 46 / 600 / -0.035em | 1.06 | Sign-in headline |
| Hero amount | Sora | 34 / 600 / -0.03em | 1.08 | "Gross 262,79", mobile safe to spend |
| Page title | Sora | 25 / 600 / -0.02em | 1.3 | "Operations panel" |
| Section title | Sora | 24 / 600 | 1.3 | |
| KPI value | Sora | 27 / 600 / -0.03em | 1.08 | MetricCard |
| Rail figure | Sora | 20 / 600 / -0.02em | 1.3 | JPK countdown |
| Card title | Sora | 14 / 600 | 1.45 | |
| Navigation item | Sora | 14 | | |
| Body | Sora | 13.5 / 400 | 1.55 | |
| Table row | Sora | 13 / 400 | 1.45 | |
| Label | Sora | 12.5 | | Field label |
| Caption | Sora | 12, muted | 1.45 | |
| Mono hero | Plex Mono | 30 / 500 | | "KOR 3/5/2026" |
| Mono body | Plex Mono | 14 / 400 | | KSeF reference number |
| Mono row | Plex Mono | 12 | | |
| Mono meta | Plex Mono | 11 / caps / 0.10em | | "CODE 21015 · NIP CHECKSUM" |
| Eyebrow | Plex Mono | 10 to 11 / caps / 0.14 to 0.18em | | "SAFE TO SPEND" |
| Chip | Plex Mono | 10 / caps / 0.08em | | Status chip |
| Mobile navigation label | Sora | 11.5 | | Bottom navigation |

**Numerics**

- Amounts always use `tabular-nums`.
- Hero amounts use tracking -0.03em.
- Negative values carry a minus sign and the error ink. Color is never the only signal.
- Form fields render at **16px** on mobile so iOS does not zoom.

**Delta D6: hero sizes.** The shipped `SafeToSpendCard` value is 28px. The design draws it at 30px on desktop and 34px on mobile. The `MetricCard` label uses Sora caps at 0.18em, where the design uses a Mono eyebrow.

---

## 5. Spacing, radius, elevation and motion

### 5.1 Spacing scale (design)

| px | Use |
| --- | --- |
| 8 | Chip padding, minimum gap between interactive elements |
| 10 | List gap |
| 13 | Inset padding, row padding |
| 16 | Grid gap, mobile side margin minimum |
| 18 | Card padding, table gutter, mobile frame content padding |
| 22 / 26 | Main area padding `22px 26px 26px` (desktop) |
| 26 | Page gutter (desktop) |

### 5.2 Radius

| Token | Variable | Value | Use |
| --- | --- | --- | --- |
| Chip | `--radius-chip` / `rounded-chip` | 6px | Chips, tags |
| Control | `--radius-control` / `rounded-control` | 9px | Buttons, fields, segmented controls |
| Inset | `--radius-inset` / `rounded-inset` | 12px | Rail widgets, banners, inset blocks |
| Card | `--radius-card` / `rounded-card` | 16px | Cards, panels, KPI cells |
| Frame | `--radius-frame` / `rounded-frame` | 20px | Desktop app frame |
| Mobile frame (mock only) | | 34px | Device frame in mocks |
| Bottom sheet | | `26px 26px 0 0` | Mobile sheets (no token, gap G3) |
| App tile | | 18px | Logo tile |

**Delta D7: radius snapping.** The design uses 5, 8, 10, 11, 13 and 14px radii. These snap to 6 (from 5), 9 (from 8 and 10), 12 (from 11) and 16 (from 14). The mobile mocks use 11, 12 and 13px on fields and buttons, and these snap the same way. A radius of 13 has no snapping rule in the tokens spec; treat it as 12, and note that this is unconfirmed.

### 5.3 Elevation

- There is one shadow: `--shadow-frame`, on the desktop frame (`lg:shadow-frame`).
- Everything else separates with a 1px `--outline` hairline plus the surface ladder.
- Dialogs inside the frame get no shadow. They sit on `--scrim`.
- Tables have no shadows.

### 5.4 Motion

- Transition only `opacity` and `transform`. The `Button` and `Input` atoms use `transition` with `duration-200`.
- Purposeful micro-interactions come from `mobile-first-remediation.md`:
  - **wobble**: a horizontal shake on a failed submit or sign-in
  - **pop**: a scale pulse on a successful save
- Under `prefers-reduced-motion`, both become an instant state change. This is wired in `globals.css`.
- **indeterminate**: `--animate-indeterminate` (1.4s ease-in-out, infinite) slides a 40% `--brand-gradient` fill across a `bg-skeleton` track. It animates `transform` only and is applied with `motion-safe:`, so the fill stays still under reduced motion. Used by the statement import while it reads a file.
- Durations, easings and distances for wobble, pop, the sheet and the drawer: **unknown**. Neither the design nor the repository defines them (gap G4).

---

## 6. Layout and responsive behavior

### 6.1 Desktop frame (at least 1024px)

| Element | Value |
| --- | --- |
| Outer padding | 24px (`lg:p-6`), maximum width 1600px |
| Frame | `rounded-frame`, `border-outline`, `shadow-frame` |
| Chrome bar (header) | 60px design height |
| Header slots | `[data-app-header-brand]`, `company`, `ksef`, `mode`, `theme-session` |
| Rail | 226px, `bg-chrome`, padding `18px 14px`, item gap 2px, widget gap 22px. Widgets sit at the bottom (`mt-auto`) |
| Main | Padding `22px 26px 26px`, scrolls independently |
| Advisor docked panel (business, at least 1280px) | 400px third column |
| Detail drawer (design) | 372px |
| Split view (design) | 300px list column |
| Invoice focus layout | Hides the rail (`data-invoice-focus-layout`) |
| Table row height | 44px |

The header becomes a flex row at 1024px and above. Below that it uses a grid.

**Decision (resolves G5): the mode switch sits immediately after the logo.** Header order, left to right:

1. brand (`data-app-header-brand`)
2. mode switch (`data-app-header-mode`)
3. company or household picker (`data-app-header-company`)
4. KSeF environment chip, business only (`data-app-header-ksef`)
5. search and advisor
6. theme and session (`data-app-header-theme-session`)

On mobile, the switch stays in the header next to the title, as in artboard 26. The comment in `globals.css` that asks for confirmation is now answered. Updating that comment and the grid order is implementation work outside this file.

### 6.2 Mobile (below 1024px)

```mermaid
flowchart TB
    Status["Safe-area top"] --> Header["Header: title, Firma/Dom switch, picker"]
    Header --> Content["Content, padding 16px (p-4), 24px at 640px and up; bottom padding clears the navigation"]
    Content --> Nav["Bottom navigation, 5 slots, centered primary action, plus env(safe-area-inset-bottom)"]
```

| Rule | Value |
| --- | --- |
| Side margin | At least 16px. Shipped `p-4`; the design draws 18px, which is compatible |
| Touch target | At least 44×44px. Preferred control height 48px; compact 44px |
| Gap between interactive elements | At least 8px |
| Field font | 16px |
| Bottom navigation | 90px plus `env(safe-area-inset-bottom)`, 5 slots, centered 52px primary control, labels 11.5px |
| Tested widths | 320, 360, 390 and 430px |
| List and detail | Stacked below 1024px. Drawers become full pages or bottom sheets |
| Forms | One column below 640px. Use `inputMode="decimal"` for amounts |
| Primary call to action | Bottom 30% of the screen: the sticky footer or the navigation center slot |
| Sticky action bar | `sticky bottom-0 z-10 bg-background border-t` inside the household scroller (`#household-content`). The scroller has **no bottom padding**: the gap after the content is an `::after` spacer, so a sticky bar sits flush with the scroller's bottom edge instead of floating above it. On phone a bar keeps one hint line and one row of actions, at most 128px at 390 × 844 |

**Business mobile navigation**

- Design (artboard 14): Overview / Invoices / "+" (52px gradient, radius 16) / Scan / More.
- Shipped: Start / Zakupy / centered AI advisor trigger (`AdvisorTrigger`) / Sprzedaż / Więcej. Więcej is a dialog sheet with Kontrahenci, Raporty & JPK and Ustawienia, and a focus trap.
- The bar uses padding `12px 18px 24px`; the design specifies 26px at the bottom.
- **Delta D8.**

**Household mobile navigation**

- Design (artboard 26): Home / Ledger / "+" (violet gradient) / Goals / More.
- Shipped: Start / Wpływy i wydatki / centered labelled `Dodaj płatność` (`bg-primary`, `rounded-inset`, at least 64px tall) / Cele / Więcej.
- The shipped household bar is a floating `rounded-inset` card with `p-2` and a `1rem + safe-area` bottom inset. It is not the 90px edge-docked bar used in business mode.
- **Delta D9.** Align it to the 90px chrome bar, so both modes share one shape.

### 6.3 Breakpoints

These are the Tailwind defaults: `sm` 640px (one-column forms end), `lg` 1024px (frame, rail and header flex begin), `xl` 1280px (docked advisor). The design artboards are 1280px desktop and 390×844 mobile. Tablet artboards are **unknown**: none are designed (gap G6).

---

## 7. Component catalog

File paths are relative to `apps/web/src/components/`.

### 7.1 Buttons (`atoms/Button.tsx`)

| Variant | Design | Shipped classes |
| --- | --- | --- |
| `primary` | Gradient `#B39CFB → #7AA7F2`, ink `#0C0D1C` 600, padding 10×17, radius 10 | `bg-[image:var(--primary-gradient)] text-primary-ink rounded-control` |
| `primaryQuiet` | none (shipped extra) | Solid `bg-primary` |
| `secondary` | ink 0.06 fill, ink 0.12 border | `bg-secondary-surface text-secondary-ink`, hover `bg-surface-raised` |
| `ghost` | `#A78BFA` text with "→" | `text-primary`, hover `bg-secondary-surface` |
| `danger` | `rgba(240,122,106,0.12)` fill, 0.32 border, `#F07A6A` text | `bg-error text-error-ink` |
| Disabled | 0.04 fill, 0.08 border, 0.35 text | `bg-surface-raised border-outline text-foreground-disabled` (F4) |

**Sizes**

| Size | Design | Shipped |
| --- | --- | --- |
| `sm` | 32px | 44px, and 32px at 1024px and up |
| `md` | 40px | 44px, and 40px at 1024px and up |
| `lg` | 46px | 46px |

**States**

- Hover: `brightness-105` on filled variants.
- Focus: 2px outline with a 2px offset.
- Loading: `aria-busy`; the button is disabled.
- Disabled links: `aria-disabled`, `tabIndex -1`.

**Rules**

- When a primary action is unavailable, it stays visible and disabled, and a reason shows next to it. Examples: "RESOLVE THE BLOCKER TO CONTINUE" and "Choose a file to continue.".
- Use at most one primary button per view region.

### 7.2 Status chips and tags (`atoms/Badge.tsx`, `molecules/StatusChip.tsx`)

| Property | Design | Shipped |
| --- | --- | --- |
| Type | Mono 10 / caps / 0.08em | Same |
| Padding | 5×9 | `default`: `min-h-7 px-3` (touch-sized); `tag`: `px-2 py-1` |
| Radius | 6 | `rounded-chip` (6px) |
| Tones | | `draft`, `offline24`, `primary`, `success`, `warning`, `danger` |

Design chip vocabulary, by domain:

| Domain | Chips | Tone |
| --- | --- | --- |
| Business clearance | ACCEPTED | success |
| | IN CLEARANCE | warning |
| | REJECTED | danger |
| | offline24 | offline24 |
| | DRAFT | draft |
| | PAID | success |
| | UNPAID | warning |
| Environment | KSeF TEST | warning |
| | KSeF PROD, shipped as `PRODUKCJA` | danger (D5) |
| Advisor certainty | HIGH CONFIDENCE | success |
| | MEDIUM CONFIDENCE | warning |
| Advisor suggestions | SUGGESTED, NEEDS CAT. | Not specified in the design |
| Household ledger tags | PICK ONE, NEW SUB, RULE, LINKED, MONTHLY, OVER, QUARTERLY | Mapped per tag, not specified in the design |
| Accounts | SHARED | success |
| | CREDIT | warning |
| | PRIVATE, CASH | raised surface with muted ink |
| Goals | ON TRACK | success |
| | BEHIND | warning |
| | OPEN, RING-FENCED | primary |
| Goal status (shipped) | Aktywny | success |
| | Wstrzymany | warning |
| | Ukończony | primary |
| | Archiwalny | draft |
| Import review | NEW | gap G2, `primary` tone |
| | RULE | primary |
| | MATCHES COMMITMENT | success |
| | ALREADY IN LEDGER | draft |
| Bank reconciliation | REF MATCH | success |
| | 98% | success |
| | PARTIAL | warning |
| | SUGGESTED | primary |
| | RULE | primary |

- Environment chips in the header have a 6px dot, a 12% fill, a 0.3 border and radius 8. Radius 8 snaps to 9.
- A chip never relies on color alone. Its text is the state, and goal chips add `aria-label` text such as "Status celu: …".

### 7.3 Fields (`atoms/Input.tsx`, `Select.tsx`, `Textarea.tsx`, `FloatingLabel*.tsx`, `molecules/FormField.tsx`)

| State | Design | Shipped |
| --- | --- | --- |
| Default | `#171B36` fill, ink 0.12 border, padding 11×13, radius 10, 13.5px | `h-12` (48px), `bg-surface-raised`, `border-outline-control`, `rounded-control`, 16px text (delta D10: border contrast and mobile font) |
| Focus | `#A78BFA` border | `focus:border-primary` plus a 2px `outline-primary` with a 2px offset |
| Invalid | Error 0.08 fill, 0.5 border, Mono 11 message in `#F07A6A` ("CHECKSUM FAILS · KSeF WILL REJECT (21015)") | `aria-invalid:border-error-ink`. The message is associated through `FormField` |
| Read-only | 0.03 fill, 0.07 border, 0.45 text | Muted text at 0.60 (F3) |
| Disabled | | `bg-surface-muted`, `border-outline`, `text-foreground-disabled` |
| Required | `#F07A6A` asterisk | Asterisk plus the native `required` attribute |

- Labels are 12.5px at 0.7 opacity. Every field has a visible label; a placeholder is never the label.
- Amount fields have a currency switch (PLN, EUR, USD) next to the amount.
- `lang="pl"` is set by default, and amount fields use `inputMode="decimal"`.

### 7.4 Navigation

**Rail item (`organisms/DashboardNavigation.tsx`)**

| State | Style |
| --- | --- |
| Active | `--nav-active` gradient with `--nav-active-border` |
| Hover | ink 0.05 |
| With count | Mono 11 in warning ink ("7 nowe") |
| Current page | `aria-current="page"` |

**Mode switch (`components/ModeSwitch.tsx`)**

- Segmented control labelled Firma / Dom, with `role="tablist"` and `aria-selected`. The active segment uses `--nav-active`.
- Choosing a mode writes the `active_mode` cookie and routes to `/dashboard` or `/household`. It is a navigation, not a live toggle.
- Design: the Personal segment is active with `rgba(88,207,154,0.18)` and a 0.34 border.

**Segmented control (`molecules/SegmentedControl.tsx`)**

- A `role="group"` row of `aria-pressed` buttons for a filter or a view switch, not a form field.
- Track: `rounded-control border-outline bg-surface-raised p-0.5`, scrolls horizontally when it overflows.
- Segment: `min-h-11` (32px from `lg`), `rounded-[7px] px-3.5`. Active uses `--nav-active` with `--nav-active-border`, like the rail.
- Used by `LedgerFilterBar` and the statement import review. `TransactionForm` keeps its own control because it colours each value differently.

**Pickers**

- `CompanySwitcher` and `HouseholdSwitcher` ("Household · Maciej & Anna ▾" in the design).

**Search and advisor**

- The design shows a search field ("Search payments, policies… ⌘K") and an Advisor ⌘J button with the violet gradient. Global ⌘K search is **not shipped** (gap G7).

**Bottom navigation**

- See section 6.2.

### 7.5 Banners and alerts (`molecules/Banner.tsx`, `ErrorState.tsx`)

| Variant | Design | Shipped |
| --- | --- | --- |
| Page banner (`fill`) | Tint 10%, border 28%, radius 12 | `bg-{tone}` with `border-{tone}-ink/30`, `rounded-inset` |
| Blocking alert (`accent`) | `#171B36` with a 3px left rail, radius 11 | `bg-surface-raised border-l-[3px] border-l-{tone}-ink`, `rounded-inset` |
| Advisor tip | 3px `#A78BFA` rail | `accent` with the `info` tone (`border-l-primary`) |

ARIA: `error` and `warning` banners default to `role="alert"`; `success` and `info` default to `role="status"`. `ErrorState` adds `aria-live="assertive"`.

**Icon.** `Banner` takes an opt-in `icon` (an `AppIcon`). It renders `aria-hidden` at 20px in the tone's ink colour (`info` uses `text-primary`), before the content in a `flex gap-3` row. The banner text must still say everything the icon does.

### 7.6 Data display

| Component | File | Spec |
| --- | --- | --- |
| KPI cell | `molecules/MetricCard.tsx` | Design: `#171B36`, radius 14 (snaps to 16), padding 16×18, 7px square status marker, value 27/600. Shipped: `Surface inset`, `p-5`, value 27px. The 7px marker is not shipped |
| Data table | `organisms/InvoicesTable.tsx`, `TransactionsTable.tsx`, `IncomingInvoicesTable.tsx` | Header `--surface-muted`, Mono 10 / 0.13em caps. Rows 44px, padding 12×18, top border ink 0.07, hover `--surface-row-hover`, no shadows. Footer "9 OF 134 · TOTAL GROSS" in Mono. Below 1024px, rows become stacked cards |
| Bulk selection bar | (in the invoices table) | "3 selected" plus actions (Send to KSeF, Download PDFs, Register payment, Delete drafts) and Clear. Row checkbox `aria-label="Include <name>"` |
| Clearance stepper | `molecules/ClearanceStepper.tsx` | 3px bars: done in success ink, pending ink 0.14. Steps Created / Sent / Accepted / Paid. On mobile they become dots |
| VAT breakdown | `molecules/VatBreakdownTable.tsx` | VAT by rate table |
| Safe to spend hero | `molecules/SafeToSpendCard.tsx` | Primary 0.30 border, Mono eyebrow in primary, value (D6). Negative values switch to error ink and border |
| Envelope progress | `molecules/EnvelopeProgressCard.tsx` | 6px bar (5px on mobile), track `--surface-raised`, fill `--brand-gradient`; over budget fills and labels in error ink. **Delta D11:** the design's amber near-limit state is not shipped |
| In/out chart | `molecules/InOutChart.tsx` | Six-month paired bars, 108px tall, Mono month labels, legend. Colors per section 3.6 |
| Net worth chart | `molecules/NetWorthChart.tsx` | 12 months |
| Account picker | `molecules/AccountPicker.tsx` | Listbox with `aria-activedescendant`, Arrow/Home/End, Enter/Space, Escape restores focus. Tags SHARED / CREDIT / PRIVATE / CASH from `accountBadge()`. Hint "↓↑ MOVE · ↵ PICK". Disabled when there are no accounts |
| Catalogue item picker | `molecules/CatalogueItemPicker.tsx` | Combobox, "3 of 24 · ↓↑ to move, ↵ to insert" |
| Page header | `molecules/PageHeader.tsx` | Eyebrow, 25px title, actions on the right (stacked on mobile) |
| Onboarding step rail | `organisms/OnboardingStepRail.tsx` | Steps Account / Company data / KSeF connection / Invite your accountant |

### 7.7 Overlays

| Overlay | Spec |
| --- | --- |
| Dialog | `atoms/NativeDialog.tsx`: native `<dialog>` with a `--scrim` backdrop and no shadow. Focus is trapped and returns to the trigger. Used for destructive confirmations such as goal archive and investment void. An opt-in `closeLabel` adds a 44px secondary × button beside the title, named by that label; the statement import category sheet uses it instead of a "Close" button |
| Detail drawer (desktop) | 372px, right side, inside the frame. Becomes a full page below 1024px. Not a shared component (gap G8) |
| Bottom sheet (mobile) | Radius `26px 26px 0 0`, `#0D1024` (maps to `--surface-muted`), top border `rgba(167,139,250,0.34)` (`--primary-border`), 40×4 handle, background content at opacity 0.35. Swipe down to dismiss is suggested; a visible close button is still required. Shipped as the business "Więcej" sheet |
| Advisor panel | `advisor/AdvisorWorkspace.tsx`: summoned with ⌘J. Docked at 400px on desktop at 1280px and up; a sheet on mobile |

### 7.8 Advisor components (`advisor/*`)

| Component | Spec |
| --- | --- |
| `AdvisorInsightStrip` | One per view, dismissible. Sits above a table |
| `AdvisorAnswerCard` | Structured card: short answer, up to three KPIs, a table with certainty chips, actions, and the footer "14 DOCUMENTS · 0.9 S" |
| `AdvisorBriefingCard` | Monday briefing. "This week, in order" list with day tags TONIGHT / TUE / WED / FRI |

Every advisor surface carries the disclaimer "NOT TAX ADVICE" (Polish copy in the advisor translations).

### 7.9 Data states (`molecules/EmptyState.tsx`, `ErrorState.tsx`, `app/**/loading.tsx`)

| State | Treatment |
| --- | --- |
| Loading | Skeleton blocks in `--skeleton` that match the final layout. No spinners in tables. `aria-busy` is set on the region. Route-level `loading.tsx` exists for `/` and `/household` |
| Empty | `EmptyState`: panel, centered, 24px title, muted description, one action |
| Filtered-empty | Same component; the action clears the filters |
| Error | `ErrorState` (error banner, `aria-live="assertive"`) or the route `error.tsx`. Show stable, non-sensitive messages only |
| Success | Status banner or the "pop" micro-interaction, plus the updated data |

The design draws **none** of these states (gap G9). The contract above comes from `mobile-first-remediation.md`.

---

## 8. Screen inventory

There are 40 artboards. Business-only: 19 (17 desktop, 2 mobile). Shared entry: 3 (2 desktop, 1 mobile). Personal-only: 18 (16 desktop, 2 mobile). Each mobile artboard contains three phone frames, at 390×844.

```mermaid
flowchart LR
    SignIn["33 Sign in (mode cards)"] --> Chooser["34 Mode chooser"]
    Chooser -->|Firma| Business["03 Overview"]
    Chooser -->|Dom| Personal["20 Home"]
    SignIn -->|first time, business| Onboarding["02 Onboarding"]
    SignIn -->|first time, personal| HouseholdOnboarding["35, 36 Household onboarding"]
    Business <-->|ModeSwitch| Personal
```

### 8.1 Business mode: desktop (Platform page)

| # | Artboard | Purpose | Key components | Mobile counterpart | Shipped route |
| --- | --- | --- | --- | --- | --- |
| 01 | Sign in | Account access. Marketing panel on the left, email and password, Google, SSO. Note that KSeF authentication happens per workspace | Fields, primary and secondary buttons, stacked lockup | 37 frame 1 | `/login` |
| 02 | Onboarding, step 2 of 4 | Company data. "NIP matched" banner, company form, numbering pattern "FV {nr}/{m}/{yyyy}" | OnboardingStepRail, success banner, fields | none (responsive) | `/onboarding/company`, `/ksef`, `/team` |
| 03 | Overview | The operations panel. Rail widgets: offline24 queue, JPK_V7M due. KPI strip Accepted / In clearance / Rejected / offline24. "Sales cleared through KSeF" bar chart. "Needs you today" rail alerts. Recent documents | MetricCard, rail widgets, accent banners, table | 14 frame 1 | `/dashboard` |
| 04 | Outgoing invoices: list with bulk selection | Saved views, filter tabs, bulk bar, table, totals footer, pagination | InvoicesTable, bulk bar, StatusChip | none (stacked cards) | `/dashboard/invoices` |
| 05 | New invoice with KSeF preflight | Type tabs Invoice / Correction / Advance. Buyer with WHITE-LIST OK. Line items with catalogue combobox, totals, attachments. Preflight rail: blockers, warnings, passed checks. "On issue" toggles. Disabled call to action with a reason | InvoiceBuyerSection, InvoiceLineItemsEditor, CatalogueItemPicker, accent banners | none | `/dashboard/invoices/new`, `/[id]/edit` |
| 06 | Invoice detail: correction, accepted | Correction banner, gross hero, clearance stepper with TEST ENVIRONMENT, KSeF reference with Copy, parties, lines, totals, activity | ClearanceStepper, Mono hero, VatBreakdownTable | 14 frame 2 | `/dashboard/invoices/[id]` |
| 07 | Incoming invoices fetched from KSeF | Auto-fetch rail widget, KPIs, table with SUGGESTED / NEEDS CAT. and Book / Review | IncomingInvoicesTable | none | `/dashboard/incoming`, `/[id]` |
| 08 | OCR inbox: extract and confirm | Drop zone. Queue with READ % confidence. Preview. Extracted fields; low confidence in amber. Skip / Confirm & book | Drop zone, field confidence, split view | 14 frame 3 (Scan receipt) | No dedicated inbox. OCR statuses exist on incoming invoices (gap G10) |
| 09 | Contractors: list with detail drawer | Data quality banner, filters, table with BLOCKED status, 372px drawer with balance and recent documents | Table, drawer | none | `/dashboard/contractors`, `/new`, `/[id]/edit` (a page, not a drawer) |
| 10 | Reports & JPK_V7M | Period rail. Filing readiness checklist. Open items with Fix / Send / Review. VAT by rate. Settlement | VatBreakdownTable, checklist | none | `/dashboard/compliance` |
| 11 | Bank reconciliation | Account widget. Matches table with confidence chips. Footer | Table, chips | none | Not shipped (G10) |
| 12 | Settings: KSeF integration and team | Section sub-navigation. TEST/PROD segmented control with a warning. Connection status. Masked token "STORED ENCRYPTED, AES-256". Certificate expiry. Toggles. Team table ACTIVE / INVITED | Segmented control, toggles, table | none | `/dashboard/settings` |
| 13 | Settings: products and services catalogue | Table plus edit drawer, ARCHIVED | Table, drawer | none | `/dashboard/settings/service-catalog` |
| 15 | Advisor panel, summoned with ⌘J | Confidence cards, document chips, actions, composer, "NOT TAX ADVICE" | AdvisorWorkspace | 19 frame 2 (sheet) | `/dashboard/advisor` plus the docked panel |
| 16 | A question answered | Structured answer card: KPIs, certainty table, fixed-asset note, actions | AdvisorAnswerCard | 19 frame 2 | Advisor panel |
| 17 | How the advisor appears inside each view | A: strip above a table. B: inside the preflight rail. C: explain-on-click number. D: proposed match. One strip per view, and the advisor never acts alone | AdvisorInsightStrip | 19 frame 1 (inline card "1 OF 3") | Partial: strip shipped |
| 18 | Monday briefing | Briefings list, KPIs, "This week, in order", cash line chart, "Last week, checked" | AdvisorBriefingCard | 19 frame 3 | Advisor route (briefing card) |

### 8.2 Business mode: mobile (Platform Mobile page)

| # | Artboard | Frames | Key components |
| --- | --- | --- | --- |
| 14 | The three things people do on a phone | (1) Operations home: KPIs and "Needs you" rail cards. (2) Invoice detail: clearance dots and "Copy for transfer". (3) Scan receipt camera with "Book as expense" | Bottom navigation (D8), clearance dots, camera view (not shipped, G10) |
| 19 | Inline card, sheet, answer | (1) Inline advisor card "1 OF 3". (2) Advisor bottom sheet. (3) Briefing page | Bottom sheet spec in section 7.7 |

### 8.3 Shared entry (both modes)

| # | Artboard | Purpose | Key components | Mobile counterpart | Shipped |
| --- | --- | --- | --- | --- | --- |
| 33 | Sign in, which replaces the landing page | Business and Personal cards, a "Take me to" picker, "Remember this choice", "Sign in to Business" | Mode cards, checkbox | 37 frame 1 | `/login` (redesign not shipped, G10) |
| 34 | Mode chooser | Two workspace cards with alerts. Open Business / Open Personal. "Always start in…" | Cards with alert counts | 37 frame 2 | Not shipped; `ModeSwitch` only (G10) |
| 37 | Mobile: sign in, mode pick, household setup | (1) Sign in with "Use Face ID". (2) Mode pick. (3) Household setup step 2/4, accounts. Buttons: 15px padding, radius 13 (snaps to 12). Fields: padding 14, radius 12 | Mobile forms | (mobile) | Partial |

### 8.4 Personal mode: desktop (Household page)

| # | Artboard | Purpose | Key components | Mobile counterpart | Shipped route |
| --- | --- | --- | --- | --- | --- |
| 20 | Home: the month at a glance | Safe to spend hero. KPIs Money in / Money out / Net worth. Envelopes. Advisor tip. "Coming out before 30.09". Six-month in/out chart | SafeToSpendCard, MetricCard, EnvelopeProgressCard, InOutChart, accent banner | 26 frame 1 | `/household` |
| 21 | Money in and out: ledger with category review | Views rail, "auto-categorised 94%", filters All / In / Out / Recurring, advisor strip, tagged table, footer "10 OF 148 · IN … · OUT …" | LedgerFilterBar, TransactionsTable | none (stacked cards) | `/household/ledger` |
| 22 | Commitments | Register with KPIs Insurance / Loans / Subscriptions / Other fixed, UNUSED tag, policy detail drawer | CommitmentsList, CommitmentDetailView | none | `/household/commitments` |
| 23 | Savings and goals | Goal cards with ON TRACK / BEHIND / OPEN, split rules 30% / FIXED / ROUND, total reserves | Goal cards, GoalAutomationRules | none | `/household/goals` |
| 24 | Investing | KPIs, value over time, IKZE advice, allocation, drift note, positions table | Charts, table | none | `/household/investing` and children |
| 25 | Reports | Period rail, Export, four KPIs, spending by category compared with 2025, 12-month net worth, "For your tax return" | ReportPeriodControl, NetWorthChart, HouseholdReportExportActions | none | `/household/reports` |
| 27 | Add payment, with the account picker open | Direction Money out / Money in / Transfer. Amount with PLN/EUR/USD. Account listbox. Category SUGGESTED. Repeat toggle. Receipt. Bank line match. Advisor tip. Save / Save and add another | TransactionForm, AccountPicker, segmented control (`aria-pressed`) | 26 frame 2 (sheet) | `/household/ledger/new` |
| 28 | Single payment | MONEY OUT / RECONCILED chips. Account. Classification. Envelope impact. Receipt items. Split. Attachments. History. Payee stats | TransactionDetailView | none | `/household/ledger/[transactionId]` |
| 29 | Add commitment: insurance policy | Type tabs, policy fields, money and timing, budget spread, paid-from picker, "Payment is automatic", reminders, documents drop zone, budget effect | Commitment form, AccountPicker | none | `/household/commitments/new` |
| 30 | Single commitment: mortgage | KPIs, capital/interest stacked chart, overpay advice, recent instalments, documents | CommitmentDetailView | none | `/household/commitments/[commitmentId]` |
| 31 | New goal | Plan by date or by amount, held-in account, fill rules, projection, competing goals, dual call to action | GoalForm | none | `/household/goals/new` |
| 32 | Single goal | ON TRACK / RING-FENCED chips, KPIs, actual versus planned chart, held-in, how it fills, movements table | GoalDetailView, GoalLifecycleActions, GoalTransferForm | 26 frame 3 | `/household/goals/[goalId]` and `/edit`, `/add`, `/withdraw`, `/rules` |
| 35 | Household onboarding, step 2: accounts | Account set-up | OnboardingStepRail, fields | 37 frame 3 | `/household/onboarding/accounts` |
| 36 | Household onboarding, step 4: first envelopes | Envelope set-up | Envelope inputs | none | Not shipped (G10) |
| 38 | Import statement: choose account and file | Stepper 1 Account and file / 2 Review / 3 Done. Account radio cards. Drop zone "PDF or CSV, up to 5 MB". "What we can read". Recent imports. Cancel / Show preview, disabled with "Choose a file to continue." | Stepper, radio cards, drop zone | 40 frame 1 | `/household/ledger/import` |
| 39 | Import statement: review before saving | File summary with Replace file. KPIs Rows read / Will be added / Already in ledger / Need a category. Balance agreement banner. Filter tabs. Table with include checkboxes (`aria-label="Include <payee>"`) and chips. Footer "Import 139 payments" | MetricCard, table, chips, sticky footer | 40 frame 2 | `/household/ledger/import` (same route) |

**Superseded mock colors.** All household artboards (20 to 40) draw violet primary buttons, a violet advisor rail, a violet 52px "+" and a violet chrome mark. Per the decision in section 3.3, these render green in personal mode. The household mocks remain authoritative for layout, content and hierarchy only.

**Gap G11.** The household rail lists "Budget" (`/household/envelopes`, shipped), but no artboard designs a dedicated Budget page.

### 8.5 Personal mode: mobile (Household Mobile page)

| # | Artboard | Frames | Key components |
| --- | --- | --- | --- |
| 26 | Personal mode on a phone | (1) Home: header "Household" with the Biz/Personal switch, safe to spend at 34px, envelopes with 5px bars, advisor card (border `rgba(167,139,250,0.3)`), coming up. (2) Add payment bottom sheet: Out / In / Transfer (Out uses the error tint), 34px amount with a primary border, green "read from receipt" notice, Attach / Save payment. (3) Goal detail | Bottom navigation (D9), bottom sheet |
| 40 | Import statement on a phone | (1) Step 1 of 3: account and file. (2) Review, grouped "Needs a category / New / Already in ledger" with include checkboxes. (3) Done: "139 payments added", "Categorise now", "Back to ledger" | Stepper, grouped list, success state |

```mermaid
flowchart LR
    Choose["38 / 40-1: account and file"] -->|Show preview| Review["39 / 40-2: review"]
    Review -->|Replace file or change account| Choose
    Review -->|Import N payments| Done["40-3: done"]
    Done -->|Categorise now| Ledger["21 Ledger, filtered to the account"]
    Done -->|Back to ledger| Ledger
```

Import rules (from `docs/household-mode.md`):

- Files are limited to 5 MiB, 25 PDF pages and 1,000 rows.
- Invalid rows cannot be selected. Possible duplicates start unchecked.
- Changing the account, file or CSV mapping clears the preview.

---

## 9. Accessibility rules (WCAG 2.1 AA)

1. **Contrast.** Body text is at least 4.5:1; large text and control boundaries are at least 3:1. Use only the shipped ink ladder (section 3.2). Muted text at 0.45 is forbidden.
2. **Focus.**
   - Every focusable element shows `:focus-visible` as a 2px `--primary` outline with a 2px offset (`globals.css`). Fields also change their border to primary.
   - `scroll-padding-top` keeps focused elements clear of the sticky header (`--app-header-height`).
3. **Targets.**
   - At least 44×44px below 1024px. Buttons are `h-11`, fields `h-12`, and the mode switch `min-h-11`.
   - Desktop may compact to 32px only at 1024px and up.
   - Keep an 8px gap between targets.
4. **Landmarks.**
   - Every navigation has a Polish `aria-label` (for example "Nawigacja dashboardu", "Mobilna nawigacja gospodarstwa domowego").
   - `main` has an id and `tabIndex -1` as the skip-link target.
   - The current page is marked with `aria-current="page"`.
5. **Composite widgets.**
   - Listboxes use `aria-activedescendant` with Arrow, Home, End, Enter, Space and Escape (focus returns to the trigger).
   - Segmented controls use `aria-pressed`, or `role="tab"` with `aria-selected` for the mode switch.
   - Dialogs trap focus and restore it to the trigger.
6. **State is never color only.** Chips carry text. Over-budget values carry the amount and an error label. Negative amounts carry a minus sign.
7. **Live regions.** Errors use `role="alert"` / `aria-live="assertive"`. Success and info use `role="status"`. Loading regions use `aria-busy`.
8. **Tables.** Use real `<th>` headers. Selection checkboxes are labelled per row ("Include <payee>"). Progress bars have an accessible name and value.
9. **Motion.** Honour `prefers-reduced-motion`.
10. **Language.** `<html lang="pl">`; inputs default to `lang="pl"`.
11. **Theme.** Both themes must pass. The theme does **not** follow the operating system: the bootstrap script defaults to light, and only an explicit choice switches it. **Gap G12:** the "adaptive dark mode" principle calls for `prefers-color-scheme` as the default when nothing is stored.

---

## 10. Polish copy, currency and date formatting

**Language**

- The UI language is Polish. All strings live in `apps/web/src/lib/translations.ts`, `phase3-translations.ts` and `advisor-translations.ts`.
- The design mocks are in English (delta D12). Translate them; never ship the English mock copy.
- Code, identifiers and documentation stay in English.

**Shipped navigation vocabulary**

| Concept | Desktop | Mobile |
| --- | --- | --- |
| Mode switch | Firma / Dom | same |
| Business navigation | Przegląd, Faktury wychodzące, Faktury przychodzące, Kontrahenci, Raporty & JPK, Ustawienia | Start, Zakupy, Sprzedaż, Więcej |
| Household navigation | Start, Wpływy i wydatki, Budżet, Zobowiązania, Cele, Inwestycje, Raporty, Ustawienia | Start, Wpływy i wydatki, Dodaj płatność, Cele, Więcej |
| KSeF environment | TEST, PRODUKCJA | same |
| Invoice status | Szkic, Wystawianie, Wystawiona, Anulowana | |
| KSeF status | Nie wysłano, Oczekuje, Przyjęta, Odrzucona | |
| Goal status | Aktywny, Wstrzymany, Ukończony, Archiwalny | |

**Copy rules**

- Buttons start with a verb ("Zapisz płatność", "Importuj 139 płatności").
- A disabled call to action explains why it is disabled.
- Error messages are stable, non-sensitive and actionable; never show raw backend detail.
- Advisor copy says it is not tax advice and never forecasts.
- Eyebrows and chips are uppercase via CSS (`uppercase`), not in the source string.

**Formatting (`apps/web/src/lib/format.ts`)**

| Value | Function | Output |
| --- | --- | --- |
| Money | `formatMoney` | `toLocaleString('pl-PL', { style: 'currency', currency: 'PLN', useGrouping: 'always' })`, giving "1 234,56 zł" with a non-breaking group space and a comma decimal. Invalid values give "—" |
| Decimal input | `parseDecimalValue` | Accepts a comma or a dot, and regular, non-breaking (U+00A0) or narrow non-breaking (U+202F) spaces |
| Date | `formatDate` | `dd.MM.yyyy`, parsed from `YYYY-MM-DD` **without UTC conversion** |
| Date and time | `formatDateTime` | `pl-PL` short date and short time in the viewer's time zone |
| Percent | `formatPercentage` | "12,5%" |
| Allocation drift | `formatSignedPercentagePoints` | "+1,25 p.p." with the sign always shown |
| Due-date warning | `isDueSoonOrOverdue` | Today or earlier renders in warning ink |

- Foreign-currency amounts (EUR, USD), as in the add payment mock: the formatter is PLN only. Multi-currency display is **unknown** (gap G13).
- The API returns decimal strings and `YYYY-MM-DD` dates. Format only at render time.

---

## 11. Implementation mapping

### 11.1 Tokens

| Design token | CSS variable | Tailwind utility | File |
| --- | --- | --- | --- |
| Canvas | `--canvas`, `--canvas-base` | `bg-canvas` (solid). The gradient is used in the frame | `apps/web/src/app/globals.css` |
| Background | `--background` | `bg-background` | globals.css |
| Chrome | `--chrome` | `bg-chrome` | globals.css |
| Card / panel | `--surface-panel`, `--surface` | `bg-surface-panel`, `bg-surface` | globals.css |
| Inset | `--surface-raised` | `bg-surface-raised` | globals.css |
| Table header | `--surface-muted` | `bg-surface-muted` | globals.css |
| Row hover | `--surface-row-hover` | `bg-surface-row-hover` | globals.css |
| Hairline / strong / control border | `--outline`, `--border-strong`, `--border-control` | `border-outline`, `border-outline-strong`, `border-outline-control` | globals.css |
| Ink ladder | `--foreground`, `--foreground-secondary`, `--muted`, `--foreground-disabled` | `text-foreground`, `text-foreground-secondary`, `text-muted`, `text-foreground-disabled` | globals.css |
| Accent | `--primary`, `--primary-strong`, `--primary-soft`, `--primary-ink`, `--primary-soft-ink`, `--primary-border` | `text-primary`, `bg-primary-soft`, etc. | globals.css (per mode) |
| Gradients | `--primary-gradient`, `--brand-gradient`, `--nav-active` | `bg-[image:var(--primary-gradient)]`. **Never** in the `--color-*` namespace | globals.css |
| States | `--success`, `--warning`, `--error`, `--neutral-status`, `--draft` plus `-ink` and `-border` | `bg-success text-success-ink border-success-border`, etc. | globals.css |
| Buttons | `--secondary-surface`, `--secondary-ink`, `--button-*`, `--danger-fill`, `--danger-border` | `bg-secondary-surface`, etc. | globals.css |
| Skeleton, scrim | `--skeleton`, `--scrim` | `bg-skeleton`, `bg-scrim` | globals.css |
| Radius | `--radius-chip` 6, `--radius-control` 9, `--radius-inset` 12, `--radius-card` 16, `--radius-frame` 20 | `rounded-chip`, etc. | globals.css `@theme inline` |
| Shadow | `--shadow-frame` | `shadow-frame` | globals.css |
| Fonts | `--font-sora`, `--font-ibm-plex-mono` | `font-sans`, `font-mono` | `apps/web/src/app/layout.tsx`, globals.css |

### 11.2 Mode, theme and mobile constants

| Concern | Value | File |
| --- | --- | --- |
| Theme | `data-theme`, storage key `ksiegowy-theme`, bootstrap script | `apps/web/src/lib/theme.ts`, `components/organisms/ThemeSwitcher.tsx` |
| Mode | Accent: `data-mode` from the route. Selected tab and landing page: cookie `active_mode` (30 days), `AppMode` | `app/household/layout.tsx`, `apps/web/src/lib/mode.ts`, `components/ModeSwitch.tsx` |
| Shells | Desktop frame, rail and mobile navigation | `components/organisms/DashboardShell.tsx`, `HouseholdShell.tsx`, `AppHeader.tsx`, `DashboardNavigation.tsx` |
| Mobile interaction constants | `mobileInteractionTokens` | `docs/specs/mobile-first-remediation.md`. Documentation only, not exported as a TypeScript constant (gap G14) |

### 11.3 Deltas (design compared with shipped; shipped wins)

| ID | Delta |
| --- | --- |
| D1 | **Resolved.** Personal accent: green across the whole primary family, as shipped. The violet actions in the household mocks are superseded |
| D2 | **Resolved.** The personal logo mark is green (`#3FBF8C → #86E0B4`, Logo page). The violet mark in the household mocks is superseded. The asset itself is still missing (G1). The logo ramp is an asset color and intentionally differs from the `--brand-gradient` token |
| D3 | The shipped mark uses the primary-gradient stops, not the brand gradient |
| D4 | State fills are opaque hexes instead of rgba tints |
| D5 | KSeF production chip: green in the design, error tone (`PRODUKCJA`) when shipped |
| D6 | Safe to spend value: 30/34px in the design, 28px shipped. The KPI label is Sora caps instead of a Mono eyebrow. The 7px KPI status marker is not shipped |
| D7 | Radius snapping (5/8/10/11/13/14 snap to 6/9/12/16). The mobile mocks are unsnapped |
| D8 | Business mobile navigation: the design has Overview / Invoices / "+" / Scan / More. Shipped has Start / Zakupy / AI advisor / Sprzedaż / Więcej. Bottom padding is 24px instead of 26px |
| D9 | Household mobile navigation is a floating card with a solid `bg-primary` labelled center. The design and business mode use the 90px chrome bar with a 52px gradient "+" |
| D10 | Fields: design border ink 0.12, 13.5px text. Shipped `--border-control`, 16px text, 48px height. Contrast fixes F1 to F9 overall (muted 0.60, disabled 0.45/0.55, draft 0.60/0.70, read-only 0.60, light gradient stop `#4468DE`) |
| D11 | Envelope bars: the design gradient `#7AA7F2 → #B39CFB` plus an amber near-limit state. Shipped uses `--brand-gradient` and only has an over-limit error state. The in/out chart shipped `primary` and `foreground/20` instead of `#58CF9A` and `#6F8FF0` |
| D12 | Mock copy is English; shipped copy is Polish |

### 11.4 Open gaps

| ID | Gap |
| --- | --- |
| G1 | Missing assets. **Required:** the green personal mark set (mark, horizontal, lockup; dark and light), plus `BrandImage` switching on `data-mode`. Also missing: `mark-light.svg` |
| G2 | Mock-only colors have no tokens: chart series, past bars, investing bars, forecast hatch, NEW chip, account swatches, avatar. No light values exist |
| G3 | The bottom-sheet radius (26px) and handle have no token, and no shared sheet component exists beyond the business "Więcej" sheet |
| G4 | Motion durations and easings for wobble, pop, sheet and drawer are undefined |
| G5 | **Resolved.** The mode switch sits right after the logo (section 6.1). Remaining work: update the `globals.css` comment and the header slot order |
| G6 | There are no tablet artboards (640 to 1023px) |
| G7 | Global ⌘K search is designed but not shipped |
| G8 | There is no shared 372px detail drawer component; contractors use pages |
| G9 | Loading, empty and error states are not designed in any artboard; the repository contract fills this in |
| G10 | Designed but not shipped: 08 OCR inbox, 11 bank reconciliation, 14-3 receipt scanning, 33 sign-in redesign, 34 mode chooser, 36 household onboarding envelopes step, the Face ID sign-in on 37 |
| G11 | The Budget page (`/household/envelopes`) ships without an artboard |
| G12 | The theme ignores `prefers-color-scheme` on the first visit |
| G13 | Multi-currency amount display (EUR, USD) is undefined; the formatter is PLN only |
| G14 | The mobile interaction constants exist only in documentation, not as a TypeScript constant |
| G15 | Artboards 38 to 40 are missing from `docs/redesign/` exports |
| G16 | Light-theme renderings of the mobile and household mocks do not exist; light values come from the tokens spec only |
| G17 | Resolved. Light personal gradient is `#1B7F57 → #2A70B0` (4.98:1 and 5.19:1 with white text). Section 3.8 |
| G18 | Resolved. Personal mode overrides success tokens with lime-green (`#3D6B0A` light, `#A3D977` dark). Section 3.8 |
| G19 | Resolved. Personal `--primary-border` is green: `#BCE0CF` light, `rgba(88,207,154,0.34)` dark |
