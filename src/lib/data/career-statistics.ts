import { cache } from "react";
import { getPayload } from "payload";

import configPromise from "@/payload.config";
import { getChampionshipHistory } from "@/lib/data/championships";
import { cachedQueryTaggedBy, SCORECARD_HISTORY_TAGS, scorecardsTagFor, slimPlayer } from "@/lib/data-cache";
import { getCompetitionLeaderboardForChampionshipId } from "@/lib/data/scorecards";
import { isConcluded } from "@/lib/leaderboard";
import { mapPlayer } from "@/lib/data/players";
import { allocateStrokes } from "@/lib/scoring";
import {
  assignPositions,
  birdieStreakCategories,
  birdieToBogeyRow,
  eaglesOnPar,
  holesPerEagleRow,
  bounceBack,
  percentageRow,
  rankRates,
  bounceBackNote,
  formatDecimalToPar,
  longestStreak,
  perRoundRow,
  reverseBounceBack,
  type ScoringMode,
} from "@/lib/data/scoring-statistics";
import type { StatCategory, StatRow } from "@/lib/statistics";

/**
 * Holes needed to be ranked on a career rate (Birdie or Better %, Bogey Avoidance, Birdie to Bogey
 * Ratio, Holes per Eagle, the par tables): three rounds' worth. Without it one round's 7/18 led
 * Birdie or Better %, and a withdrawal after one hole led Bogey Avoidance on 0/1.
 */
const CAREER_HOLES_MINIMUM = 54;
const CAREER_HOLES_NOTE = `Ranked from ${CAREER_HOLES_MINIMUM} holes, about three rounds; fewer follow, marked —.`;

/** Completed rounds needed to be ranked on a per-round average (Birdie Average, Stroke Differential), as on the profile's career cards. */
const CAREER_ROUNDS_MINIMUM = 3;

/** About three championships' worth of Bounce Back chances, so one round's 4/8 can't lead a career table. */
const CAREER_BOUNCE_BACK_MINIMUM = 15;
const CAREER_REVERSE_BOUNCE_BACK_MINIMUM = 6;
import type { Player } from "@/types/player";
import type { Player as PayloadPlayer, Venue as PayloadVenue, Scorecard as PayloadScorecard } from "@/payload-types";

/**
 * Career-scoped versions of the per-event stat categories in scoring-statistics.ts -- same
 * StatCategory/StatRow shape (so PlayerStatPanel needs no changes), pooled across every
 * championship a player has real, trustworthy scorecard data for, instead of just one event.
 */

interface HoleInfo {
  par: number;
  si: number;
}

/** Same eligibility rule as getPlayerResults: only a fully concluded year's real scores are trustworthy to pool. */
async function getTrustedChampionshipIds(): Promise<string[]> {
  const history = await getChampionshipHistory();
  const played = history.filter((c) => c.winnerName);
  const checked = await Promise.all(
    played.map(async (c) => {
      const main = await getCompetitionLeaderboardForChampionshipId(c.id, "main");
      return isConcluded(main) ? c.id : undefined;
    }),
  );
  return checked.filter((id): id is string => Boolean(id));
}

interface CareerInputs {
  holeInfosByChampionship: Map<string, HoleInfo[]>;
  scorecardsByChampionship: Map<string, PayloadScorecard[]>;
}

/**
 * Two batched queries covering every trusted year at once, rather than one query per year.
 *
 * Wrapped in React's cache() because the six computeCareer*Categories functions below each
 * call this, and a player profile page renders all six -- so without deduplication a single page
 * load ran this same pair of queries (one of them up to 2000 scorecards at depth 1) six times over.
 * That was most of the ~3.7s those pages were taking. cache() is request-scoped, so this stays a
 * single fetch per render pass with no staleness of its own.
 */
const loadCareerInputs = cache(async function loadCareerInputs(): Promise<CareerInputs> {
  const trustedIds = await getTrustedChampionshipIds();
  if (trustedIds.length === 0) return { holeInfosByChampionship: new Map(), scorecardsByChampionship: new Map() };

  const payload = await getPayload({ config: configPromise });
  const [championships, scorecards] = await Promise.all([
    payload.find({ collection: "championships", where: { id: { in: trustedIds } }, limit: trustedIds.length }),
    payload.find({ collection: "scorecards", where: { championship: { in: trustedIds } }, depth: 1, limit: 2000 }),
  ]);

  const holeInfosByChampionship = new Map<string, HoleInfo[]>(
    championships.docs.map((doc) => {
      const venue = typeof doc.venue === "object" ? (doc.venue as PayloadVenue) : undefined;
      const holeInfos = Array.from({ length: 18 }, (_, i) => ({ par: venue?.holes?.[i]?.par ?? 4, si: venue?.holes?.[i]?.si ?? i + 1 }));
      return [String(doc.id), holeInfos];
    }),
  );

  const scorecardsByChampionship = new Map<string, PayloadScorecard[]>();
  for (const doc of scorecards.docs) {
    const championshipId = String(typeof doc.championship === "object" && doc.championship ? doc.championship.id : doc.championship);
    const list = scorecardsByChampionship.get(championshipId);
    if (list) list.push(doc);
    else scorecardsByChampionship.set(championshipId, [doc]);
  }

  return { holeInfosByChampionship, scorecardsByChampionship };
});

interface PlayerYearScores {
  player: Player;
  championshipId: string;
  scoreByHole: (number | undefined)[];
  /** Holes this card will never score: picked up (no return) or unplayed after a withdrawal. */
  lostHoles: boolean[];
  /** Holes played in one stroke: gross, whatever the mode, as an ace is the shot itself. */
  holesInOne: number;
}

