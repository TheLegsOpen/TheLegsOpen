import { cache } from "react";

import {
  CAREER_RANK_MINIMUM,
  careerSummary,
  formatStrokeAverage,
  rankCareerSummaries,
  type CareerRank,
  type CareerSummary,
  type StrokeAverage,
} from "@/lib/career-summary";
import { slimPlayer } from "@/lib/data-cache";
import { getPlayers, getPlayerResults } from "@/lib/data/players";
import { assignPositions, rankRates } from "@/lib/data/scoring-statistics";
import type { StatCategory, StatRow } from "@/lib/statistics";
import type { Player } from "@/types/player";

/** Every player's career summary, by player. Built from each player's results, which read the per-championship boards already cached. */
const getCareerSummaries = cache(async (): Promise<{ player: Player; summary: CareerSummary }[]> => {
  const players = await getPlayers();
  return Promise.all(players.map(async (player) => ({ player, summary: careerSummary(await getPlayerResults(player)) })));
});

/**
 * Where every player's career averages and rounds under par rank against everyone else's, for the
 * profile Stats tab. Built from each player's results, which read the per-championship boards
 * already cached for the profile, so this adds no database queries beyond the player list.
 */
export const getCareerRanks = cache(async (): Promise<Map<string, Record<string, CareerRank>>> => {
  const summaries = await getCareerSummaries();
  return rankCareerSummaries(new Map(summaries.map(({ player, summary }) => [String(player.id), summary])));
});

/**
 * The profile's career cards as full tables, for All-time Statistics: each average ranked on its
 * weighted figure from the same minimum, with the actual average beside it, as the cards show it.
 */
function averageCategory(
  key: string,
  title: string,
  summaries: { player: Player; summary: CareerSummary }[],
  pick: (summary: CareerSummary) => StrokeAverage | undefined,
  unit: "round" | "nine",
): StatCategory {
  const entries = summaries.flatMap(({ player, summary }) => {
    const figure = pick(summary);
    if (figure?.weighted === undefined) return [];
    const weighted = Math.round(figure.weighted * 10) / 10;
    const display = `${formatStrokeAverage(figure.weighted)} (${formatStrokeAverage(figure.average)} in ${figure.rounds} ${unit}${figure.rounds === 1 ? "" : "s"})`;
    return [{ row: { player: slimPlayer(player), value: weighted, display }, chances: figure.weightedRounds }];
  });
  return {
    key,
    title,
    columnLabel: "WEIGHTED",
    rows: rankRates(entries, CAREER_RANK_MINIMUM, "low"),
    note: `Weighted, PGA Tour style (each ${unit} adjusted by par less that year's field average), with the actual average in brackets. Ranked from ${CAREER_RANK_MINIMUM} ${unit}s; fewer follow, marked —.`,
  };
}

/** Career scoring averages and rounds under par as ranked tables, nett and scratch, for All-time Statistics. */
export const getCareerAverageCategories = cache(async (): Promise<{ nett: StatCategory[]; scratch: StatCategory[] }> => {
  const summaries = await getCareerSummaries();
  const build = (mode: "nett" | "gross"): StatCategory[] => {
    const suffix = mode === "nett" ? "nett" : "scratch";
    const label = mode === "nett" ? "Nett" : "Scratch";
    const subPar: StatRow[] = summaries.flatMap(({ player, summary }) => {
      const rounds = summary.subPar?.[mode].rounds ?? 0;
      return rounds > 0 ? [{ player: slimPlayer(player), value: rounds, display: String(rounds) }] : [];
    });
    subPar.sort((a, b) => b.value - a.value);
    assignPositions(subPar);
    return [
      averageCategory(`scoring-average-${suffix}`, `Scoring Average - ${label}`, summaries, (s) => s[mode], "round"),
      averageCategory(`front-9-scoring-average-${suffix}`, `Front 9 Scoring Average - ${label}`, summaries, (s) => s.nines?.[mode]?.front, "nine"),
      averageCategory(`back-9-scoring-average-${suffix}`, `Back 9 Scoring Average - ${label}`, summaries, (s) => s.nines?.[mode]?.back, "nine"),
      averageCategory(`early-scoring-average-${suffix}`, `Early Scoring Average - ${label}`, summaries, (s) => s.teeTimes?.[mode]?.early, "round"),
      averageCategory(`late-scoring-average-${suffix}`, `Late Scoring Average - ${label}`, summaries, (s) => s.teeTimes?.[mode]?.late, "round"),
      {
        key: `rounds-under-par-${suffix}`,
        title: `Rounds Under Par - ${label}`,
        columnLabel: "ROUNDS",
        rows: subPar,
        emptyMessage: "Nobody has finished under par.",
        note: "Completed rounds below par; level par doesn't count.",
      },
    ];
  };
  return { nett: build("nett"), scratch: build("gross") };
});
