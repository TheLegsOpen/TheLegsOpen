import { cache } from "react";

import { careerSummary, rankCareerSummaries, type CareerRank } from "@/lib/career-summary";
import { getPlayers, getPlayerResults } from "@/lib/data/players";

/**
 * Where every player's career averages and rounds under par rank against everyone else's, for the
 * profile Stats tab. Built from each player's results, which read the per-championship boards
 * already cached for the profile, so this adds no database queries beyond the player list.
 */
export const getCareerRanks = cache(async (): Promise<Map<string, Record<string, CareerRank>>> => {
  const players = await getPlayers();
  const summaries = await Promise.all(players.map(async (player) => [String(player.id), careerSummary(await getPlayerResults(player))] as const));
  return rankCareerSummaries(new Map(summaries));
});
