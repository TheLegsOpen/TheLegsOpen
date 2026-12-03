import { getPayload } from "payload";

import configPromise from "@/payload.config";
import { getChampionshipHistory } from "@/lib/data/championships";
import { getPlayers } from "@/lib/data/players";
import { getCompetitionLeaderboardForChampionshipId, getAllScorecardParticipation } from "@/lib/data/scorecards";
import { clockLabel, largestLeadOnTheClock, type LeadOnTheClock } from "@/lib/data/round-timeline";
import { getEligibleStablefordChampion, getPlayoffs } from "@/lib/data/playoffs";
import { playerSlug } from "@/lib/utils";
import { championAfterNine, runningTotalsByPlayer } from "@/lib/data/championship-stats";
import { getNettScoringCategories, getToughestHoles } from "@/lib/data/scoring-statistics";
import { getCourseDifficulty } from "@/lib/data/course-difficulty";
import { toughestHoles as rankToughestHoles, type CourseDifficulty, type ToughHole } from "@/lib/course-difficulty";
import type { CompetitionEntry } from "@/lib/data/scorecards";
import type { ChampionshipWinner } from "@/types/championship";
import type { PlayoffResult } from "@/lib/data/playoffs";

/** "Alistair Campbell (-2) beat Bobby Ferguson (E)" -- the deciding tiebreak step's own scores for the winner and the best-placed non-winner, reusing the exact same playoff resolution the live leaderboard shows during play. Undefined if the title genuinely ended up shared (every tiebreak step exhausted, still level). */
function formatPlayoffResult(result: PlayoffResult): string | undefined {
  if (!result.winner || result.steps.length === 0) return undefined;
  const decidingStep = result.steps[result.steps.length - 1];
  const winnerContender = decidingStep.contenders.find((c) => c.player.id === result.winner!.id);
  const runnerUpContender = decidingStep.contenders
    .filter((c) => c.player.id !== result.winner!.id)
    .sort((a, b) => (result.competition === "stableford" ? b.value - a.value : a.value - b.value))[0];
  if (!winnerContender || !runnerUpContender) return undefined;
  return `${result.winner.name} (${winnerContender.display}) beat ${runnerUpContender.player.name} (${runnerUpContender.display})`;
}

/**
 * The first `count` of an already-sorted list, plus everyone level with the last of them: seven
 * champions who won by two shots all show, not the first three to reach the cut.
 */
export function topWithTies<T>(sorted: T[], value: (entry: T) => number, count = 5): T[] {
  if (sorted.length <= count) return sorted;
  const cut = value(sorted[count - 1]);
  let end = count;
  while (end < sorted.length && value(sorted[end]) === cut) end += 1;
  return sorted.slice(0, end);
}

/**
 * The five lowest, plus every player level with the fifth -- so a record held jointly by six
 * players shows all six. Ties are ordered by year.
 */
export function lowestWithEveryHolder(entries: ScoreEntry[], count = 5): ScoreEntry[] {
  const sorted = [...entries].sort((a, b) => a.value - b.value || a.year - b.year || a.name.localeCompare(b.name));
  return topWithTies(sorted, (e) => e.value, count);
}

/** Below this a Venue's totalPar reflects an incomplete hole setup, not a genuine course par — see Championships.scoreToPar admin note. */
const MIN_COMPETITOR_AGE = 14;

export interface ChampionEntry {
  year: number;
  name: string;
  country?: string;
  venueName: string;
  slug?: string;
  /** Main/Scratch: nett/gross total for the round. Stableford: points. */
  score?: number;
  /** Main/Scratch only -- Stableford has no par-relative equivalent. */
  scoreToPar?: number;
}

export interface VictoryCount {
  name: string;
  country?: string;
  count: number;
  years: number[];
}

export interface MarginEntry {
  year: number;
  name: string;
  venueName: string;
  margin: number;
}

export interface YearVenueEntry {
  year: number;
  name: string;
  venueName: string;
}

export interface PlayoffRecordEntry extends YearVenueEntry {
  /** e.g. "Alistair Campbell (-2) beat Bobby Ferguson (E)" -- undefined if the title ended up genuinely shared. */
  result?: string;
}

export interface ScoreEntry {
  year: number;
  name: string;
  venueName: string;
  value: number;
}

export interface ComebackEntry {
  year: number;
  name: string;
  venueName: string;
  deficit: number;
}