function scoresForMode(mode: ScoringMode, inputs: CareerInputs): PlayerYearScores[] {
  const out: PlayerYearScores[] = [];
  for (const [championshipId, docs] of inputs.scorecardsByChampionship) {
    const holeInfos = inputs.holeInfosByChampionship.get(championshipId) ?? [];
    for (const doc of docs) {
      const payloadPlayer = doc.player as PayloadPlayer;
      const player = mapPlayer(payloadPlayer);
      // The card's own handicap -- see the same note in scoring-statistics.ts. It matters more here:
      // a career spans many years, and reading the player applied one current figure to all of them.
      const handicap = mode === "nett" ? (doc.playingHandicap ?? payloadPlayer.championshipHandicap ?? 0) : 0;
      const strokesReceived = allocateStrokes(handicap, holeInfos);
      const scoreByHole = holeInfos.map((_, i) => {
        const strokes = doc.holes?.[i]?.strokes;
        return strokes == null ? undefined : strokes - strokesReceived[i];
      });
      const lostHoles = holeInfos.map((_, i) => doc.holes?.[i]?.strokes == null && (Boolean(doc.holes?.[i]?.noReturn) || Boolean(doc.withdrawn)));
      const holesInOne = holeInfos.filter((_, i) => doc.holes?.[i]?.strokes === 1).length;
      out.push({ player, championshipId, scoreByHole, lostHoles, holesInOne });
    }
  }
  return out;
}

function groupByPlayer<T extends { player: Player }>(items: T[]): Map<string, { player: Player; entries: T[] }> {
  const byPlayer = new Map<string, { player: Player; entries: T[] }>();
  for (const item of items) {
    const bucket = byPlayer.get(item.player.id);
    if (bucket) bucket.entries.push(item);
    else byPlayer.set(item.player.id, { player: item.player, entries: [item] });
  }
  return byPlayer;
}

/** Field average of the raw score value, computed per (championship, hole) -- never averaged across different courses/years. */
function fieldAverageByChampionship(scores: PlayerYearScores[], holeInfosByChampionship: Map<string, HoleInfo[]>): Map<string, (number | undefined)[]> {
  const byChampionship = new Map<string, PlayerYearScores[]>();
  for (const s of scores) {
    const list = byChampionship.get(s.championshipId);
    if (list) list.push(s);
    else byChampionship.set(s.championshipId, [s]);
  }
  const result = new Map<string, (number | undefined)[]>();
  for (const [championshipId, group] of byChampionship) {
    const holeInfos = holeInfosByChampionship.get(championshipId) ?? [];
    const averages = holeInfos.map((_, i) => {
      const values = group.map((s) => s.scoreByHole[i]).filter((v): v is number => v !== undefined);
      return values.length === 0 ? undefined : values.reduce((a, b) => a + b, 0) / values.length;
    });
    result.set(championshipId, averages);
  }
  return result;
}

/** A completed card's total: every hole scored and none lost. Undefined for a no-return or withdrawal. */
function completedRound(entry: PlayerYearScores): number | undefined {
  if (entry.lostHoles.some(Boolean) || entry.scoreByHole.some((s) => s == null)) return undefined;
  return entry.scoreByHole.reduce<number>((sum, s) => sum + (s ?? 0), 0);
}

/** Each year's field average over its completed rounds, for Stroke Differential. */
function fieldRoundAverageByChampionship(scores: PlayerYearScores[]): Map<string, number> {
  const totals = new Map<string, { sum: number; count: number }>();
  for (const entry of scores) {
    const round = completedRound(entry);
    if (round === undefined) continue;
    const total = totals.get(entry.championshipId) ?? { sum: 0, count: 0 };
    totals.set(entry.championshipId, { sum: total.sum + round, count: total.count + 1 });
  }
  return new Map([...totals].map(([id, { sum, count }]) => [id, sum / count]));
}

