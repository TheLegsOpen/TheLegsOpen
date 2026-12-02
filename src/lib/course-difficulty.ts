import { average, type CareerAverage } from "@/lib/career-summary";
import type { HoleToughnessRow } from "@/lib/data/scoring-statistics";

/**
 * PGA Tour's Toughest Course: the field's scoring average at each venue, to par, over every
 * completed round played there in every year it hosted. Ranked toughest first on nett: the fields
 * differ so much from year to year (ten players one year, thirty-six another) that gross mostly
 * measures who turned up, and nett takes each player's handicap back off. Gross is shown beside it.
 */

interface RoundResult {
  toPar?: number;
  noReturn?: boolean;
  withdrawn?: boolean;
}

export interface CourseDifficulty {
  nett?: CareerAverage;
  gross: CareerAverage;
  /** 1 is the toughest. */
  rank: number;
  tied: boolean;
  /** How many venues are ranked. */
  of: number;
}

export function courseDifficulty(championships: { venueSlug: string; nett: RoundResult[]; gross: RoundResult[] }[]): Map<string, CourseDifficulty> {
  const byVenue = new Map<string, { nett: RoundResult[]; gross: RoundResult[] }>();
  for (const c of championships) {
    const venue = byVenue.get(c.venueSlug) ?? { nett: [], gross: [] };
    venue.nett.push(...c.nett);
    venue.gross.push(...c.gross);
    byVenue.set(c.venueSlug, venue);
  }

  const ranked: { slug: string; nett?: CareerAverage; gross: CareerAverage; shown: number }[] = [];
  for (const [slug, rounds] of byVenue) {
    const gross = average(rounds.gross);
    if (!gross) continue;
    // Ranked on the figure the page shows, so two venues that both read +12.0 are tied.
    const nett = average(rounds.nett);
    ranked.push({ slug, nett, gross, shown: Math.round((nett ?? gross).average * 10) });
  }
  ranked.sort((a, b) => b.shown - a.shown);

  const result = new Map<string, CourseDifficulty>();
  ranked.forEach((venue, i) => {
    const rank = ranked.findIndex((other) => other.shown === venue.shown) + 1;
    const tied = ranked.some((other, j) => j !== i && other.shown === venue.shown);
    result.set(venue.slug, { ...(venue.nett ? { nett: venue.nett } : {}), gross: venue.gross, rank, tied, of: ranked.length });
  });
  return result;
}

export interface ToughHole {
  year: number;
  venueName: string;
  venueSlug: string;
  hole: number;
  par: number;
  yards?: number;
  /** The field's average on the hole to par, nett and gross. */
  nett: number;
  gross?: number;
  /** Every time the hole was played, unfinished cards included. */
  played: number;
  rank: number;
  tied: boolean;
}

/**
 * PGA Tour's Toughest Holes, over every hole of every championship: the field's average to par,
 * toughest first on nett, from every time the hole was played (a no-return's finished holes count).
 * The first `count`, plus any hole level with the last of them on the figure shown.
 */
export function toughestHoles(
  championships: { year: number; venueName: string; venueSlug: string; nett: HoleToughnessRow[]; gross: HoleToughnessRow[] }[],
  count = 10,
): ToughHole[] {
  const holes = championships.flatMap((c) =>
    c.nett.flatMap((row) => {
      if (row.relativeToPar === undefined) return [];
      const gross = c.gross.find((g) => g.holeNumber === row.holeNumber)?.relativeToPar;
      const played = row.eagleOrBetter + row.birdie + row.parCount + row.bogey + row.doubleBogey + row.doubleBogeyPlus;
      return [{ year: c.year, venueName: c.venueName, venueSlug: c.venueSlug, hole: row.holeNumber, par: row.par, yards: row.yards,
        nett: row.relativeToPar, ...(gross !== undefined ? { gross } : {}), played }];
    }),
  );
  // Ranked on the figure the page shows, to two places, so +1.00 and +1.00 are tied.
  const shown = (h: { nett: number }) => Math.round(h.nett * 100);
  holes.sort((a, b) => shown(b) - shown(a) || a.year - b.year || a.hole - b.hole);
  const kept = holes.length <= count ? holes : holes.filter((h) => shown(h) >= shown(holes[count - 1]));
  return kept.map((h) => ({
    ...h,
    rank: holes.findIndex((other) => shown(other) === shown(h)) + 1,
    tied: holes.filter((other) => shown(other) === shown(h)).length > 1,
  }));
}