export interface LargestLeadEntry {
  year: number;
  name: string;
  venueName: string;
  margin: number;
  afterHole: number;
  /** Clock time the board showed it, e.g. "12:29" -- absent for a year stored before this was
   * measured on the clock, where only the hole number was ever recorded. */
  at?: string;
}

export interface DecadeSpanEntry {
  name: string;
  decades: number[];
  years: number[];
}

export interface AppearanceLeader {
  name: string;
  slug?: string;
  countryCode: string;
  appearances: number;
}

export interface AgeBreakdown {
  years: number;
  months: number;
  days: number;
  /** Exact age in days — used to break ties between two ages that round to the same years/months/days display. */
  totalDays: number;
}

export interface AgeEntry {
  year: number;
  name: string;
  age: AgeBreakdown;
}

export interface CompetitorAgeEntry {
  name: string;
  slug?: string;
  age: AgeBreakdown;
}

export interface CourseHostCount {
  venueName: string;
  count: number;
  years: number[];
}

export interface ToughCourseEntry extends CourseDifficulty {
  venueName: string;
  venueSlug: string;
  years: number[];
}

export interface InternationalWinnerEntry {
  year: number;
  name: string;
  country: string;
}

export interface RecordsData {
  championsMain: ChampionEntry[];
  championsStableford: ChampionEntry[];
  championsScratch: ChampionEntry[];
  mostVictoriesMain: VictoryCount[];
  mostVictoriesStableford: VictoryCount[];
  mostVictoriesScratch: VictoryCount[];
  largestMargin: MarginEntry[];
  playoffs: PlayoffRecordEntry[];
  wonOnDebut: YearVenueEntry[];
  mostAppearancesBeforeFirstVictory: { year: number; name: string; appearances: number }[];
  threeDecadeChampions: DecadeSpanEntry[];
  ledOutrightAfter9: YearVenueEntry[];
  lowestWinningToPar: ScoreEntry[];
  /** The same records in strokes, alongside the to-par ones: nett for the Main, gross for the Scratch. */
  lowestWinningScore: ScoreEntry[];
  lowestRunnerUpScore: ScoreEntry[];
  lowestFrontNineScore: ScoreEntry[];
  lowestBackNineScore: ScoreEntry[];
  lowestScratchScore: ScoreEntry[];
  lowestScratchToPar: ScoreEntry[];
  greatestComebackAfter9: ComebackEntry[];
  largestLeadByAnyPlayer: LargestLeadEntry[];
  mostAppearances: AppearanceLeader[];
  lowestRunnerUpTotal: ScoreEntry[];
  lowestFrontNine: ScoreEntry[];
  lowestBackNine: ScoreEntry[];
  oldestChampion: AgeEntry[];
  youngestChampion: AgeEntry[];
  oldestCompetitor: CompetitorAgeEntry[];
  youngestCompetitor: CompetitorAgeEntry[];
  courseHostCounts: CourseHostCount[];
  /** The five toughest venues on nett: the same ranking as each venue page's Course Difficulty. */
  toughestCourses: ToughCourseEntry[];
  toughestHoles: ToughHole[];
  internationalWinners: InternationalWinnerEntry[];
}