async function getCareerScoringCategories(mode: ScoringMode): Promise<StatCategory[]> {
  const inputs = await loadCareerInputs();
  const scores = scoresForMode(mode, inputs);
  if (scores.length === 0) return [];

  const fieldAverages = fieldAverageByChampionship(scores, inputs.holeInfosByChampionship);
  const fieldRoundAverages = fieldRoundAverageByChampionship(scores);

  const parBuckets: Record<3 | 4 | 5, { row: StatRow; chances: number }[]> = { 3: [], 4: [], 5: [] };
  const birdieOrBetterRows: StatRow[] = [];
  const parCountRows: StatRow[] = [];
  const bogeyOrWorseRows: StatRow[] = [];
  const bogeyRows: StatRow[] = [];
  const doubleBogeyOrWorseRows: StatRow[] = [];
  const holeInOneRows: StatRow[] = [];
  const par3EagleRows: StatRow[] = [];
  const strokesGainedRows: StatRow[] = [];
  const bounceBackRows: { row: StatRow; chances: number }[] = [];
  const reverseBounceBackRows: { row: StatRow; chances: number }[] = [];
  const birdieToBogeyRows: { row: StatRow; chances: number }[] = [];
  const birdieOrBetterPercentRows: { row: StatRow; chances: number }[] = [];
  const bogeyAvoidanceRows: { row: StatRow; chances: number }[] = [];
  const eagleRows: StatRow[] = [];
  const holesPerEagleRows: { row: StatRow; chances: number }[] = [];
  const parBirdieRows: Record<3 | 4 | 5, { row: StatRow; chances: number }[]> = { 3: [], 4: [], 5: [] };
  const birdieRows: StatRow[] = [];
  const parEagleRows: Record<4 | 5, StatRow[]> = { 4: [], 5: [] };
  const birdieAverageRows: { row: StatRow; chances: number }[] = [];
  const bogeyAverageRows: { row: StatRow; chances: number }[] = [];
  const roundsInSixtiesRows: StatRow[] = [];
  const strokeDifferentialRows: { row: StatRow; chances: number }[] = [];

  for (const { player, entries } of groupByPlayer(scores).values()) {
    // Pooled over every year: the chances and bounces add up, then the rate is taken once.
    const pooled = { chances: 0, bounced: 0 };
    const pooledReverse = { chances: 0, bounced: 0 };
    for (const entry of entries) {
      const holeInfos = inputs.holeInfosByChampionship.get(entry.championshipId) ?? [];
      const result = bounceBack(entry.scoreByHole, holeInfos);
      const reverse = reverseBounceBack(entry.scoreByHole, holeInfos);
      pooled.chances += result.chances;
      pooled.bounced += result.bounced;
      pooledReverse.chances += reverse.chances;
      pooledReverse.bounced += reverse.bounced;
    }
    if (pooled.chances > 0) bounceBackRows.push({ row: percentageRow(player, pooled.bounced, pooled.chances), chances: pooled.chances });
    if (pooledReverse.chances > 0) {
      reverseBounceBackRows.push({ row: percentageRow(player, pooledReverse.bounced, pooledReverse.chances), chances: pooledReverse.chances });
    }

    const parTotals: Record<3 | 4 | 5, { sum: number; count: number }> = { 3: { sum: 0, count: 0 }, 4: { sum: 0, count: 0 }, 5: { sum: 0, count: 0 } };
    // Birdies or better on each par, out of that par's holes played -- a share, so a no-return's holes count too.
    const parBirdies: Record<3 | 4 | 5, { birdies: number; played: number }> = { 3: { birdies: 0, played: 0 }, 4: { birdies: 0, played: 0 }, 5: { birdies: 0, played: 0 } };
    let eagleCount = 0;
    let birdieCount = 0;
    let birdieOrBetterCount = 0;
    let parCount = 0;
    let bogeyOrWorseCount = 0;
    let bogeyCount = 0;
    let doubleBogeyOrWorseCount = 0;
    let holesInOne = 0;
    let strokesGainedTotal = 0;
    let holesPlayed = 0;
    let strokesGainedYears = 0;
    const parEagles: Record<3 | 4 | 5, number> = { 3: 0, 4: 0, 5: 0 };
    // Per completed round: the averages are only fair over whole cards, as the Main and Scratch are.
    const completed = { rounds: 0, birdies: 0, bogeys: 0, inSixties: 0, differential: 0, differentialRounds: 0 };

    for (const entry of entries) {
      const holeInfos = inputs.holeInfosByChampionship.get(entry.championshipId) ?? [];
      const fieldAverage = fieldAverages.get(entry.championshipId) ?? [];
      holesInOne += entry.holesInOne;
      parEagles[3] += eaglesOnPar(entry.scoreByHole, holeInfos, 3);
      parEagles[4] += eaglesOnPar(entry.scoreByHole, holeInfos, 4);
      parEagles[5] += eaglesOnPar(entry.scoreByHole, holeInfos, 5);
      const round = completedRound(entry);
      if (round !== undefined) {
        completed.rounds += 1;
        completed.birdies += entry.scoreByHole.filter((score, i) => score! - holeInfos[i].par === -1).length;
        // Bogeys only, as Birdie Average counts birdies only: a double bogey isn't one.
        completed.bogeys += entry.scoreByHole.filter((score, i) => score! - holeInfos[i].par === 1).length;
        if (round >= 60 && round <= 69) completed.inSixties += 1;
        const field = fieldRoundAverages.get(entry.championshipId);
        if (field !== undefined) {
          completed.differential += field - round;
          completed.differentialRounds += 1;
        }
      }
      // As in scoring-statistics.ts: a year where a hole was lost (picked up, or withdrawn before it)
      // adds nothing to the totals that hole belongs to, rather than a short total that looks good.
      const lostPar = (par: number) => holeInfos.some((info, i) => info.par === par && entry.lostHoles[i]);
      const countsForStrokesGained = !entry.lostHoles.some(Boolean);
      if (countsForStrokesGained) strokesGainedYears += 1;

      holeInfos.forEach((info, i) => {
        const score = entry.scoreByHole[i];
        if (score == null) return;
        holesPlayed += 1;

        const relative = score - info.par;
        const par = info.par as 3 | 4 | 5;
        if ((par === 3 || par === 4 || par === 5) && !lostPar(par)) {
          parTotals[par].sum += relative;
          parTotals[par].count += 1;
        }

        if (par === 3 || par === 4 || par === 5) {
          parBirdies[par].played += 1;
          if (relative <= -1) parBirdies[par].birdies += 1;
        }
        if (relative <= -2) eagleCount += 1;
        if (relative === -1) birdieCount += 1;
        if (relative <= -1) birdieOrBetterCount += 1;
        else if (relative === 0) parCount += 1;
        else bogeyOrWorseCount += 1;
        if (relative === 1) bogeyCount += 1;
        if (relative >= 2) doubleBogeyOrWorseCount += 1;

        const average = fieldAverage[i];
        if (average !== undefined && countsForStrokesGained) strokesGainedTotal += average - score;
      });
    }

    ([3, 4, 5] as const).forEach((par) => {
      const { sum, count } = parTotals[par];
      if (count === 0) return;
      // An average per hole, not a career total: a total ranked the players with the fewest rounds
      // highest, since every round adds over-par holes to it.
      const perHole = Math.round((sum / count) * 100) / 100;
      parBuckets[par].push({ row: { player, value: perHole, display: `${formatDecimalToPar(perHole)} (${count} holes)` }, chances: holesPlayed });
    });

    if (holesPlayed > 0) birdieRows.push({ player, value: birdieCount, display: String(birdieCount) });
    for (const par of [4, 5] as const) {
      if (parEagles[par] > 0) parEagleRows[par].push({ player, value: parEagles[par], display: String(parEagles[par]) });
    }
    // A nett 1 (or better) on a par 3. Gross, that is a hole in one, which has its own table.
    if (parEagles[3] > 0) par3EagleRows.push({ player, value: parEagles[3], display: String(parEagles[3]) });
    if (completed.rounds > 0) {
      birdieAverageRows.push({ row: perRoundRow(player, completed.birdies, completed.rounds), chances: completed.rounds });
      bogeyAverageRows.push({ row: perRoundRow(player, completed.bogeys, completed.rounds), chances: completed.rounds });
    }
    if (mode === "nett" && completed.inSixties > 0) roundsInSixtiesRows.push({ player, value: completed.inSixties, display: String(completed.inSixties) });
    if (completed.differentialRounds > 0) {
      // PGA Tour's Stroke Differential Field Average: the field's average less his score, per round.
      // Stored negated and shown with a sign, like Strokes Gained, so beating the field reads red.
      const perRound = Math.round((completed.differential / completed.differentialRounds) * 100) / 100;
      strokeDifferentialRows.push({
        row: { player, value: -perRound, display: `${formatDecimalToPar(perRound)} (${completed.differentialRounds} round${completed.differentialRounds === 1 ? "" : "s"})` },
        chances: completed.differentialRounds,
      });
    }

    if (holesPlayed > 0) {
      birdieOrBetterRows.push({ player, value: birdieOrBetterCount, display: String(birdieOrBetterCount) });
      parCountRows.push({ player, value: parCount, display: String(parCount) });
      bogeyOrWorseRows.push({ player, value: bogeyOrWorseCount, display: String(bogeyOrWorseCount) });
      bogeyRows.push({ player, value: bogeyCount, display: String(bogeyCount) });
      doubleBogeyOrWorseRows.push({ player, value: doubleBogeyOrWorseCount, display: String(doubleBogeyOrWorseCount) });
      // Only players who made one, as the eagle tables.
      if (holesInOne > 0) holeInOneRows.push({ player, value: holesInOne, display: String(holesInOne) });
      if (birdieOrBetterCount + bogeyOrWorseCount > 0) {
        birdieToBogeyRows.push({ row: birdieToBogeyRow(player, birdieOrBetterCount, bogeyOrWorseCount), chances: holesPlayed });
      }
      // Shares of the holes actually played, so a no-return's shorter card is measured fairly.
      birdieOrBetterPercentRows.push({ row: percentageRow(player, birdieOrBetterCount, holesPlayed), chances: holesPlayed });
      bogeyAvoidanceRows.push({ row: percentageRow(player, bogeyOrWorseCount, holesPlayed), chances: holesPlayed });
      // Only players who made one: a table of the whole field on nought would say nothing.
      if (eagleCount > 0) {
        eagleRows.push({ player, value: eagleCount, display: String(eagleCount) });
        holesPerEagleRows.push({ row: holesPerEagleRow(player, holesPlayed, eagleCount), chances: holesPlayed });
      }
    }
    ([3, 4, 5] as const).forEach((par) => {
      const { birdies, played } = parBirdies[par];
      if (played > 0) parBirdieRows[par].push({ row: percentageRow(player, birdies, played), chances: holesPlayed });
    });
    if (holesPlayed > 0 && strokesGainedYears > 0) {
      strokesGainedRows.push({ player, value: -strokesGainedTotal, display: formatDecimalToPar(strokesGainedTotal) });
    }
  }

  birdieOrBetterRows.sort((a, b) => b.value - a.value);
  assignPositions(birdieOrBetterRows);
  parCountRows.sort((a, b) => b.value - a.value);
  assignPositions(parCountRows);
  bogeyOrWorseRows.sort((a, b) => b.value - a.value);
  assignPositions(bogeyOrWorseRows);
  strokesGainedRows.sort((a, b) => a.value - b.value);
  assignPositions(strokesGainedRows);
  eagleRows.sort((a, b) => b.value - a.value);
  assignPositions(eagleRows);
  const countTables = [birdieRows, parEagleRows[4], parEagleRows[5], roundsInSixtiesRows, bogeyRows, doubleBogeyOrWorseRows, holeInOneRows, par3EagleRows];
  for (const rows of countTables) {
    rows.sort((a, b) => b.value - a.value);
    assignPositions(rows);
  }

  const label = mode === "nett" ? "Nett" : "Scratch";
  return [
    ...([3, 4, 5] as const).map((par) => ({
      key: `par-${par}-scoring-${mode}`,
      title: `Par ${par} Scoring - ${label}`,
      columnLabel: "PER HOLE",
      rows: rankRates(parBuckets[par], CAREER_HOLES_MINIMUM, "low"),
      useParColoring: true,
      note: `Average to par on each par ${par}. ${CAREER_HOLES_NOTE}`,
    })),
    { key: `most-birdies-or-better-${mode}`, title: `Most Birdies or Better - ${label}`, columnLabel: "TOTAL", rows: birdieOrBetterRows },
    { key: `most-birdies-${mode}`, title: `Most Birdies - ${label}`, columnLabel: "TOTAL", rows: birdieRows, note: "Birdies only; an eagle isn't counted." },
    {
      key: `birdie-average-${mode}`,
      title: `Birdie Average - ${label}`,
      columnLabel: "PER ROUND",
      rows: rankRates(birdieAverageRows, CAREER_ROUNDS_MINIMUM, "high"),
      note: `Birdies per completed round. Ranked from ${CAREER_ROUNDS_MINIMUM} rounds; fewer follow, marked —.`,
    },
    {
      key: `bogey-average-${mode}`,
      title: `Bogey Average - ${label}`,
      columnLabel: "PER ROUND",
      rows: rankRates(bogeyAverageRows, CAREER_ROUNDS_MINIMUM, "low"),
      note: `Bogeys per completed round, doubles and worse not counted. Ranked from ${CAREER_ROUNDS_MINIMUM} rounds; fewer follow, marked —.`,
    },
    ...(mode === "nett"
      ? [
          {
            key: "rounds-in-the-60s-nett",
            title: "Rounds in the 60s - Nett",
            columnLabel: "ROUNDS",
            rows: roundsInSixtiesRows,
            emptyMessage: "No rounds in the 60s.",
            note: "Completed nett rounds of 60 to 69.",
          },
        ]
      : []),
    {
      key: `stroke-differential-${mode}`,
      title: `Stroke Differential - ${label}`,
      columnLabel: "PER ROUND",
      rows: rankRates(strokeDifferentialRows, CAREER_ROUNDS_MINIMUM, "low"),
      useParColoring: true,
      note: `The field's average that year less his score, per completed round. Ranked from ${CAREER_ROUNDS_MINIMUM} rounds; fewer follow, marked —.`,
    },
    { key: `most-pars-${mode}`, title: `Most Pars - ${label}`, columnLabel: "TOTAL", rows: parCountRows },
    { key: `most-bogeys-or-worse-${mode}`, title: `Most Bogeys or Worse - ${label}`, columnLabel: "TOTAL", rows: bogeyOrWorseRows },
    {
      key: `most-bogeys-${mode}`,
      title: `Most Bogeys - ${label}`,
      columnLabel: "TOTAL",
      rows: bogeyRows,
      note: "Bogeys only; a double bogey isn't counted.",
    },
    {
      key: `most-double-bogeys-or-worse-${mode}`,
      title: `Most Double Bogeys or Worse - ${label}`,
      columnLabel: "TOTAL",
      rows: doubleBogeyOrWorseRows,
    },
    { key: `holes-in-one-${mode}`, title: `Holes in One - ${label}`, columnLabel: "TOTAL", rows: holeInOneRows, emptyMessage: "No holes in one." },
    { key: `par-3-eagles-${mode}`, title: `Par 3 Eagles - ${label}`, columnLabel: "TOTAL", rows: par3EagleRows, emptyMessage: "No eagles." },
    {
      key: `bounce-back-${mode}`,
      title: `Bounce Back - ${label}`,
      columnLabel: "RATE",
      rows: rankRates(bounceBackRows, CAREER_BOUNCE_BACK_MINIMUM, "high"),
      note: bounceBackNote(CAREER_BOUNCE_BACK_MINIMUM),
      emptyMessage: `Nobody reached ${CAREER_BOUNCE_BACK_MINIMUM} chances.`,
    },
    {
      key: `reverse-bounce-back-${mode}`,
      title: `Reverse Bounce Back - ${label}`,
      columnLabel: "RATE",
      rows: rankRates(reverseBounceBackRows, CAREER_REVERSE_BOUNCE_BACK_MINIMUM, "low"),
      note: bounceBackNote(CAREER_REVERSE_BOUNCE_BACK_MINIMUM),
      emptyMessage: `Nobody reached ${CAREER_REVERSE_BOUNCE_BACK_MINIMUM} chances.`,
    },
    {
      key: `birdie-to-bogey-ratio-${mode}`,
      title: `Birdie to Bogey Ratio - ${label}`,
      columnLabel: "RATIO",
      rows: rankRates(birdieToBogeyRows, CAREER_HOLES_MINIMUM, "high"),
      note: CAREER_HOLES_NOTE,
    },
    {
      key: `birdie-or-better-percentage-${mode}`,
      title: `Birdie or Better % - ${label}`,
      columnLabel: "RATE",
      rows: rankRates(birdieOrBetterPercentRows, CAREER_HOLES_MINIMUM, "high"),
      note: CAREER_HOLES_NOTE,
    },
    {
      key: `bogey-avoidance-${mode}`,
      title: `Bogey Avoidance - ${label}`,
      columnLabel: "RATE",
      // PGA Tour's Bogey Avoidance: the share of holes at bogey or worse, so lower is better.
      rows: rankRates(bogeyAvoidanceRows, CAREER_HOLES_MINIMUM, "low"),
      note: CAREER_HOLES_NOTE,
    },
    { key: `most-eagles-or-better-${mode}`, title: `Most Eagles or Better - ${label}`, columnLabel: "TOTAL", rows: eagleRows, emptyMessage: "No eagles." },
    {
      key: `holes-per-eagle-${mode}`,
      title: `Holes per Eagle - ${label}`,
      columnLabel: "HOLES",
      rows: rankRates(holesPerEagleRows, CAREER_HOLES_MINIMUM, "low"),
      note: CAREER_HOLES_NOTE,
      emptyMessage: "No eagles.",
    },
    ...([3, 4, 5] as const).map((par) => ({
      key: `par-${par}-birdie-or-better-${mode}`,
      title: `Par ${par} Birdie or Better - ${label}`,
      columnLabel: "RATE",
      rows: rankRates(parBirdieRows[par], CAREER_HOLES_MINIMUM, "high"),
      note: CAREER_HOLES_NOTE,
    })),
    ...([4, 5] as const).map((par) => ({
      key: `par-${par}-eagles-${mode}`,
      title: `Par ${par} Eagles - ${label}`,
      columnLabel: "TOTAL",
      rows: parEagleRows[par],
      emptyMessage: "No eagles.",
    })),
    { key: `strokes-gained-${mode}`, title: `Strokes Gained - ${label}`, columnLabel: "TOTAL", rows: strokesGainedRows, useParColoring: true },
  ];
}

