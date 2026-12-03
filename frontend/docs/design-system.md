---
name: TenderIQ
description: Design system for the TenderIQ frontend. Matches the code as shipped after steps 13 to 15.
colors:
  canvas: '#f8fafc'
  surface: '#ffffff'
  brand: '#2563eb'
  brand-dark: '#004ac6'
  ink: '#0f172a'
  ink-body: '#475569'
  ink-muted: '#64748b'
  border-hairline: '#e2e8f0'
  sidebar-from: '#1d4ed8'
  sidebar-to: '#1e3a8a'
  success: '#047857'
  success-soft: '#ecfdf5'
  success-border: '#a7f3d0'
  warning: '#b45309'
  warning-soft: '#fffbeb'
  warning-border: '#fde68a'
  danger: '#be123c'
  danger-soft: '#fff1f2'
  danger-border: '#fecdd3'
  info: '#1d4ed8'
  info-soft: '#eff6ff'
  info-border: '#bfdbfe'
  neutral: '#475569'
  neutral-soft: '#f1f5f9'
  neutral-border: '#cbd5e1'
  row-hover: '#f6f9ff'
  row-selected: '#eff6ff'
typography:
  display:
    fontFamily: Plus Jakarta Sans Variable
    use: h1 to h4
  body:
    fontFamily: Inter Variable
    fontSize: 14px
    lineHeight: 20px
  mono:
    fontFamily: JetBrains Mono Variable
    use: requirement IDs, RFP reference numbers
  scale:
    page-title: 24px / 600
    section-title: 15-16px / 600
    body: 13-14px / 400
    label: 12-13px / 500
    micro: 11px / 600, uppercase labels and chips
rounded:
  control: 6px
  card: 8px
  modal: 12px
  pill: 9999px
layout:
  sidebar-expanded: 240px
  sidebar-collapsed: 64px
  mobile-drawer: 260px
---

# TenderIQ design system

This file describes what is built, not what was originally planned. If code and this file disagree, fix whichever is wrong in the same change.

## Brand and style

TenderIQ turns long procurement documents into structured, reviewable intelligence for bid managers, proposal teams and legal reviewers. The interface is calm and precise: white cards on a light canvas, 1px hairline borders, tight spacing and slate typography, with colour reserved for status and action.

The global sidebar is a **vertical blue gradient** (`sidebar-from` `#1D4ED8` to `sidebar-to` `#1E3A8A`), not navy. It is the strongest brand element on screen.

## Colour

Tokens are defined in `src/index.css` under `@theme`. Semantic tones and row states are used as utilities (`text-danger`, `bg-row-hover`). Neutral slate text and borders are still written as raw hex in many components; the values below are the ones to use.

| Role | Value | Notes |
|---|---|---|
| Canvas | `#F8FAFC` | App background |
| Surface | `#FFFFFF` | Cards, tables, modals |
| Hairline | `#E2E8F0` | Card and table borders |
| Ink | `#0F172A` | Headings, primary text |
| Ink body | `#475569` | Body copy |
| Ink muted | `#64748B` | Metadata, table headers. Use on white or `#F8FAFC`, `row-hover` only |
| Brand | `#2563EB` | Primary actions, focus ring, links |

### Semantic tones

Every tone has text, soft background and border values. `Chip` is the only component that should combine them.

| Tone | Text | Soft | Border | Meaning |
|---|---|---|---|---|
| success | `#047857` | `#ECFDF5` | `#A7F3D0` | Compliant, ready |
| warning | `#B45309` | `#FFFBEB` | `#FDE68A` | Pending review, medium risk |
| danger | `#BE123C` | `#FFF1F2` | `#FECDD3` | High risk |
| info | `#1D4ED8` | `#EFF6FF` | `#BFDBFE` | Processing, selected |
| neutral | `#475569` | `#F1F5F9` | `#CBD5E1` | Not assessed, no data |

**Green means checked.** Never show a success tone for something nobody has assessed. A requirement that no risk rule matched and no person reviewed shows the neutral "Not assessed" chip, not "Low Risk" (see `isRiskUnassessed` in `utils/rfpAnalyzer.ts`).

