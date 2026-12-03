import type { Metadata } from "next";

import { PageHero } from "@/components/shared/page-hero";
import { ChampionshipWeekSwitcher } from "@/components/shared/championship-week-switcher";
import { Container } from "@/components/shared/container";
import { ChampionshipSidebar } from "@/components/shared/championship-sidebar";
import { StatPreviewBoard } from "@/components/statistics/stat-preview-board";
import { getArticles } from "@/lib/data/articles";
import {
  getNettScoringCategories,
  getScratchScoringCategories,
  getStreakCategories,
  getDrivingCategories,
  getApproachCategories,
  getPuttingCategories,
  getToughestHoles,
} from "@/lib/data/scoring-statistics";
import { getSponsorClock } from "@/lib/data/sponsor-clock";
import { getPageBanners } from "@/lib/data/page-banners";
import { getPlayoffs } from "@/lib/data/playoffs";
import { getCompetitionLeaderboard } from "@/lib/data/scorecards";
import { getSeoSettings } from "@/lib/data/seo-settings";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoSettings();
  return { title: seo.statistics.title, description: seo.statistics.description };
}

// See the comment on src/app/(app)/page.tsx's own `revalidate` -- raised from 10s now that the
// per-hostname cache-splitting bug it worked around is fixed at the root (the domain redirect),
// and Supabase egress makes a 10s ceiling expensive to keep regardless. These rankings change on
// every hole saved during a round, and stay accurate via on-demand revalidation either way.
// See src/app/(app)/page.tsx for why this is force-dynamic instead of revalidate = 60.
export const dynamic = "force-dynamic";

export default async function StatisticsPage() {
  const [
    nettScoring,
    scratchScoring,
    streaks,
    driving,
    approach,
    putting,
    toughestHolesNett,
    toughestHolesScratch,
    playoffs,
    articles,
    clockConfig,
    banners,
    mainEntries,
    stablefordEntries,
    scratchEntries,
  ] = await Promise.all([
    getNettScoringCategories(),
    getScratchScoringCategories(),
    getStreakCategories(),
    getDrivingCategories(),
    getApproachCategories(),
    getPuttingCategories(),
    getToughestHoles("nett"),
    getToughestHoles("scratch"),
    getPlayoffs(),
    getArticles(),
    getSponsorClock(),
    getPageBanners(),
    getCompetitionLeaderboard("main"),
    getCompetitionLeaderboard("stableford"),
    getCompetitionLeaderboard("scratch"),
  ]);

  return (
    <>
      <PageHero
        variant="photo"
        size="slim"
        imageLabel="Statistics"
        imageUrl={banners.statisticsUrl}
        imagePosition={banners.statisticsPosition}
        eyebrow={banners.statisticsEyebrow}
        title={banners.statisticsTitle}
        hideTitle={banners.titleHidden.statistics}
        description={banners.statisticsDescription}
        overlay={<ChampionshipWeekSwitcher onPhoto />}
      />

      {/* The Leaderboard's navy band, so Statistics reads as part of the same championship section. */}
      <div className="bg-primary text-surface-dark-foreground">
        {/* theopen.com's 891 + 455 split, from wide screens only: below that the sidebar goes under the
            cards, so the cards keep two to a row on a laptop and a tablet. */}
        <Container className="grid grid-cols-1 gap-x-5 gap-y-10 py-12 sm:py-16 xl:grid-cols-main-side xl:items-start">
          <StatPreviewBoard
            playerFilter
            viewToggle
            nettCategories={nettScoring}
            scratchCategories={scratchScoring}
            streakCategories={streaks}
            drivingCategories={driving}
            approachCategories={approach}
            puttingCategories={putting}
            toughestHolesNett={toughestHolesNett}
            toughestHolesScratch={toughestHolesScratch}
            playoffs={playoffs}
            mainEntries={mainEntries}
            stablefordEntries={stablefordEntries}
            scratchEntries={scratchEntries}
          />
          <ChampionshipSidebar featuredArticle={articles[0]} clockConfig={clockConfig} tone="dark" />
        </Container>
      </div>
    </>
  );
}
