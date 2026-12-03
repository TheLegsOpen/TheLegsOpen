/**
 * A player's own career figures for the Stats tab on his profile: his numbers across every
 * championship he has played, worked out from the same results the Results tab lists, and where
 * each ranks against every other player's.
 */

import { parseTeeTimeMinutes } from "@/lib/data/tee-time-order";

interface RoundResult {
  /** Strokes: nett in the Main, gross in the Scratch. */
  score?: number;
  toPar?: number;
  noReturn?: boolean;
  withdrawn?: boolean;
  /** That year's field average in strokes, in the same competition, for PGA Tour-style weighting. */
  fieldAverage?: number;
}

export interface CareerAverage {
  /** Average score in relation to par, per completed round. */
  average: number;
  rounds: number;
}

/**
 * A career average in strokes, and PGA Tour's weighted version of it (their Scoring Average, stat
 * 120): each round's strokes plus an adjustment of par less that year's field average, so a 90 on
 * a day the field averaged 95 counts for more than a 90 on a day it averaged 85.
 */
export interface StrokeAverage {
  average: number;
  rounds: number;
  /** Only from rounds whose field average is known: a winner's year with no scorecards has none. */
  weighted?: number;
  weightedRounds: number;
}

export interface CareerSummary {
  nett?: StrokeAverage;
  gross?: StrokeAverage;
  subPar?: { nett: SubParRecord; gross: SubParRecord };
  nines?: { nett?: NineAverages; gross?: NineAverages };
  teeTimes?: { nett?: TeeTimeAverages; gross?: TeeTimeAverages };
}

export function average(rounds: (RoundResult | undefined)[]): CareerAverage | undefined {
  // Completed rounds only. A no-return or a withdrawal is not a round's score, and counting the
  // holes it did have would compare a part-card with whole ones.
  const scores = rounds.filter((r): r is RoundResult & { toPar: number } => Boolean(r) && !r!.noReturn && !r!.withdrawn && r!.toPar !== undefined);
  if (scores.length === 0) return undefined;
  return { average: scores.reduce((sum, r) => sum + r.toPar, 0) / scores.length, rounds: scores.length };
}

/** Scoring average to par, nett from the Main, gross from the Scratch: for comparisons across courses whose pars differ. */
export function careerScoringAverage(results: { main: RoundResult; scratch?: RoundResult }[]): { nett?: CareerAverage; gross?: CareerAverage } {
  const summary: { nett?: CareerAverage; gross?: CareerAverage } = {};
  const nett = average(results.map((r) => r.main));
  const gross = average(results.map((r) => r.scratch));
  if (nett) summary.nett = nett;
  if (gross) summary.gross = gross;
  return summary;
}

/** One round's (or nine's) strokes and, when the field's average is known, its adjustment: par less that average. */
interface Scored {
  strokes: number;
  adjustment?: number;
}

function strokeAverage(scores: Scored[]): StrokeAverage | undefined {
  if (scores.length === 0) return undefined;
  const weighted = scores.filter((s): s is Required<Scored> => s.adjustment !== undefined);
  return {
    average: scores.reduce((sum, s) => sum + s.strokes, 0) / scores.length,
    rounds: scores.length,
    weighted: weighted.length > 0 ? weighted.reduce((sum, s) => sum + s.strokes + s.adjustment, 0) / weighted.length : undefined,
    weightedRounds: weighted.length,
  };
}

/** A completed round's strokes and adjustment. A no-return or a withdrawal isn't a round's score. */
function roundScore(round: RoundResult | undefined): Scored | undefined {
  if (!round || round.noReturn || round.withdrawn || round.score === undefined) return undefined;
  const par = round.toPar === undefined ? undefined : round.score - round.toPar;
  return { strokes: round.score, adjustment: par !== undefined && round.fieldAverage !== undefined ? par - round.fieldAverage : undefined };
}

function roundAverage(rounds: (RoundResult | undefined)[]): StrokeAverage | undefined {
  return strokeAverage(rounds.map(roundScore).filter((s): s is Scored => s !== undefined));
}

export interface SubParRecord {
  rounds: number;
  /** Most championships in a row under par, counting only the ones he played. */
  bestStreak: number;
}

function subPar(rounds: (RoundResult | undefined)[]): SubParRecord {
  let count = 0;
  let current = 0;
  let best = 0;
  for (const round of rounds) {
    // Strictly under par. Level par, a no-return or a withdrawal ends a run; a year he didn't play
    // isn't in the list at all, so it doesn't.
    const under = Boolean(round) && !round!.noReturn && !round!.withdrawn && round!.toPar !== undefined && round!.toPar < 0;
    if (under) {
      count += 1;
      current += 1;
      best = Math.max(best, current);
    } else current = 0;
  }
  return { rounds: count, bestStreak: best };
}

