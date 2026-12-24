---
name: "MailVault — Design System"
description: "Editorial-technical design system for a read-only mail archival, attachment extraction, and OCR inspection workspace with full light and dark mode parity."
---

## Overview

MailVault is a precision read-only mail archival and document extraction workspace. The interface balances editorial clarity with technical rigor: crisp paper surfaces in light mode, deep cool graphite in dark mode, crimson for primary sync actions, and cyan-teal for read-only and OCR verification states. Every surface is flat and tonally layered with subtle 1px borders rather than heavy shadows.

## Colors

The palette pairs a high-contrast **Crimson** primary for primary actions and active navigation with a **Cool Graphite** neutral scale (`#F9FAFB` in light mode, `#121316` in dark mode) and a **Cyan-Teal** secondary accent for extraction and read-only indicators. Semantic status tokens (`success`, `warning`, `error`) are reserved strictly for sync, extraction, and connection states.

```yaml
colors:
  light:
    primary: "#95002A"
    on-primary: "#FFFFFF"
    primary-container: "#FFE4E8"
    on-primary-container: "#67001B"
    secondary: "#006781"
    on-secondary: "#FFFFFF"
    secondary-container: "#E0F2FE"
    on-secondary-container: "#003544"
    success: "#15803D"
    on-success: "#FFFFFF"
    success-container: "#DCFCE7"
    on-success-container: "#14532D"
    warning: "#B45309"
    on-warning: "#FFFFFF"
    warning-container: "#FEF3C7"
    on-warning-container: "#78350F"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FEE2E2"
    on-error-container: "#7F1D1D"
    background: "#F9FAFB"
    on-background: "#111827"
    surface: "#F9FAFB"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F3F4F6"
    surface-container: "#E5E7EB"
    surface-container-high: "#D1D5DB"
    on-surface: "#111827"
    on-surface-variant: "#4B5563"
    outline: "#6B7280"
    outline-variant: "#E5E7EB"
  dark:
    primary: "#FB7185"
    on-primary: "#4C0519"
    primary-container: "#881337"
    on-primary-container: "#FFE4E6"
    secondary: "#38BDF8"
    on-secondary: "#082F49"
    secondary-container: "#0C4A6E"
    on-secondary-container: "#E0F2FE"
    success: "#4ADE80"
    on-success: "#052E16"
    success-container: "#14532D"
    on-success-container: "#DCFCE7"
    warning: "#FBBF24"
    on-warning: "#451A03"
    warning-container: "#78350F"
    on-warning-container: "#FEF3C7"
    error: "#F87171"
    on-error: "#450A0A"
    error-container: "#7F1D1D"
    on-error-container: "#FEE2E2"
    background: "#121316"
    on-background: "#F3F4F6"
    surface: "#121316"
    surface-container-lowest: "#181A1F"
    surface-container-low: "#1E2026"
    surface-container: "#262930"
    surface-container-high: "#32363F"
    on-surface: "#F3F4F6"
    on-surface-variant: "#9CA3AF"
    outline: "#6B7280"
    outline-variant: "#2E323B"
```

## Typography

**Newsreader** provides editorial authority for page titles and metric figures, **Inter** ensures crisp legibility across mail tables and form controls, and **JetBrains Mono** renders SHA-256 hashes, storage paths, `uidValidity` values, and raw OCR text with tabular precision.

```yaml
typography:
  display-md:
    fontFamily: "Newsreader"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 42px
    letterSpacing: -0.5px
  display-md-mobile:
    fontFamily: "Newsreader"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Newsreader"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

A compact horizontal top navigation bar anchors page switching (`Dashboard`, `All Mails`, `Attachments & OCR`, `Connection & Setup`), live connection status, and the Light/Dark theme toggle across a 1280px max-width fluid workspace. Content uses a 12-column CSS Grid on desktop collapsing to a single column on mobile, built on a strict 4px/8px spacing scale.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy relies on tonal surface stepping (`surface` → `surface-container-lowest` → `surface-container-low`) paired with 1px hairline `outline-variant` borders. Drop shadows are omitted on cards and tables to preserve a crisp, technical archival feel in both light and dark modes.

## Shapes

Precision Soft geometry: `8px` corners on cards and panels, `6px` on buttons, inputs, and table rows, and `9999px` pills for status badges and filter chips.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  lg: 12px
  full: 9999px
```

## Motion & Micro-interaction

Interactions are immediate and mechanical. Button hovers, theme switches, and filter selections transition color and opacity in 120ms with no layout-shifting animations.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  panel-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, technical, and transparent. State exact counts, paths, and failure reasons without filler.
- **Capitalisation:** Sentence case for headings, labels, and buttons (`Start sync`, `Retry extraction`, `All mails`).
- **Terminology:** Always use `done`, `not_extracted`, `extracted`, `failed`, and `paused` for system states; `Inbox` and `Sent` for folders; `Read-only` for mailbox access.
- **Numbers & Dates:** Use `tabular-nums` for all counts, timestamps, and percentages.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
