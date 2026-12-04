# Player statistics restyle (pop-up and profile Results/Stats)

## Why

The player stats look dated: a grey-purple background with yellow tiles. The user wants them more
modern, on the site's navy, following theopen.com's player stats panel (screenshot of the NTT Data
hole panel, December 2026).

## Goals

- Navy (`bg-primary`) background for the leaderboard pop-up's body and the profile's Results and
  Stats tabs, in place of the grey-purple `bg-surface-dark`.
- Cards in a slightly lighter navy with a thin light border, as in the screenshot.
- Each card laid out as a row: its title on the left, its figures across to the right. On a phone,
  the title sits above the figures.
- Figures coloured as the leaderboard colours them, no yellow tiles:
  - to-par figures (Par 3/4/5 scoring, nines, Strokes Gained, Stroke Differential) use the
    round-total pill colours (`scorePillClass`: white with red text under par, dark green level,
    white with navy text over);
  - Birdies or Better and Eagles counts in a red scorecard circle, Bogeys or Worse in a grey
    scorecard square, as on the screenshot;
  - every other figure (counts, rates, streaks, averages, finishes) in a plain light chip.
- Ranks stay beside each figure ("1st", "T3rd"), in the lighter text the screenshot uses.
- Career scoring averages: Actual a solid light chip, Weighted the same chip outlined, with the
  legend under each card changed to match.
- Results tab: navy background, lighter-navy table header and expanded rows, Finishes in plain
  light chips.

## Non-goals

- No change to which stats show, their figures or their ranks.
- The section buttons (Nett Scoring / Scratch Scoring / Streaks, Career / Year, Tournament /
  Course) keep their current pill style with the yellow active state; the screenshot has a yellow
  active tab too.
- The hole-by-hole scorecard grid keeps its colours: it is shared with the leaderboard.
- /statistics and the leaderboard table are not changed.

## Approaches

- A. Navy only: swap the background, keep the yellow tiles and layout. Quick, but looks like today
  recoloured.
- B. Like the screenshot (chosen by the user): navy, lighter-navy cards with the title on the left,
  leaderboard colours and scorecard symbols in place of the yellow tiles.

## Constraints

- Built on top of `preview/streaks-together` (unpushed streaks change to the same panel), so the
  merged Nett/Scratch streak cards get the new look.
- Hand-formatted, lines up to about 150 characters; no Prettier.
- Shown on a Vercel preview branch before anything goes live.

## Left to the builder

- The exact lighter-navy and border shades, chosen to read like the screenshot on the site's navy.
- Chip sizing and spacing, kept consistent between the pop-up and the profile.