async function computeCareerNettScoringCategories(): Promise<StatCategory[]> {
  return getCareerScoringCategories("nett");
}

async function computeCareerScratchScoringCategories(): Promise<StatCategory[]> {
  return getCareerScoringCategories("scratch");
}

async function getCareerStreakCategoriesForMode(mode: ScoringMode): Promise<StatCategory[]> {
  const inputs = await loadCareerInputs();
  const scores = scoresForMode(mode, inputs);
  if (scores.length === 0) return [];

  const underParRows: StatRow[] = [];
  const parOrBetterRows: StatRow[] = [];
  const parRows: StatRow[] = [];
  const bogeyOrWorseRows: StatRow[] = [];

  for (const { player, entries } of groupByPlayer(scores).values()) {
    let bestUnderPar = 0;
    let bestParOrBetter = 0;
    let bestPar = 0;
    let bestBogeyOrWorse = 0;
    let holesPlayed = 0;

    for (const entry of entries) {
      const holeInfos = inputs.holeInfosByChampionship.get(entry.championshipId) ?? [];
      holesPlayed += entry.scoreByHole.filter((s) => s != null).length;
      // A streak can't span two different rounds -- each year's best run stands on its own, and a
      // player's career figure is simply the best of those, not a run concatenated across years.
      bestUnderPar = Math.max(bestUnderPar, longestStreak(entry.scoreByHole, holeInfos, "under-par"));
      bestParOrBetter = Math.max(bestParOrBetter, longestStreak(entry.scoreByHole, holeInfos, "par-or-better"));
      bestPar = Math.max(bestPar, longestStreak(entry.scoreByHole, holeInfos, "par"));
      bestBogeyOrWorse = Math.max(bestBogeyOrWorse, longestStreak(entry.scoreByHole, holeInfos, "bogey-or-worse"));
    }

    if (holesPlayed === 0) continue;
    // Only players with at least one hole under par: most of the gross field has none.
    if (bestUnderPar > 0) underParRows.push({ player, value: bestUnderPar, display: String(bestUnderPar) });
    parOrBetterRows.push({ player, value: bestParOrBetter, display: String(bestParOrBetter) });
    parRows.push({ player, value: bestPar, display: String(bestPar) });
    bogeyOrWorseRows.push({ player, value: bestBogeyOrWorse, display: String(bestBogeyOrWorse) });
  }

  [underParRows, parOrBetterRows, parRows, bogeyOrWorseRows].forEach((rows) => {
    rows.sort((a, b) => b.value - a.value);
    assignPositions(rows);
  });

  const label = mode === "nett" ? "Nett" : "Scratch";
  return [
    { key: `longest-under-par-streak-${mode}`, title: `Longest ${label} Under Par Streak`, columnLabel: "TOTAL", rows: underParRows, emptyMessage: "No holes under par." },
    { key: `longest-par-or-better-streak-${mode}`, title: `Longest ${label} Par or Better Streak`, columnLabel: "TOTAL", rows: parOrBetterRows },
    { key: `longest-par-streak-${mode}`, title: `Longest ${label} Par Streak`, columnLabel: "TOTAL", rows: parRows },
    { key: `longest-bogey-or-worse-streak-${mode}`, title: `Longest ${label} Bogey or Worse Streak`, columnLabel: "TOTAL", rows: bogeyOrWorseRows },
    ...birdieStreakCategories(
      mode,
      [...groupByPlayer(scores).values()].map(({ player, entries }) => ({
        player,
        rounds: entries.map((entry) => ({ scoreByHole: entry.scoreByHole, holeInfos: inputs.holeInfosByChampionship.get(entry.championshipId) ?? [] })),
      })),
    ),
  ];
}