**Status is never colour alone.** Every tone appears with a text label.

## Typography

Plus Jakarta Sans for headings, Inter for everything else, JetBrains Mono for requirement IDs and reference numbers. All three load from `@fontsource-variable` packages in `main.tsx`.

- Apply `tabular-nums` to values that align in columns: contract values, percentages, countdowns, counts.
- Chips and uppercase micro labels are 11px semibold. They need 4.5:1 contrast, so use the tone pairs above.
- Do not fade text with `opacity-*` to make it secondary. It breaks contrast. Use `ink-body`, `ink-muted` or `font-normal`.

## Layout

- **Desktop (1024px and up):** sidebar expanded at 240px by default, content up to 1600px wide.
- **Tablet (640px to 1023px):** sidebar defaults to the 64px icon rail.
- **Mobile (below 640px):** sidebar becomes a 260px slide-over drawer opened from the top bar. Escape closes it and focus returns to the menu button.
- No page may scroll sideways at 390px, 768px or 1440px (checked in step 15). Wide tables scroll inside their own container.

## Elevation and shape

Hierarchy comes from hairline borders and surface contrast, not shadows. Overlays (modals, toasts) use a white surface, a hairline border and a diffused shadow.

| Element | Radius |
|---|---|
| Inputs, buttons | 6px |
| Cards, tables | 8px |
| Modals | 12px |
| Chips, tabs | full pill |

## Components

Primitives live in `src/components/ui/`.

### Button

`<Button variant size>`. Variants: `primary` (brand fill), `secondary` (white, hairline border), `danger`, `ghost`. Sizes: `md` (36px), `sm` (32px). Defaults to `type="button"`. `buttonClasses()` returns the same styling for non-button elements.

### Card

`<Card as="div | section | article | form | li">`: white, 1px hairline, 8px radius. Use `as="section"` with an `aria-label` for landmark regions.

### Chip and status badges

`<Chip tone>` is the single pill style: 22px high, full radius, 11px semibold, tinted border. `chipClasses(tone, extra)` lets a button match it. `StatusBadge.tsx` builds every badge on top of `Chip`:

- `ComplianceStatusBadge`: compliant (success), pending (warning), high risk (danger), processing (info)
- `TenderStageBadge`: Ready to Submit, In Review, High Risk, Extracting
- `RiskSeverityBadge`: Low, Medium, High, or neutral "Not assessed" via `unassessed`

Section tabs and filter chips use the same pill language (`bg-info-soft text-info` when active).

### EmptyState and KpiCard

`<EmptyState icon title description action size="page | section">` for pages or panels with no data. `KpiCard` and `AnimatedNumber` show headline metrics; the animated number exposes only its final value to screen readers.

### Tables and rows

Header row on `#F8FAFC` with 11px uppercase `ink-muted` labels. Body rows:

- **Hover and keyboard focus:** `bg-row-hover` plus a 3px `brand` accent bar on the first cell (`group-hover` and `group-focus-within`).
- **Whole row is the click target** for the primary action. Secondary actions (delete) must `stopPropagation`.
- **Primary action stays reachable:** the Action column is `sticky right-0` with `bg-inherit` so it never scrolls out of view in a narrow card. Row actions are icon buttons with an `aria-label`.

### Clause cards (Document Analyzer)

Neutral white surface so a page of pending clauses is not a wall of amber.

- **Status:** a 3px left bar (slate pending, rose high risk, emerald compliant, blue processing). High-risk and compliant clauses also show a text chip. High risk gets a faint rose tint.
- **Selected:** `bg-row-selected`, blue border, 2px soft ring, and a "Selected" chip with a check icon. Unselected cards show an "Inspect" chip button.
- Text inside a selected card must be `ink-body` or darker (`ink-muted` does not reach 4.5:1 on `row-selected`).

### Forms

36 to 40px controls, white fill, hairline border, 2px brand focus ring. Labels are always associated with inputs.

