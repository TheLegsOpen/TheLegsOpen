import type { Player } from "@/types/player";

export interface StatRow {
  player: Player;
  value: number;
  display: string;
  position?: number;
  tied?: boolean;
  /** Listed below the ranked players without a place, short of the table's minimum (Bounce Back's chances). */
  unranked?: boolean;
}

export interface StatCategory {
  key: string;
  title: string;
  columnLabel: string;
  rows: StatRow[];
  /** True for to-par-style values (Par Scoring, Strokes Gained) -- colours the tile red/green/blue like the leaderboard's Par column. Plain counts (birdies, pars, bogeys) leave this unset. */
  useParColoring?: boolean;
  /** What an empty table says. Defaults to "Nothing recorded yet.", which is wrong for a finished year that simply had no eagles. */
  emptyMessage?: string;
  /** A line under the full rankings, e.g. the minimum a player needs to be ranked. */
  note?: string;
}

/** The `?year=` value that picks All-time on a statistic's full rankings page. */
export const ALL_TIME = "all";

/**
 * A year is one round, so these rank it as another table already does: Birdie or Better % and Bogey
 * Avoidance are Most Birdies or Better and Most Bogeys or Worse over 18 holes, Holes per Eagle is Most
 * Eagles, and Most Birdies and the Longest Birdie Streak differ from Birdies or Better and the Under
 * Par Streak only by an eagle. Hidden from a year's Statistics; the player cards and All-time, over
 * many rounds, still use them.
 */
const YEAR_DUPLICATE = /^(birdie-or-better-percentage|bogey-avoidance|holes-per-eagle|most-birdies|longest-birdie-streak)-(nett|scratch)$/;

export function withoutYearDuplicates(categories: StatCategory[]): StatCategory[] {
  return categories.filter((c) => !YEAR_DUPLICATE.test(c.key));
}

/**
 * Figures made for a player's Hole scores and Eagles cards only (December 2026), kept off the
 * Statistics pages, which weren't asked to change: Bogeys and Double Bogeys or Worse sit beside the
 * existing Bogeys or Worse there, and holes in one and par-3 eagles are rare enough that the tables
 * are mostly empty.
 */
const PANEL_ONLY = /^(most-bogeys|most-double-bogeys-or-worse|holes-in-one|par-3-eagles)-(nett|scratch)$/;

export function withoutPanelOnly(categories: StatCategory[]): StatCategory[] {
  return categories.filter((c) => !PANEL_ONLY.test(c.key));
}

/** All-time leads Nett and Scratch with the career scoring averages, as a player's Career cards do. */
const ALL_TIME_LEAD = /^(scoring-average|front-9-scoring-average|back-9-scoring-average|early-scoring-average|late-scoring-average|rounds-under-par)-/;

export function orderAllTimeCategories(categories: StatCategory[], mode: "nett" | "scratch"): StatCategory[] {
  const ordered = orderCategories(categories, mode);
  return [...ordered.filter((c) => ALL_TIME_LEAD.test(c.key)), ...ordered.filter((c) => !ALL_TIME_LEAD.test(c.key))];
}

/**
 * The headline scoring stats, which lead the Nett and Scratch tabs in this order; the rest of the
 * tab's stats follow in their own order.
 */
const HEADLINE_SCORING_KEYS = [
  "strokes-gained",
  "best-front-9",
  "best-back-9",
  "most-birdies-or-better",
  "birdie-or-better-percentage",
  "bogey-avoidance",
  "bounce-back",
  "most-eagles-or-better",
];

const GROSS_EAGLE_KEYS = ["most-eagles-or-better-scratch", "holes-per-eagle-scratch", "par-4-eagles-scratch", "par-5-eagles-scratch"];

export function orderCategories(categories: StatCategory[], mode: "nett" | "scratch"): StatCategory[] {
  const headline = HEADLINE_SCORING_KEYS.flatMap((key) => categories.filter((c) => c.key === `${key}-${mode}`));
  return [...headline, ...categories.filter((c) => !headline.includes(c))].filter(
    // A gross eagle is rare enough that most years' scratch eagle cards would read "No eagles.", so
    // they only show in a year that had one. The tables list only players who made an eagle, so
    // empty means none. Still in the explorer either way.
    (c) => !(GROSS_EAGLE_KEYS.includes(c.key) && c.rows.length === 0),
  );
}