async function computeCareerStreakCategories(): Promise<StatCategory[]> {
  const [nett, scratch] = await Promise.all([getCareerStreakCategoriesForMode("nett"), getCareerStreakCategoriesForMode("scratch")]);
  return [...nett, ...scratch];
}

interface PlayerSkillEntry {
  player: Player;
  championshipId: string;
  fairwayHitByHole: (boolean | undefined)[];
  girByHole: (boolean | undefined)[];
  puttsByHole: (number | undefined)[];
}

function skillEntries(inputs: CareerInputs): PlayerSkillEntry[] {
  const out: PlayerSkillEntry[] = [];
  for (const [championshipId, docs] of inputs.scorecardsByChampionship) {
    const holeInfos = inputs.holeInfosByChampionship.get(championshipId) ?? [];
    for (const doc of docs) {
      const player = mapPlayer(doc.player as PayloadPlayer);
      // Blank is "not recorded", not "missed" -- see the same note in scoring-statistics.ts.
      const recorded = (v: boolean | null | undefined) => (v == null ? undefined : v);
      const fairwayHitByHole = holeInfos.map((_, i) => (doc.holes?.[i]?.strokes != null ? recorded(doc.holes[i]?.fairwayHit) : undefined));
      const girByHole = holeInfos.map((_, i) => (doc.holes?.[i]?.strokes != null ? recorded(doc.holes[i]?.greenInRegulation) : undefined));
      const puttsByHole = holeInfos.map((_, i) => (doc.holes?.[i]?.strokes != null ? (doc.holes[i]?.putts ?? undefined) : undefined));
      out.push({ player, championshipId, fairwayHitByHole, girByHole, puttsByHole });
    }
  }
  return out;
}

