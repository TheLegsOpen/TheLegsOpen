import type { Metadata } from "next";

import { PageHero } from "@/components/shared/page-hero";
import { ChampionshipWeekSwitcher } from "@/components/shared/championship-week-switcher";
import { LeaderboardView } from "@/components/leaderboard/leaderboard-view";
import { getActiveChampionshipId, getCompetitionLeaderboard } from "@/lib/data/scorecards";
import { isChampionshipInPlay } from "@/lib/data/championships";
import { getArticles } from "@/lib/data/articles";
import { getSponsorClock } from "@/lib/data/sponsor-clock";
import { getPageBanners } from "@/lib/data/page-banners";
import {
  getNettScoringCategories,
  getScratchScoringCategories,
  getStreakCategories,
  getDrivingCategories,
  getApproachCategories,
  getPuttingCategories,
} from "@/lib/data/scoring-statistics";
import { getPlayoffs, applyPlayoffToEntries, getEligibleStablefordChampion } from "@/lib/data/playoffs";
import { getChampionshipHistory } from "@/lib/data/championships";
import { getSeoSettings } from "@/lib/data/seo-settings";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoSettings();
  return { title: seo.leaderboard.title, description: seo.leaderboard.description };
}

// See the comment on this same export in src/app/(app)/page.tsx -- raised from 10s now that the
// per-hostname cache-splitting bug it worked around is fixed at the root (the domain redirect),
// and Supabase egress makes a 10s ceiling on a high-traffic page expensive to keep regardless.
// See src/app/(app)/page.tsx for why this is force-dynamic instead of revalidate = 60.
export const dynamic = "force-dynamic";

export default async function LeaderboardPage() {
  const [
    mainRaw,
    stablefordRaw,
    scratchRaw,
    articles,
    clockConfig,
    banners,
    nettCategories,
    scratchCategories,
    streakCategories,
    drivingCategories,
    approachCategories,
    puttingCategories,
    playoffs,
    inPlay,
    activeChampionshipId,
    championshipHistory,
  ] = await Promise.all([
    getCompetitionLeaderboard("main"),
    getCompetitionLeaderboard("stableford"),
    getCompetitionLeaderboard("scratch"),
    getArticles(),
    getSponsorClock(),
    getPageBanners(),
    getNettScoringCategories(),
    getScratchScoringCategories(),
    getStreakCategories(),
    getDrivingCategories(),
    getApproachCategories(),
    getPuttingCategories(),
    getPlayoffs(),
    isChampionshipInPlay(),
    getActiveChampionshipId(),
    getChampionshipHistory(),
  ]);

  const main = applyPlayoffToEntries(mainRaw, playoffs.find((p) => p.competition === "main"));
  const stableford = applyPlayoffToEntries(stablefordRaw, playoffs.find((p) => p.competition === "stableford"));
  const scratch = applyPlayoffToEntries(scratchRaw, playoffs.find((p) => p.competition === "scratch"));
  // The winner row stands the championship's Champion Cut-out in it; without one the row has no
  // picture (see ChampionFeature).
  const championCutoutUrl = championshipHistory.find((c) => String(c.id) === String(activeChampionshipId))?.championCutoutUrl;
  const stablefordTitleHolderId = getEligibleStablefordChampion(main, stableford)?.player.id;

  return (
    <>
      <PageHero
        variant="photo"
        size="slim"
        imageLabel="The Legs Open leaderboard"
        imageUrl={banners.leaderboardUrl}
        imagePosition={banners.leaderboardPosition}
        eyebrow={banners.leaderboardEyebrow}
        title={banners.leaderboardTitle}
        hideTitle={banners.titleHidden.leaderboard}
        description={banners.leaderboardDescription}
        overlay={<ChampionshipWeekSwitcher onPhoto />}
      />
      <LeaderboardView
        main={main}
        stableford={stableford}
        scratch={scratch}
        featuredArticle={articles[0]}
        clockConfig={clockConfig}
        nettCategories={nettCategories}
        scratchCategories={scratchCategories}
        streakCategories={streakCategories}
        drivingCategories={drivingCategories}
        approachCategories={approachCategories}
        puttingCategories={puttingCategories}
        stablefordTitleHolderId={stablefordTitleHolderId}
        autoRefresh={inPlay}
        championCutoutUrl={championCutoutUrl}
      />
    </>
  );
}