/** PGA Tour's Sub-Par Rounds and Best Sub-Par Rounds Streak, nett from the Main and gross from the Scratch. */
export function subParRounds(results: { year: number; main: RoundResult; scratch?: RoundResult }[]): { nett: SubParRecord; gross: SubParRecord } {
  const oldestFirst = [...results].sort((a, b) => a.year - b.year);
  return { nett: subPar(oldestFirst.map((r) => r.main)), gross: subPar(oldestFirst.map((r) => r.scratch)) };
}

interface CardResult extends RoundResult {
  holes?: { holeNumber: number; par: number; value?: number }[];
  /** That year's field average for each nine in strokes, in the same competition. */
  fieldNines?: { front?: number; back?: number };
}

export interface NineAverages {
  front?: StrokeAverage;
  back?: StrokeAverage;
}

const SIDES = [["front", 1], ["back", 10]] as const;

/** A complete nine's strokes and par, or nothing if any of its holes has no score. */
function nineScore(holes: NonNullable<CardResult["holes"]>, first: number): { strokes: number; par: number } | undefined {
  let strokes = 0;
  let par = 0;
  for (let n = first; n < first + 9; n++) {
    const hole = holes.find((h) => h.holeNumber === n);
    if (hole?.value === undefined) return undefined;
    strokes += hole.value;
    par += hole.par;
  }
  return { strokes, par };
}

function sideAverages(cards: (CardResult | undefined)[]): NineAverages {
  const sides: NineAverages = {};
  for (const [side, first] of SIDES) {
    // Every complete nine, as the Statistics page's Best Front 9 and Best Back 9 count them: a
    // no-return's finished front nine is a real front nine. A year with no scorecard has none.
    const nines = cards.flatMap((card): Scored[] => {
      const nine = card?.holes && nineScore(card.holes, first);
      if (!nine) return [];
      const field = card.fieldNines?.[side];
      return [{ strokes: nine.strokes, adjustment: field === undefined ? undefined : nine.par - field }];
    });
    const figure = strokeAverage(nines);
    if (figure) sides[side] = figure;
  }
  return sides;
}

/** Front 9 and back 9 scoring average in strokes, and weighted, nett from the Main and gross from the Scratch. */
export function nineAverages(results: { main: CardResult; scratch?: CardResult }[]): { nett?: NineAverages; gross?: NineAverages } {
  const out: { nett?: NineAverages; gross?: NineAverages } = {};
  const nett = sideAverages(results.map((r) => r.main));
  const gross = sideAverages(results.map((r) => r.scratch));
  if (nett.front || nett.back) out.nett = nett;
  if (gross.front || gross.back) out.gross = gross;
  return out;
}

/**
 * A year's field averages in one competition, to weight each player's figures against: every
 * completed round, and every complete nine (a no-return's included, as for the player's own).
 */
export function fieldAverages(entries: CardResult[]): { round?: number; nines: { front?: number; back?: number } } {
  const mean = (values: number[]) => (values.length > 0 ? values.reduce((sum, v) => sum + v, 0) / values.length : undefined);
  const rounds = entries.map(roundScore).filter((s): s is Scored => s !== undefined);
  const nine = (first: number) => mean(entries.flatMap((e) => (e.holes ? [nineScore(e.holes, first)?.strokes] : [])).filter((n): n is number => n !== undefined));
  return { round: mean(rounds.map((r) => r.strokes)), nines: { front: nine(1), back: nine(10) } };
}

export type TeeHalf = "early" | "late";

/**
 * Which half of that year's field a tee time went out in: the earlier half of the groups or the
 * later. A Legs Open field goes off in one block, anywhere from 10.00 to 2.45, so it's the order
 * within the year that counts, not the clock. The middle group of an odd number is in neither.
 */
export function teeHalf(teeTime: string, fieldTeeTimes: string[]): TeeHalf | undefined {
  const groups = [...new Set(fieldTeeTimes.map(parseTeeTimeMinutes).filter(Number.isFinite))].sort((a, b) => a - b);
  const index = groups.indexOf(parseTeeTimeMinutes(teeTime));
  if (index === -1) return undefined;
  if (index < Math.floor(groups.length / 2)) return "early";
  if (index >= Math.ceil(groups.length / 2)) return "late";
  return undefined;
}

export interface TeeTimeAverages {
  early?: StrokeAverage;
  late?: StrokeAverage;
}