### Dialogs, toasts, errors

- Dialogs use `role="dialog"` with `useDialogFocus`: focus moves in on open, stays trapped, and returns to the trigger on Escape or close.
- Toasts use `role="status"`.
- `ErrorBoundary` (`variant="view"` per page, `variant="page"` around the workspace) shows a retry card instead of a blank page. A failed page download offers only "Reload page", because React caches failed lazy imports. The page boundary sits inside the signed-in gate so retrying never signs the person out.

## Content conventions

| Situation | Write |
|---|---|
| Unknown value | `—` |
| Source with no page number (DOCX, XLSX) | `No page ref` |
| Source with page number | `p. 12` (use `pageLabel()` from `utils/tenderMetrics`) |
| Unknown page count | omit it, never `— pp` |
| Unestimated win probability | `Win prob. —` |
| Unassessed risk | `Not assessed` |

## Interaction states

| State | Treatment |
|---|---|
| Hover (row, card) | `row-hover` tint |
| Keyboard focus | 2px `brand` outline, 2px offset (global `:focus-visible`); sidebar uses a white ring on the blue gradient |
| Selected | `row-selected` tint, brand border, "Selected" chip |
| Disabled | 50% opacity on the control, never on text that must be read |
| Reduced motion | `prefers-reduced-motion` disables all animation and transitions |

## Accessibility

Verified in step 15 with axe-core 4.14.1 (WCAG 2.0, 2.1, 2.2 A and AA plus best-practice rules) on the login screen and all 9 workspace pages at 1440px, 768px and 390px, and on the upload dialog and the error screen, plus manual keyboard testing.

**Result: 0 violations.**

- **Keyboard:** first Tab stop is a "Skip to main content" link that moves focus to `<main id="main-content">`. The first 22 tab stops (sidebar, top bar, Overview controls) all show a visible focus indicator, and the upload dialog traps focus and returns it to its trigger.
- **Landmarks and headings:** one `<main>`, labelled navs, one `<h1>` per page. Pages without a visible `<h1>` get a screen-reader-only one (`VIEWS_WITHOUT_OWN_H1` in `App.tsx`). Each page sets `document.title` to `<Page> · TenderIQ`.
- **Names:** an accessible name must contain the visible text (WCAG 2.5.3). Sidebar items drop `aria-label` when the label is visible and use it only in the icon-only rail. Buttons whose visible text is short (the upload "browse" link) use an `aria-label` that contains that text. Decorative images use `alt=""`.
- **Motion:** all animation is disabled under `prefers-reduced-motion`.

### Verified contrast pairs

| Pair | Ratio |
|---|---|
| Chip text on soft tint: success / warning / danger / info / neutral | 5.21 / 4.84 / 5.72 / 6.16 / 6.92 |
| `ink-muted` on white / `#F8FAFC` / `row-hover` | 4.76 / 4.55 / 4.51 |
| `ink-body` on `row-selected` | 6.96 |
| Brand link on white | 5.17 |
| White on sidebar active item (worst point, `#1D4ED8`) | 4.90 |
| `blue-50` on sidebar (worst point) | 6.16 |
| White on count badge (`rose-600`) | 4.70 |

### Known gaps

These are advisory, not WCAG A/AA text failures, and are left for a design decision:

- **Input borders** (`#E2E8F0` on white, 1.2:1) are below the 3:1 non-text contrast guidance for form-control boundaries (WCAG 1.4.11). Raising them to about `#8A97AB` would fix it and visibly changes every field.
- **Decorative icons** in `#94A3B8` (empty states, field icons) carry no meaning of their own. Interactive icons must be `#64748B` or darker.
- **Unused token:** `ink-muted` and the radius tokens exist but components still write the raw values.

### How to re-run the audit

Inject `axe-core` into each screen with Playwright and run it with `runOnly` tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice`. Freeze animations first (`animation: none; transition: none`), because mid-fade frames produce false contrast failures. Elements on the sidebar gradient are reported as "needs review" by axe; check those by calculation against the lightest gradient stop.