/**
 * Shared hit-rate + field-average-relative "strokes gained" aggregation for a boolean per-hole
 * stat (fairways hit, greens in regulation). `holeIndicesFn` returns the relevant hole subset for
 * a given year (all 18 for GIR, that year's own non-par-3 holes for driving) -- resolved per
 * championship since which holes are par 3 varies by course.
 */
function buildRateAndGainedRows(
  entries: PlayerSkillEntry[],
  holeIndicesFn: (championshipId: string) => number[],
  pick: (entry: PlayerSkillEntry, holeIndex: number) => boolean | undefined,
): { rateRows: StatRow[]; strokesGainedRows: StatRow[] } {
  const byChampionship = new Map<string, PlayerSkillEntry[]>();
  for (const e of entries) {
    const list = byChampionship.get(e.championshipId);
    if (list) list.push(e);
    else byChampionship.set(e.championshipId, [e]);
  }

  const fieldRateByChampionship = new Map<string, Map<number, number>>();
  for (const [championshipId, group] of byChampionship) {
    const rateByHole = new Map<number, number>();
    holeIndicesFn(championshipId).forEach((i) => {
      const values = group
        .map((e) => pick(e, i))
        .filter((v): v is boolean => v !== undefined)
        .map((v): number => (v ? 1 : 0));
      if (values.length > 0) rateByHole.set(i, values.reduce((a, b) => a + b, 0) / values.length);
    });
    fieldRateByChampionship.set(championshipId, rateByHole);
  }

  const rateRows: StatRow[] = [];
  const strokesGainedRows: StatRow[] = [];

  for (const { player, entries: playerEntries } of groupByPlayer(entries).values()) {
    let hit = 0;
    let attempts = 0;
    let gainedTotal = 0;
    let gainedCounted = 0;

    for (const e of playerEntries) {
      const rateByHole = fieldRateByChampionship.get(e.championshipId) ?? new Map<number, number>();
      holeIndicesFn(e.championshipId).forEach((i) => {
        const value = pick(e, i);
        if (value === undefined) return;
        attempts += 1;
        if (value) hit += 1;
        const average = rateByHole.get(i);
        if (average === undefined) return;
        gainedTotal += (value ? 1 : 0) - average;
        gainedCounted += 1;
      });
    }

    if (attempts > 0) rateRows.push({ player, value: hit / attempts, display: `${hit}/${attempts}` });
    if (gainedCounted > 0) strokesGainedRows.push({ player, value: -gainedTotal, display: formatDecimalToPar(gainedTotal) });
  }

  rateRows.sort((a, b) => b.value - a.value);
  assignPositions(rateRows);
  strokesGainedRows.sort((a, b) => a.value - b.value);
  assignPositions(strokesGainedRows);

  return { rateRows, strokesGainedRows };
}

