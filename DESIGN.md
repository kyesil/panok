---
name: Panok
description: A calm green board where the state of every job reads at a glance.
colors:
  primary: "oklch(.425 .085 155)"
  primary-content: "oklch(1 0 0)"
  accent: "oklch(.92 .15 125)"
  surface: "oklch(1 0 0)"
  ground: "oklch(.975 .004 155)"
  ink: "oklch(.225 .016 155)"
  muted: "oklch(.455 .022 155)"
  line: "oklch(.89 .009 155)"
  warning: "oklch(.45 .09 65)"
  error: "oklch(.49 .16 27)"
  dark-primary: "oklch(.8 .125 155)"
  dark-primary-content: "oklch(.18 .03 155)"
  dark-surface: "oklch(.27 .013 155)"
  dark-ground: "oklch(.185 .01 155)"
  dark-ink: "oklch(.95 .006 155)"
  dark-muted: "oklch(.735 .016 155)"
typography:
  body:
    fontFamily: "Mona Sans Variable, ui-sans-serif, system-ui, sans-serif"
    lineHeight: 1.45
rounded:
  field: ".375rem"
  box: ".625rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-content}"
    rounded: "{rounded.field}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.box}"
---

# Panok design system

## Overview
A tool used all day, often outdoors on a phone. The interface is quiet so that the state of the jobs is the loudest thing on screen. Brand lives in one deep green, the glass icon inside the wordmark, and the soft colour of each board.

Sources of truth: `web/src/styles/base.css` and `mobile/lib/core/theme.dart`. The values above are copied from the first; when they differ, the code wins.

## Colors
- **Green** marks the main action, the current choice and links. One filled button per view.
- **Lime accent** belongs to the icon and to actions on dark toasts.
- **Neutrals** are tinted towards the same green. Surfaces are lighter than their ground in both themes.
- **Board hues**: sage, lagoon, sky, slate, rose, apricot, sand, olive. A hue sets only the angle; lightness and chroma come from the theme (`--tint-*`, `--ink-*`, `--dot-*`), so each stays soft and readable in light and dark. Boards, labels and people share them through `data-hue`.
- **Amber** is today, **red** is overdue or destructive. An icon or word always says the same.

## Typography
One family, Mona Sans, on web and phone. Hierarchy comes from weight and size: 600 for titles, 500 for names and choices, 400 for the rest. No capitals for emphasis and no small label above a heading.

## Layout
- Web: a side bar from the `md` breakpoint, a bottom bar below it. Boards scroll sideways; lists stay in one column.
- A list row reads: title, board and column with the institution, last state with its time, then facts and actions.
- Dialogs open near the top and keep their place while their content grows.

## Elevation & Depth
Mostly flat. Cards carry `--shadow-card`; dialogs, menus and dragged cards carry `--shadow-float`. Never a border together with a wide shadow.

## Shapes
Fields and buttons .375rem, cards and panels .625rem. The app icon keeps its continuous corner. A ring completes a card, a square completes a subtask.

## Components
- **Card**: labels, completion ring, title, institution, facts, people. The move button gives every drag a keyboard and touch alternative.
- **Column pill**: board name and column in the board's hue. The column is the heavier word.
- **Segments**: two or three views of the same thing. The choice is remembered.
- **Toast**: says what happened and offers undo where there is one.
- **Empty state**: one sentence on what belongs here and, when useful, one action.

## Do's and Don'ts
- Do show a change at once and take it back with a reason if the server refuses.
- Do keep touch targets at 44px or more on phones.
- Do quote what people wrote: Ayşe “Kuzey tarafı bitti”.
- Don't use gradient text, one-sided colour bars, icon-card grids or big-number heroes.
- Don't mix icon sets; Lucide only.
- Don't open a form inside another form. Browsers drop the inner one's submit.
- Don't move anything when reduced motion is asked for.