function victoryCounts(entries: { name: string; country?: string; year: number }[]): VictoryCount[] {
  const byName = new Map<string, VictoryCount>();
  for (const entry of entries) {
    const existing = byName.get(entry.name);
    if (existing) {
      existing.count += 1;
      existing.years.push(entry.year);
    } else {
      byName.set(entry.name, { name: entry.name, country: entry.country, count: 1, years: [entry.year] });
    }
  }
  return Array.from(byName.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function isConcluded(entries: CompetitionEntry[]): boolean {
  const started = entries.filter((e) => e.started);
  return started.length > 0 && started.every((e) => e.thru === "F");
}

/** Joint winner/runner-up names, comma-separated, for the rare case a group is still tied. */
function namesFor(entries: CompetitionEntry[], position: number): { names: string; country?: string; playerId?: string } {
  const group = entries.filter((e) => e.position === position);
  return {
    names: group.map((e) => e.player.name).join(", "),
    country: group[0]?.player.country,
    playerId: group.length === 1 ? group[0].player.id : undefined,
  };
}

/** Precise calendar age (years/months/days) as of a given date, plus a totalDays figure for exact tie-breaking between two ages that round to the same number of years. */
function ageAt(dobIso: string, atIso: string): AgeBreakdown {
  const dob = new Date(dobIso);
  const at = new Date(atIso);

  let years = at.getFullYear() - dob.getFullYear();
  let months = at.getMonth() - dob.getMonth();
  let days = at.getDate() - dob.getDate();

  if (days < 0) {
    months -= 1;
    const daysInPrevMonth = new Date(at.getFullYear(), at.getMonth(), 0).getDate();
    days += daysInPrevMonth;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const totalDays = Math.round((at.getTime() - dob.getTime()) / 86_400_000);
  return { years, months, days, totalDays };
}

export function formatAge({ years, months, days }: AgeBreakdown): string {
  return `${years}y ${months}m ${days}d`;
}

/** The manual `championAgeAtWin` fallback only ever stores whole years, so it's approximated to a breakdown for display/sort consistency with the precise DOB-based figure. */
function wholeYearsAge(years: number): AgeBreakdown {
  return { years, months: 0, days: 0, totalDays: years * 365.25 };
}

/** Auto-derived facts for a single concluded championship, computed straight from that year's real scorecards — nothing here is hand-entered. */
export interface AutoFacts {
  stablefordWinnerName?: string;
  stablefordWinnerCountry?: string;
  stablefordWinnerScore?: number;
  scratchWinnerName?: string;
  scratchWinnerCountry?: string;
  scratchWinnerScore?: number;
  scratchWinnerScoreToPar?: number;
  runnerUpName?: string;
  runnerUpScore?: number;
  runnerUpToPar?: number;
  marginStrokes?: number;
  ledOutrightAfter9: boolean;
  deficitAfter9?: number;
  largestLead?: LeadOnTheClock;
  /** The Main competition's own tiebreak resolution, when it needed one -- reused by the Records "Playoffs" list so it doesn't have to re-derive the same playoff a second time. */
  mainPlayoffResult?: PlayoffResult;
}

export async function computeAutoFacts(championship: ChampionshipWinner): Promise<AutoFacts | undefined> {
  const [main, stableford, scratch, playoffResults] = await Promise.all([
    getCompetitionLeaderboardForChampionshipId(championship.id, "main"),
    getCompetitionLeaderboardForChampionshipId(championship.id, "stableford"),
    getCompetitionLeaderboardForChampionshipId(championship.id, "scratch"),
    getPlayoffs(championship.id),
  ]);
  if (!isConcluded(main)) return undefined;

  // Scratch is a separate competition from Main and doesn't depend on which Main player eventually
  // took the title, so its winner/score resolve regardless of a Main-side tie.
  const scratchPlayoff = playoffResults.find((r) => r.competition === "scratch");

  // Stableford excludes the Main champion, whether or not the raw Stableford leaderboard's own top
  // spot happened to involve a tie -- getEligibleStablefordChampion re-derives the winner from raw
  // scores so it's correct in both the tied and outright cases (see its own doc comment).
  const stablefordWinnerEntry = getEligibleStablefordChampion(main, stableford);
  const stablefordWinner = stablefordWinnerEntry
    ? { names: stablefordWinnerEntry.player.name, country: stablefordWinnerEntry.player.country }
    : namesFor(stableford, 1);
  const stablefordWinnerScore = stablefordWinnerEntry?.score ?? stableford.find((e) => e.position === 1)?.score;

  const scratchWinnerEntry = scratchPlayoff?.winner
    ? scratch.find((e) => e.player.id === scratchPlayoff.winner!.id)
    : scratch.find((e) => e.position === 1);
  const scratchWinner = scratchPlayoff?.winner
    ? { names: scratchWinnerEntry?.player.name ?? "", country: scratchWinnerEntry?.player.country }
    : namesFor(scratch, 1);

  // Largest lead is the one record here that asks what the leaderboard showed rather than how two
  // rounds compare, so it's measured on the clock -- see largestLeadOnTheClock. The two after-nine
  // records below stay hole-for-hole, deliberately: they ask about the rounds.
  const largestLead = largestLeadOnTheClock(main);

  const winner = main.find((e) => e.position === 1);
  // Runner-up/margin genuinely need the raw scorecards to independently agree on who's 1st and
  // 2nd -- when the top of the board is tied (a real playoff would need extra holes this data
  // model doesn't have), guessing which tied player is "the runner-up" risks misattributing a
  // real result. So those two stay gated on the raw data confirming the officially recorded
  // winner, falling back to the manual fields for that year instead.
  const mainWinnerConfirmed = Boolean(winner && !winner.tied && winner.player.name === championship.winnerName);

  let runnerUp: ReturnType<typeof namesFor> = { names: "" };
  let runnerUpMain: CompetitionEntry | undefined;
  let marginStrokes: number | undefined;
  let runnerUpToPar: number | undefined;

  if (mainWinnerConfirmed && winner) {
    runnerUp = namesFor(main, 2);
    // The runner-up's own Main total, which is what the record means and what the field on
    // Championships says it holds. This used to read the same player's entry off the SCRATCH board,
    // so the Records page showed a nett runner-up beside a gross score -- 2026 read 91 for Stevie
    // Connelly, his gross, where his Main total was 77.
    runnerUpMain = runnerUp.playerId ? main.find((e) => e.player.id === runnerUp.playerId) : undefined;
    runnerUpToPar = main.find((e) => e.position === 2)?.toPar;
    marginStrokes = winner.toPar !== undefined && runnerUpToPar !== undefined ? runnerUpToPar - winner.toPar : undefined;
  }

  // Front-9 lead/comeback, by contrast, doesn't need the raw data to resolve who's 1st -- it just
  // needs to know who the confirmed champion IS (championship.winnerName, already resolved via
  // playoff where needed) and look up their own hole-9 cumulative, regardless of whether their
  // final 18-hole position was tied. This is what was wrongly gated behind mainWinnerConfirmed
  // before, blanking every playoff year's front-9 story (and the Records "Greatest Comeback" list)
  // even though the champion is known with certainty.
  let ledOutrightAfter9 = false;
  let deficitAfter9: number | undefined;
  const championEntry = main.find((e) => e.player.name === championship.winnerName);
  if (championEntry) {
    const afterNine = championAfterNine(runningTotalsByPlayer(main), championEntry.player.id);
    ledOutrightAfter9 = afterNine.ledOutright;
    deficitAfter9 = afterNine.deficit;
  }

  return {
    stablefordWinnerName: stablefordWinner.names || undefined,
    stablefordWinnerCountry: stablefordWinner.country,
    stablefordWinnerScore,
    scratchWinnerName: scratchWinner.names || undefined,
    scratchWinnerCountry: scratchWinner.country,
    scratchWinnerScore: scratchWinnerEntry?.score,
    scratchWinnerScoreToPar: scratchWinnerEntry?.toPar,
    runnerUpName: runnerUp.names || undefined,
    runnerUpScore: runnerUpMain?.score,
    runnerUpToPar,
    marginStrokes,
    ledOutrightAfter9,
    deficitAfter9,
    largestLead,
    mainPlayoffResult: playoffResults.find((r) => r.competition === "main"),
  };
}

export async function getRecords(): Promise<RecordsData> {
  const [history, players, participation, difficulty] = await Promise.all([
    getChampionshipHistory(),
    getPlayers(),
    getAllScorecardParticipation(),
    getCourseDifficulty(),
  ]);

  const payload = await getPayload({ config: configPromise });
  const playerDocs = await payload.find({ collection: "players", limit: 500, depth: 0 });
  const dobById = new Map(playerDocs.docs.map((p) => [String(p.id), p.dateOfBirth ?? undefined]));

  const played: (ChampionshipWinner & { winnerName: string })[] = history.filter(
    (c): c is ChampionshipWinner & { winnerName: string } => Boolean(c.winnerName),
  );

  // Every hole of every championship, nett and gross, for Toughest Holes.
  const holesByYear = await Promise.all(
    history
      .filter((c) => c.completed)
      .map(async (c) => {
        const [nett, gross] = await Promise.all([getToughestHoles("nett", c.id), getToughestHoles("scratch", c.id)]);
        return { year: c.year, venueName: c.venueName, venueSlug: c.venueSlug, nett, gross };
      }),
  );
  // The top eighteen holes, one for every hole on a card, and the top five courses; a tie at the
  // cut is kept whole, as everywhere on this page.
  const toughestHoles = rankToughestHoles(holesByYear, 18);

  const toughestCourses: ToughCourseEntry[] = [...difficulty]
    .map(([venueSlug, d]) => {
      const hosted = history.filter((c) => c.venueSlug === venueSlug && c.completed);
      return { ...d, venueSlug, venueName: hosted[0]?.venueName ?? venueSlug, years: hosted.map((c) => c.year).sort((a, b) => a - b) };
    })
    .sort((a, b) => a.rank - b.rank || a.venueName.localeCompare(b.venueName))
    .filter((c) => c.rank <= 5);

  // Each year's par for the front and back nine, to turn a nine's score to par back into strokes.
  const ninePars = new Map(
    holesByYear.map((y) => {
      const parOf = (from: number, to: number) => y.nett.filter((h) => h.holeNumber >= from && h.holeNumber <= to).reduce((sum, h) => sum + h.par, 0);
      return [y.year, { front: parOf(1, 9), back: parOf(10, 18) }] as const;
    }),
  );

  const autoFactsByYear = new Map<number, AutoFacts>();
  const frontNines: ScoreEntry[] = [];
  const backNines: ScoreEntry[] = [];
  const frontNineScores: ScoreEntry[] = [];
  const backNineScores: ScoreEntry[] = [];
  // Every completed gross round, not only each year's Scratch winner: a 77 that finished second
  // in a year someone shot 74 is still among the lowest gross rounds ever.
  const grossScores: ScoreEntry[] = [];
  const grossToPar: ScoreEntry[] = [];
  await Promise.all(
    played.map(async (c) => {
      const [facts, nettCategories, scratchBoard] = await Promise.all([
        computeAutoFacts(c),
        getNettScoringCategories(c.id),
        getCompetitionLeaderboardForChampionshipId(c.id, "scratch"),
      ]);
      if (facts) autoFactsByYear.set(c.year, facts);
      for (const e of scratchBoard) {
        if (e.noReturn || e.withdrawn || e.score === undefined || e.toPar === undefined) continue;
        grossScores.push({ year: c.year, name: e.player.name, venueName: c.venueName, value: e.score });
        grossToPar.push({ year: c.year, name: e.player.name, venueName: c.venueName, value: e.toPar });
      }
      // Every player's nett nine, the same figures as the Statistics page's Best Front 9 and Best
      // Back 9 for that year -- a no-return's completed nine included.
      const pars = ninePars.get(c.year);
      for (const [key, into, strokesInto, par] of [
        ["best-front-9-nett", frontNines, frontNineScores, pars?.front],
        ["best-back-9-nett", backNines, backNineScores, pars?.back],
      ] as const) {
        for (const row of nettCategories.find((cat) => cat.key === key)?.rows ?? []) {
          into.push({ year: c.year, name: row.player.name, venueName: c.venueName, value: row.value });
          if (par) strokesInto.push({ year: c.year, name: row.player.name, venueName: c.venueName, value: row.value + par });
        }
      }
    }),
  );

  const championsMain: ChampionEntry[] = played.map((c) => ({
    year: c.year,
    name: c.winnerName,
    country: c.winnerCountry,
    venueName: c.venueName,
    slug: c.winnerPlayerSlug,
    score: c.winningScore,
    scoreToPar: c.scoreToPar,
  }));

  const championsStableford: ChampionEntry[] = played
    .map((c): ChampionEntry | undefined => {
      const auto = autoFactsByYear.get(c.year);
      const name = auto?.stablefordWinnerName ?? c.stablefordWinnerName;
      const country = auto?.stablefordWinnerCountry ?? c.stablefordWinnerCountry;
      return name ? { year: c.year, name, country, venueName: c.venueName, score: auto?.stablefordWinnerScore } : undefined;
    })
    .filter((c): c is ChampionEntry => Boolean(c));

  const championsScratch: ChampionEntry[] = played
    .map((c): ChampionEntry | undefined => {
      const auto = autoFactsByYear.get(c.year);
      const name = auto?.scratchWinnerName ?? c.scratchWinnerName;
      const country = auto?.scratchWinnerCountry ?? c.scratchWinnerCountry;
      return name
        ? { year: c.year, name, country, venueName: c.venueName, score: auto?.scratchWinnerScore, scoreToPar: auto?.scratchWinnerScoreToPar }
        : undefined;
    })
    .filter((c): c is ChampionEntry => Boolean(c));

  const mostVictoriesMain = victoryCounts(championsMain);
  const mostVictoriesStableford = victoryCounts(championsStableford);
  const mostVictoriesScratch = victoryCounts(championsScratch);

  const largestMarginAll: MarginEntry[] = played
    .map((c) => {
      const auto = autoFactsByYear.get(c.year);
      const margin = auto ? auto.marginStrokes : Number(c.margin);
      return { year: c.year, name: c.winnerName, venueName: c.venueName, margin };
    })
    .filter((entry): entry is MarginEntry => Number.isFinite(entry.margin))
    .sort((a, b) => b.margin - a.margin);
  const largestMargin = topWithTies(largestMarginAll, (e) => e.margin);

  // c.margin is set to "Playoff" (by computeChampionshipAutoStats, tie-aware via the real
  // playoffs resolution) whenever the Main competition needed a tiebreak -- checking it directly
  // works for every year regardless of whether computeAutoFacts also has an entry for it (that
  // function returns partial facts even for a tied/playoff year now, so "has auto facts" is no
  // longer a reliable proxy for "wasn't a playoff").
  const playoffs: PlayoffRecordEntry[] = played
    .filter((c) => c.margin?.toLowerCase() === "playoff")
    .map((c) => {
      const result = autoFactsByYear.get(c.year)?.mainPlayoffResult;
      return { year: c.year, name: c.winnerName, venueName: c.venueName, result: result ? formatPlayoffResult(result) : undefined };
    });

  const yearById = new Map(played.map((c) => [c.id, c.year]));

  function appearancesBefore(playerId: string, year: number, previousOpensBase: number): number {
    const priorDigitalYears = new Set(
      participation
        .filter((p) => p.playerId === playerId && p.started && (yearById.get(p.championshipId) ?? Infinity) < year)
        .map((p) => p.championshipId),
    );
    return previousOpensBase + priorDigitalYears.size;
  }

  const playersById = new Map(players.map((p) => [String(p.id), p]));

  // Auto-derived the same way as mostAppearancesBeforeFirstVictory below: previousOpens (the
  // hand-maintained pre-digital baseline) plus real digital-era appearances before this year.
  // Falls back to the manual wonOnDebut checkbox only when the winner isn't digitally tracked at
  // all (no winnerPlayerId to look up), since there's nothing to compute in that case.
  const wonOnDebut: YearVenueEntry[] = played
    .filter((c) => {
      if (c.winnerPlayerId) {
        const base = playersById.get(c.winnerPlayerId)?.previousOpens ?? 0;
        return appearancesBefore(c.winnerPlayerId, c.year, base) === 0;
      }
      return Boolean(c.wonOnDebut);
    })
    .map((c) => ({ year: c.year, name: c.winnerName, venueName: c.venueName }));

  // "Before his FIRST victory" -- so a champion belongs here once, for the year he broke through,
  // and not again for anything he won afterwards. Keyed on the player where one is linked, since
  // the field has had two Burnses and two Watters and a name is not an identity.
  const firstVictoryKeyYear = new Map<string, number>();
  for (const c of played) {
    const key = c.winnerPlayerId ?? c.winnerName;
    const earliest = firstVictoryKeyYear.get(key);
    if (earliest === undefined || c.year < earliest) firstVictoryKeyYear.set(key, c.year);
  }

  const firstVictoryAppearances = played
    .filter((c) => firstVictoryKeyYear.get(c.winnerPlayerId ?? c.winnerName) === c.year)
    .map((c) => {
      if (c.winnerPlayerId) {
        const base = playersById.get(c.winnerPlayerId)?.previousOpens ?? 0;
        return { year: c.year, name: c.winnerName, appearances: appearancesBefore(c.winnerPlayerId, c.year, base) };
      }
      return c.priorAppearances !== undefined ? { year: c.year, name: c.winnerName, appearances: c.priorAppearances } : undefined;
    })
    .filter((e): e is { year: number; name: string; appearances: number } => Boolean(e) && e!.appearances > 0)
    .sort((a, b) => b.appearances - a.appearances);
  const mostAppearancesBeforeFirstVictory = topWithTies(firstVictoryAppearances, (e) => e.appearances);

  const decadesByName = new Map<string, { years: number[]; decades: Set<number> }>();
  for (const c of championsMain) {
    const decade = Math.floor(c.year / 10) * 10;
    const existing = decadesByName.get(c.name);
    if (existing) {
      existing.years.push(c.year);
      existing.decades.add(decade);
    } else {
      decadesByName.set(c.name, { years: [c.year], decades: new Set([decade]) });
    }
  }
  const threeDecadeChampions: DecadeSpanEntry[] = Array.from(decadesByName.entries())
    .filter(([, v]) => v.decades.size >= 3)
    .map(([name, v]) => ({ name, decades: Array.from(v.decades).sort(), years: v.years.sort((a, b) => a - b) }));

  const ledOutrightAfter9: YearVenueEntry[] = played
    .filter((c) => autoFactsByYear.get(c.year)?.ledOutrightAfter9 ?? c.ledOutrightAfter9)
    .map((c) => ({ year: c.year, name: c.winnerName, venueName: c.venueName }));

  const lowestWinningToParAll: ScoreEntry[] = played
    .filter((c) => c.scoreToPar !== undefined)
    .map((c) => ({ year: c.year, name: c.winnerName, venueName: c.venueName, value: c.scoreToPar! }))
    .sort((a, b) => a.value - b.value);
  const lowestWinningToPar = topWithTies(lowestWinningToParAll, (e) => e.value);

  // In strokes, beside the to-par record: the courses' pars differ, so the two can disagree.
  const lowestWinningScore = lowestWithEveryHolder(
    played.filter((c) => c.winningScore !== undefined).map((c) => ({ year: c.year, name: c.winnerName, venueName: c.venueName, value: c.winningScore! })),
  );

  const lowestScratchScore = lowestWithEveryHolder(grossScores);
  const lowestScratchToPar = lowestWithEveryHolder(grossToPar);

  const comebacksAll: ComebackEntry[] = played
    .map((c) => {
      const auto = autoFactsByYear.get(c.year);
      const deficit = auto ? auto.deficitAfter9 : c.deficitAfter9;
      return deficit !== undefined && deficit > 0 ? { year: c.year, name: c.winnerName, venueName: c.venueName, deficit } : undefined;
    })
    .filter((e): e is ComebackEntry => Boolean(e))
    .sort((a, b) => b.deficit - a.deficit);
  const greatestComebackAfter9 = topWithTies(comebacksAll, (e) => e.deficit);

  const largestLeadsAll: LargestLeadEntry[] = played
    .map((c) => {
      const auto = autoFactsByYear.get(c.year)?.largestLead;
      if (auto) return { year: c.year, name: auto.holderName, venueName: c.venueName, margin: auto.margin, afterHole: auto.afterHole, at: clockLabel(auto.atMinutes) };
      if (c.largestLeadHolderName && c.largestLeadMargin !== undefined) {
        return { year: c.year, name: c.largestLeadHolderName, venueName: c.venueName, margin: c.largestLeadMargin, afterHole: c.largestLeadAfterHole ?? 0 };
      }
      return undefined;
    })
    .filter((e): e is LargestLeadEntry => Boolean(e))
    .sort((a, b) => b.margin - a.margin);
  const largestLeadByAnyPlayer = topWithTies(largestLeadsAll, (e) => e.margin);

  const appearanceLeadersAll: AppearanceLeader[] = players
    .map((p) => {
      const digitalYears = new Set(
        participation.filter((part) => part.playerId === String(p.id) && part.started).map((part) => part.championshipId),
      );
      return { name: p.name, slug: playerSlug(p), countryCode: p.countryCode, appearances: p.previousOpens + digitalYears.size };
    })
    .filter((p) => p.appearances > 0)
    .sort((a, b) => b.appearances - a.appearances);
  const mostAppearances = topWithTies(appearanceLeadersAll, (e) => e.appearances);

  const runnerUpTotalsAll: ScoreEntry[] = played
    .map((c) => {
      const auto = autoFactsByYear.get(c.year);
      const name = auto?.runnerUpName ?? c.runnerUpName;
      // To par, not in strokes: the courses' pars run from 69 to 73, so strokes ranked Howieson's 71 at
      // par-70 Panmure level with Spiers's 71 at par-72 Blairgowrie, two shots better. A year without
      // the scorecards to say takes the par from its own winning score.
      const par = c.winningScore !== undefined && c.scoreToPar !== undefined ? c.winningScore - c.scoreToPar : undefined;
      const value = auto?.runnerUpToPar ?? (c.runnerUpScore !== undefined && par !== undefined ? c.runnerUpScore - par : undefined);
      return name && value !== undefined ? { year: c.year, name, venueName: c.venueName, value } : undefined;
    })
    .filter((e): e is ScoreEntry => Boolean(e))
    .sort((a, b) => a.value - b.value);
  const lowestRunnerUpTotal = topWithTies(runnerUpTotalsAll, (e) => e.value);

  // The runner-up's nett strokes: the round to par plus the course's par, else the stored score.
  const lowestRunnerUpScore = lowestWithEveryHolder(
    played.flatMap((c) => {
      const auto = autoFactsByYear.get(c.year);
      const name = auto?.runnerUpName ?? c.runnerUpName;
      const par = c.winningScore !== undefined && c.scoreToPar !== undefined ? c.winningScore - c.scoreToPar : undefined;
      const value = auto?.runnerUpToPar !== undefined && par !== undefined ? auto.runnerUpToPar + par : (auto?.runnerUpScore ?? c.runnerUpScore);
      return name && value !== undefined ? [{ year: c.year, name, venueName: c.venueName, value }] : [];
    }),
  );

  const lowestFrontNine = lowestWithEveryHolder(frontNines);
  const lowestBackNine = lowestWithEveryHolder(backNines);
  const lowestFrontNineScore = lowestWithEveryHolder(frontNineScores);
  const lowestBackNineScore = lowestWithEveryHolder(backNineScores);

  const agesAtWin = played
    .map((c) => {
      if (c.winnerPlayerId && c.winnerPlayerDateOfBirth && c.date) {
        return { year: c.year, name: c.winnerName, age: ageAt(c.winnerPlayerDateOfBirth, c.date) };
      }
      return c.championAgeAtWin !== undefined ? { year: c.year, name: c.winnerName, age: wholeYearsAge(c.championAgeAtWin) } : undefined;
    })
    .filter((e): e is AgeEntry => Boolean(e));
  const oldestChampion = [...agesAtWin].sort((a, b) => b.age.totalDays - a.age.totalDays).slice(0, 1);
  const youngestChampion = [...agesAtWin].sort((a, b) => a.age.totalDays - b.age.totalDays).slice(0, 1);

  // "Competitor" means being in that year's field at all — unlike appearance-count records
  // (which track actual rounds played), a competitor's age is fixed the moment they're entered,
  // so there's no reason to wait for them to post a score before counting it.
  const competitorAgeSeen = new Set<string>();
  const competitorAges: CompetitorAgeEntry[] = [];
  for (const p of participation) {
    const key = `${p.championshipId}:${p.playerId}`;
    if (competitorAgeSeen.has(key)) continue;
    competitorAgeSeen.add(key);
    const year = yearById.get(p.championshipId);
    const championship = played.find((c) => c.year === year);
    const dob = dobById.get(p.playerId);
    if (!championship?.date || !dob) continue;
    const age = ageAt(dob, championship.date);
    if (age.years < MIN_COMPETITOR_AGE) continue;
    const player = playersById.get(p.playerId);
    competitorAges.push({ name: player?.name ?? "Unknown", slug: player ? playerSlug(player) : undefined, age });
  }
  const oldestCompetitor = [...competitorAges].sort((a, b) => b.age.totalDays - a.age.totalDays).slice(0, 1);
  const youngestCompetitor = [...competitorAges].sort((a, b) => a.age.totalDays - b.age.totalDays).slice(0, 1);

  const hostCounts = new Map<string, CourseHostCount>();
  for (const c of championsMain) {
    const existing = hostCounts.get(c.venueName);
    if (existing) {
      existing.count += 1;
      existing.years.push(c.year);
    } else {
      hostCounts.set(c.venueName, { venueName: c.venueName, count: 1, years: [c.year] });
    }
  }
  const courseHostCounts = Array.from(hostCounts.values()).sort((a, b) => b.count - a.count || a.venueName.localeCompare(b.venueName));

  const internationalWinners: InternationalWinnerEntry[] = played
    .filter((c) => c.winnerCountry && c.winnerCountry.trim().toLowerCase() !== "scotland")
    .map((c) => ({ year: c.year, name: c.winnerName, country: c.winnerCountry! }));

  return {
    championsMain,
    championsStableford,
    championsScratch,
    mostVictoriesMain,
    mostVictoriesStableford,
    mostVictoriesScratch,
    largestMargin,
    playoffs,
    wonOnDebut,
    mostAppearancesBeforeFirstVictory,
    threeDecadeChampions,
    ledOutrightAfter9,
    lowestWinningToPar,
    greatestComebackAfter9,
    largestLeadByAnyPlayer,
    mostAppearances,
    lowestRunnerUpTotal,
    lowestFrontNine,
    lowestBackNine,
    lowestWinningScore,
    lowestRunnerUpScore,
    lowestFrontNineScore,
    lowestBackNineScore,
    lowestScratchScore,
    lowestScratchToPar,
    oldestChampion,
    youngestChampion,
    oldestCompetitor,
    youngestCompetitor,
    courseHostCounts,
    toughestCourses,
    toughestHoles,
    internationalWinners,
  };
}