async function computeCareerDrivingCategories(): Promise<StatCategory[]> {
  const inputs = await loadCareerInputs();
  const entries = skillEntries(inputs);
  if (entries.length === 0) return [];

  // Fairways aren't a meaningful concept on Par 3s -- excluded using that year's own venue, since which holes are par 3 varies by course.
  const drivingHoles = (championshipId: string) =>
    (inputs.holeInfosByChampionship.get(championshipId) ?? []).map((info, i) => (info.par !== 3 ? i : -1)).filter((i) => i !== -1);

  const { rateRows, strokesGainedRows } = buildRateAndGainedRows(entries, drivingHoles, (e, i) => e.fairwayHitByHole[i]);

  return [
    { key: "fairways-hit", title: "Fairways Hit", columnLabel: "FAIRWAYS", rows: rateRows },
    { key: "driving-strokes-gained", title: "Driving Strokes Gained", columnLabel: "TOTAL", rows: strokesGainedRows, useParColoring: true },
  ];
}

async function computeCareerApproachCategories(): Promise<StatCategory[]> {
  const inputs = await loadCareerInputs();
  const entries = skillEntries(inputs);
  if (entries.length === 0) return [];

  const allHoles = (championshipId: string) => (inputs.holeInfosByChampionship.get(championshipId) ?? []).map((_, i) => i);
  const { rateRows, strokesGainedRows } = buildRateAndGainedRows(entries, allHoles, (e, i) => e.girByHole[i]);

  return [
    { key: "greens-in-regulation", title: "Greens in Regulation", columnLabel: "GIR", rows: rateRows },
    { key: "approach-strokes-gained", title: "Approach Strokes Gained", columnLabel: "TOTAL", rows: strokesGainedRows, useParColoring: true },
  ];
}

