import type { Metadata } from "next";

import { PageHero } from "@/components/shared/page-hero";
import { ChampionshipWeekSwitcher } from "@/components/shared/championship-week-switcher";
import { TeeTimesView } from "@/components/tee-times/tee-times-view";
import { getTeeTimes } from "@/lib/data/tee-times";
import { getArticles } from "@/lib/data/articles";
import { getSponsorClock } from "@/lib/data/sponsor-clock";
import { getPageBanners } from "@/lib/data/page-banners";
import { getCompetitionLeaderboard } from "@/lib/data/scorecards";
import {
  getNettScoringCategories,
  getScratchScoringCategories,
  getStreakCategories,
  getDrivingCategories,
  getApproachCategories,
  getPuttingCategories,
} from "@/lib/data/scoring-statistics";
import { getSeoSettings } from "@/lib/data/seo-settings";
import { getFieldChampionshipSummary } from "@/lib/data/championships";
import { ordinal } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoSettings();
  return { title: seo.teeTimes.title, description: seo.teeTimes.description };
}

// See the comment on src/app/(app)/page.tsx's own `revalidate` -- raised from 10s now that the
// per-hostname cache-splitting bug it worked around is fixed at the root (the domain redirect),
// and Supabase egress makes a 10s ceiling expensive to keep regardless. This page shows live
// per-hole "thru" progress during a round, and stays accurate via on-demand revalidation either way.
// See src/app/(app)/page.tsx for why this is force-dynamic instead of revalidate = 60.
export const dynamic = "force-dynamic";

export default async function TeeTimesPage() {
  const [
    rounds,
    articles,
    clockConfig,
    banners,
    mainEntries,
    stablefordEntries,
    scratchEntries,
    nettCategories,
    scratchCategories,
    streakCategories,
    drivingCategories,
    approachCategories,
    puttingCategories,
    nextChampionship,
  ] = await Promise.all([
    getTeeTimes(),
    getArticles(),
    getSponsorClock(),
    getPageBanners(),
    getCompetitionLeaderboard("main"),
    getCompetitionLeaderboard("stableford"),
    getCompetitionLeaderboard("scratch"),
    getNettScoringCategories(),
    getScratchScoringCategories(),
    getStreakCategories(),
    getDrivingCategories(),
    getApproachCategories(),
    getPuttingCategories(),
    getFieldChampionshipSummary(),
  ]);

  // Every tee sheet gets archived once its championship is over, which used to leave this page as
  // an empty column with a lone "Reverse order" button. Name the championship coming next instead,
  // using the Field page's rule (it looks ahead from 1 October).
  const emptyMessage = nextChampionship
    ? `Tee times for the ${ordinal(nextChampionship.ordinal)} Legs Open at ${nextChampionship.venueName} will be published nearer the championship.`
    : "Tee times will be published nearer the championship.";

  return (
    <>
      <PageHero
        variant="photo"
        size="slim"
        imageLabel="Tee times"
        imageUrl={banners.teeTimesUrl}
        imagePosition={banners.teeTimesPosition}
        eyebrow={banners.teeTimesEyebrow}
        title={banners.teeTimesTitle}
        hideTitle={banners.titleHidden.teeTimes}
        description={banners.teeTimesDescription}
        overlay={<ChampionshipWeekSwitcher onPhoto />}
      />
      <TeeTimesView
        rounds={rounds}
        emptyMessage={emptyMessage}
        featuredArticle={articles[0]}
        clockConfig={clockConfig}
        mainEntries={mainEntries}
        stablefordEntries={stablefordEntries}
        scratchEntries={scratchEntries}
        nettCategories={nettCategories}
        scratchCategories={scratchCategories}
        streakCategories={streakCategories}
        drivingCategories={drivingCategories}
        approachCategories={approachCategories}
        puttingCategories={puttingCategories}
      />
    </>
  );
}