/** PGA Tour's Early and Late Scoring Average, in strokes and weighted, by half of the field rather than morning and afternoon. */
export function teeTimeAverages(
  results: { teeHalf?: TeeHalf; main: RoundResult; scratch?: RoundResult }[],
): { nett?: TeeTimeAverages; gross?: TeeTimeAverages } {
  const out: { nett?: TeeTimeAverages; gross?: TeeTimeAverages } = {};
  for (const [mode, pick] of [["nett", (r: (typeof results)[number]) => r.main], ["gross", (r: (typeof results)[number]) => r.scratch]] as const) {
    const halves: TeeTimeAverages = {};
    for (const half of ["early", "late"] as const) {
      const figure = roundAverage(results.filter((r) => r.teeHalf === half).map(pick));
      if (figure) halves[half] = figure;
    }
    if (halves.early || halves.late) out[mode] = halves;
  }
  return out;
}

/** "+7.4", "-0.3", or "E" for anything that rounds to level. */
export function formatAverageToPar(value: number): string {
  // Rounded on the size and the sign put back, so -0.25 reads -0.3 as +0.25 reads +0.3 (Math.round
  // alone takes -2.5 up to -2).
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * 10)) / 10;
  if (rounded === 0) return "E";
  return rounded > 0 ? `+${rounded.toFixed(1)}` : `-${Math.abs(rounded).toFixed(1)}`;
}

/** "85.8": a stroke average to one place. */
export function formatStrokeAverage(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1);
}

/** A career average is ranked from this many rounds (or nines), so one good year can't top the list. */
export const CAREER_RANK_MINIMUM = 3;

export interface CareerRank {
  position: number;
  tied: boolean;
}

/**
 * Every figure a career summary shows that can be ranked, keyed as the Stats tab looks them up:
 * the averages on their weighted figure, lowest first, from `minimum` weighted rounds, as shown to
 * one place, and on their actual figure as `<key>.actual` from `minimum` rounds; rounds under par
 * most first, among everyone with a completed round.
 */
function rankableFigures(summary: CareerSummary, minimum: number): { key: string; shown: number; order: "low" | "high" }[] {
  const figures: { key: string; shown: number; order: "low" | "high" }[] = [];
  const addAverage = (key: string, figure: StrokeAverage | undefined) => {
    if (figure?.weighted !== undefined && figure.weightedRounds >= minimum) figures.push({ key, shown: Math.round(figure.weighted * 10), order: "low" });
    if (figure && figure.rounds >= minimum) {
      figures.push({ key: `${key}.actual`, shown: Math.round(figure.average * 10), order: "low" });
    }
  };
  addAverage("nett", summary.nett);
  addAverage("gross", summary.gross);
  for (const mode of ["nett", "gross"] as const) {
    for (const side of ["front", "back"] as const) addAverage(`nines.${mode}.${side}`, summary.nines?.[mode]?.[side]);
    for (const half of ["early", "late"] as const) addAverage(`teeTimes.${mode}.${half}`, summary.teeTimes?.[mode]?.[half]);
  }
  if (summary.subPar && (summary.nett?.rounds ?? 0) > 0) {
    figures.push({ key: "subPar.nett", shown: summary.subPar.nett.rounds, order: "high" });
    figures.push({ key: "subPar.gross", shown: summary.subPar.gross.rounds, order: "high" });
  }
  return figures;
}

/** Where each player's career figures rank against everyone else's, by player id and figure key. */
export function rankCareerSummaries(summaries: Map<string, CareerSummary>, minimum = CAREER_RANK_MINIMUM): Map<string, Record<string, CareerRank>> {
  const byKey = new Map<string, { id: string; shown: number; order: "low" | "high" }[]>();
  for (const [id, summary] of summaries) {
    for (const figure of rankableFigures(summary, minimum)) byKey.set(figure.key, [...(byKey.get(figure.key) ?? []), { id, ...figure }]);
  }
  const ranks = new Map<string, Record<string, CareerRank>>();
  for (const [key, entries] of byKey) {
    const better = (a: number, b: number) => (entries[0].order === "low" ? a < b : a > b);
    for (const entry of entries) {
      const position = entries.filter((other) => better(other.shown, entry.shown)).length + 1;
      const tied = entries.some((other) => other !== entry && other.shown === entry.shown);
      ranks.set(entry.id, { ...ranks.get(entry.id), [key]: { position, tied } });
    }
  }
  return ranks;
}

/** Everything the Stats tab's career cards show, from a player's year-by-year results. */
export function careerSummary(
  results: { year: number; teeHalf?: TeeHalf; main: CardResult; scratch?: CardResult }[],
): CareerSummary {
  const summary: CareerSummary = { subPar: subParRounds(results), nines: nineAverages(results), teeTimes: teeTimeAverages(results) };
  const nett = roundAverage(results.map((r) => r.main));
  const gross = roundAverage(results.map((r) => r.scratch));
  if (nett) summary.nett = nett;
  if (gross) summary.gross = gross;
  return summary;
}
