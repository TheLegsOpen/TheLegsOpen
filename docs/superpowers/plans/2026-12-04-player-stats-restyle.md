# Player Statistics Restyle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the leaderboard pop-up's statistics and the profile's Results and Stats tabs on navy, theopen.com style.

**Architecture:** The pop-up and profile Stats tab share `PlayerStatPanel`; its card and figure pieces are exported and reused by the
profile's career cards, so one set of classes drives both. Results tab and pop-up only change backgrounds and tiles.

**Tech Stack:** Next.js 16, React 19, Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-04-player-stats-restyle-design.md`

## Global Constraints

- Navy is `bg-primary`; no `bg-surface-dark` left in the four files below.
- To-par figures use `scorePillClass` from `leaderboard-table.tsx`; birdie/eagle counts a red (`#CB333B`) circle, bogeys a grey (`#B0B0B0`) square.
- No yellow (`NEUTRAL_TILE_CLASS`, `#FFD062`) in the stat figures; section buttons keep their yellow active state.
- No change to stats, figures or ranks; the scorecard grid is untouched.
- Hand-formatted, lines up to about 150 characters; no Prettier.

## Review Focus

- A long label ("Reverse Bounce Back", "Thru 18 of 18 holes") at 375px width: wraps inside the card, no sideways scroll.
- A missing figure ("—") keeps the same chip size as a real one.
- A 0 in a circle or square still reads (0 is a real figure now, with a rank).
- Career Actual/Weighted chips stay told apart without colour (solid vs outlined).
- Pop-up header and body both navy: they need a visible divide.

These are visual; each is checked on the preview in Task 4.

---

### Task 1: Panel cards and figures

**Files:** Modify `src/components/leaderboard/player-stat-panel.tsx`

**Interfaces — Produces (exported):**
- `StatCard({ title, note?, children })`: lighter-navy card, title left (`sm:grid-cols-[11rem_1fr]`), figures right, optional note under them.
- `CHIP_CLASS`, `LIGHT_CHIP_CLASS` (`bg-white/15 text-white`), `RankText({ position, tied })`.
- `StatValue` gains `shape?: "circle" | "square"`.

- [ ] Cards stack full width (`flex flex-col gap-3`) instead of the 300px auto-fit grid.
- [ ] Label above each figure; chip then rank beside it.
- [ ] Birdies or Better and Eagles or Better get `shape="circle"`, Bogeys or Worse `shape="square"`.
- [ ] `npx tsc --noEmit`, `npx eslint` on the file: clean.

### Task 2: Profile Stats tab

**Files:** Modify `src/components/players/stats-tab.tsx`

**Consumes:** `StatCard`, `CHIP_CLASS`, `LIGHT_CHIP_CLASS`, `RankText` from Task 1.

- [ ] Container `bg-primary`; career cards use `StatCard` with their notes as `note`.
- [ ] `SummaryValue`: Actual `LIGHT_CHIP_CLASS`, Weighted outlined (`border border-white/60`), each with `RankText`.
- [ ] `TileKey` legend matches (solid light square, outlined square).
- [ ] tsc and eslint clean.

### Task 3: Results tab and pop-up

**Files:** Modify `src/components/players/results-tab.tsx`, `src/components/leaderboard/player-popup.tsx`

- [ ] Results container `bg-primary`; table header and expanded rows `bg-white/[0.06]`; `FinishTile` uses `LIGHT_CHIP_CLASS`.
- [ ] Pop-up `DialogContent` `bg-primary`; header keeps `bg-primary` with `border-b border-white/10`.
- [ ] tsc, eslint, `npm test`: clean, all pass.
- [ ] Commit the three tasks' files with a pathspec.

### Task 4: Preview check

- [ ] Push `preview/stats-restyle`; after the build, open a pop-up on /statistics and a profile's Results and Stats (Career and Year).
- [ ] Check the Review Focus items at desktop width and at 375px.