async function computeCareerPuttingCategories(): Promise<StatCategory[]> {
  const inputs = await loadCareerInputs();
  const entries = skillEntries(inputs);
  if (entries.length === 0) return [];

  const byChampionship = new Map<string, PlayerSkillEntry[]>();
  for (const e of entries) {
    const list = byChampionship.get(e.championshipId);
    if (list) list.push(e);
    else byChampionship.set(e.championshipId, [e]);
  }
  const fieldAverageByChampionshipHole = new Map<string, (number | undefined)[]>();
  for (const [championshipId, group] of byChampionship) {
    const holeInfos = inputs.holeInfosByChampionship.get(championshipId) ?? [];
    const averages = holeInfos.map((_, i) => {
      const values = group.map((e) => e.puttsByHole[i]).filter((v): v is number => v !== undefined);
      return values.length === 0 ? undefined : values.reduce((a, b) => a + b, 0) / values.length;
    });
    fieldAverageByChampionshipHole.set(championshipId, averages);
  }

  const puttsRows: StatRow[] = [];
  const strokesGainedRows: StatRow[] = [];

  for (const { player, entries: playerEntries } of groupByPlayer(entries).values()) {
    let totalPutts = 0;
    let holesCounted = 0;
    let gainedTotal = 0;
    let gainedCounted = 0;

    for (const e of playerEntries) {
      const fieldAverage = fieldAverageByChampionshipHole.get(e.championshipId) ?? [];
      e.puttsByHole.forEach((putts, i) => {
        if (putts === undefined) return;
        totalPutts += putts;
        holesCounted += 1;
        const average = fieldAverage[i];
        if (average === undefined) return;
        gainedTotal += average - putts;
        gainedCounted += 1;
      });
    }

    if (holesCounted > 0) puttsRows.push({ player, value: totalPutts, display: String(totalPutts) });
    if (gainedCounted > 0) strokesGainedRows.push({ player, value: -gainedTotal, display: formatDecimalToPar(gainedTotal) });
  }

  puttsRows.sort((a, b) => a.value - b.value);
  assignPositions(puttsRows);
  strokesGainedRows.sort((a, b) => a.value - b.value);
  assignPositions(strokesGainedRows);

  return [
    { key: "putts", title: "Number of Putts", columnLabel: "TOTAL", rows: puttsRows },
    { key: "putting-strokes-gained", title: "Putting Strokes Gained", columnLabel: "TOTAL", rows: strokesGainedRows, useParColoring: true },
  ];
}

interface CareerCategories {
  nett: StatCategory[];
  scratch: StatCategory[];
  streak: StatCategory[];
  driving: StatCategory[];
  approach: StatCategory[];
  putting: StatCategory[];
}

function slimCategories(categories: StatCategory[]): StatCategory[] {
  return categories.map((category) => ({ ...category, rows: category.rows.map((row) => ({ ...row, player: slimPlayer(row.player) })) }));
}

/**
 * All six career tables are computed together and cached as one entry (see src/lib/data-cache.ts).
 * They're identical on every player profile and only change when a scorecard, player, venue or
 * championship is saved, yet each profile render used to recompute them from a 2000-scorecard read.
 * One shared entry also means a cache miss runs loadCareerInputs once rather than six times.
 */
//
// Tagged per year, like the past-year boards it's built from, rather than with the general
// scorecards tag -- so a live score doesn't rebuild it (and its 2000-card read) on the next profile
// view. The years are every championship with a winner, the same set getTrustedChampionshipIds
// starts from. The year being played has no winner until Completed is ticked, and that save expires
// the championships tag, which this carries too -- so the new year joins the career tables then.
// They're also the argument, so a year gaining a winner gives a new cache key regardless.
const getCachedCareerCategoriesFor = cachedQueryTaggedBy(
  "career-categories",
  (yearIds: string[]) => [...SCORECARD_HISTORY_TAGS, ...yearIds.map(scorecardsTagFor)],
  // yearIds is only the cache key and tags; loadCareerInputs works out the same set itself.
  async (_yearIds: string[]): Promise<CareerCategories> => computeCareerCategories(),
);

// cache(): the six getCareer*Categories below are all called in one profile render, at once.
const getCachedCareerCategories = cache(async (): Promise<CareerCategories> => {
  const history = await getChampionshipHistory();
  const yearIds = history.filter((c) => c.winnerName).map((c) => c.id);
  return getCachedCareerCategoriesFor(yearIds);
});

async function computeCareerCategories(): Promise<CareerCategories> {
  const [nett, scratch, streak, driving, approach, putting] = await Promise.all([
    computeCareerNettScoringCategories(),
    computeCareerScratchScoringCategories(),
    computeCareerStreakCategories(),
    computeCareerDrivingCategories(),
    computeCareerApproachCategories(),
    computeCareerPuttingCategories(),
  ]);
  return {
    nett: slimCategories(nett),
    scratch: slimCategories(scratch),
    streak: slimCategories(streak),
    driving: slimCategories(driving),
    approach: slimCategories(approach),
    putting: slimCategories(putting),
  };
}

export async function getCareerNettScoringCategories(): Promise<StatCategory[]> {
  return (await getCachedCareerCategories()).nett;
}

export async function getCareerScratchScoringCategories(): Promise<StatCategory[]> {
  return (await getCachedCareerCategories()).scratch;
}

export async function getCareerStreakCategories(): Promise<StatCategory[]> {
  return (await getCachedCareerCategories()).streak;
}

export async function getCareerDrivingCategories(): Promise<StatCategory[]> {
  return (await getCachedCareerCategories()).driving;
}

export async function getCareerApproachCategories(): Promise<StatCategory[]> {
  return (await getCachedCareerCategories()).approach;
}

export async function getCareerPuttingCategories(): Promise<StatCategory[]> {
  return (await getCachedCareerCategories()).putting;
}
