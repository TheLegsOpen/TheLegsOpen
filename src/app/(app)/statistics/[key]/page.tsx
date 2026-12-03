import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHero } from "@/components/shared/page-hero";
import { ChampionshipWeekSwitcher } from "@/components/shared/championship-week-switcher";
import { Container } from "@/components/shared/container";
import { ChampionshipSidebar } from "@/components/shared/championship-sidebar";
import { StatExplorer } from "@/components/statistics/stat-explorer";
import { getArticles } from "@/lib/data/articles";
import {
  getNettScoringCategories,
  getScratchScoringCategories,
  getStreakCategories,
  getDrivingCategories,
  getApproachCategories,
  getPuttingCategories,
} from "@/lib/data/scoring-statistics";
import { getSponsorClock } from "@/lib/data/sponsor-clock";
import { getPageBanners } from "@/lib/data/page-banners";
import { getCompetitionLeaderboard, getCompetitionLeaderboardForChampionshipId } from "@/lib/data/scorecards";

// See src/app/(app)/page.tsx for why this route is force-dynamic.
export const dynamic = "force-dynamic";
import { getChampionshipByYear } from "@/lib/data/championships";
import { getAllTimeCategories } from "@/lib/data/all-time-statistics";
import { ALL_TIME } from "@/lib/statistics";
import type { Competition, CompetitionEntry } from "@/lib/data/scorecards";

interface StatDetailPageProps {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ year?: string }>;
}

/** Resolves a specific past championship's leaderboard when `?year=` is present (e.g. linked from Previous Opens' Statistics tab), otherwise the active one -- same fallback pattern as the category-fetch functions below. */
async function resolveLeaderboard(competition: Competition, championshipId: string | undefined): Promise<CompetitionEntry[]> {
  return championshipId ? getCompetitionLeaderboardForChampionshipId(championshipId, competition) : getCompetitionLeaderboard(competition);
}

export async function generateMetadata({ params, searchParams }: StatDetailPageProps): Promise<Metadata> {
  const { key } = await params;
  const { year } = await searchParams;
  if (year === ALL_TIME) {
    const all = await getAllTimeCategories();
    const category = [...all.nett, ...all.scratch, ...all.streaks, ...all.driving, ...all.approach, ...all.putting].find((c) => c.key === key);
    return { title: category ? `${category.title} | All-time Statistics` : "All-time Statistics", description: "Career rankings over every Legs Open.", robots: { index: false, follow: false } };
  }
  const championship = year ? await getChampionshipByYear(Number(year)) : undefined;
  const [nettScoring, scratchScoring, streaks, driving, approach, putting] = await Promise.all([
    getNettScoringCategories(championship?.id),
    getScratchScoringCategories(championship?.id),
    getStreakCategories(championship?.id),
    getDrivingCategories(championship?.id),
    getApproachCategories(championship?.id),
    getPuttingCategories(championship?.id),
  ]);
  const category = [...nettScoring, ...scratchScoring, ...streaks, ...driving, ...approach, ...putting].find((c) => c.key === key);
  return {
    title: category ? `${category.title} | Statistics` : "Statistics",
    description: "Full rankings computed live from every player's scorecard.",
  };
}

export default async function StatDetailPage({ params, searchParams }: StatDetailPageProps) {
  const { key } = await params;
  const { year } = await searchParams;
  if (year === ALL_TIME) return <AllTimeDetail statKey={key} />;
  const championship = year ? await getChampionshipByYear(Number(year)) : undefined;
  const [
    nettScoring,
    scratchScoring,
    streaks,
    driving,
    approach,
    putting,
    articles,
    clockConfig,
    banners,
    mainEntries,
    stablefordEntries,
    scratchEntries,
  ] = await Promise.all([
    getNettScoringCategories(championship?.id),
    getScratchScoringCategories(championship?.id),
    getStreakCategories(championship?.id),
    getDrivingCategories(championship?.id),
    getApproachCategories(championship?.id),
    getPuttingCategories(championship?.id),
    getArticles(),
    getSponsorClock(),
    getPageBanners(),
    resolveLeaderboard("main", championship?.id),
    resolveLeaderboard("stableford", championship?.id),
    resolveLeaderboard("scratch", championship?.id),
  ]);

  const category = [...nettScoring, ...scratchScoring, ...streaks, ...driving, ...approach, ...putting].find((c) => c.key === key);
  if (!category) notFound();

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
        <Container className="grid grid-cols-1 gap-10 py-12 sm:py-16 lg:grid-cols-[1fr_320px] lg:items-start">
          <StatExplorer
            nettCategories={nettScoring}
            scratchCategories={scratchScoring}
            streakCategories={streaks}
            drivingCategories={driving}
            approachCategories={approach}
            puttingCategories={putting}
            initialKey={key}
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

/** One career table in full, from All-time Statistics: `?year=all`. */
async function AllTimeDetail({ statKey }: { statKey: string }) {
  const [all, articles, clockConfig, banners] = await Promise.all([getAllTimeCategories(), getArticles(), getSponsorClock(), getPageBanners()]);
  const category = [...all.nett, ...all.scratch, ...all.streaks, ...all.driving, ...all.approach, ...all.putting].find((c) => c.key === statKey);
  if (!category) notFound();

  return (
    <>
      <PageHero
        variant="photo"
        size="slim"
        imageLabel="Statistics"
        imageUrl={banners.statisticsUrl}
        imagePosition={banners.statisticsPosition}
        eyebrow={banners.statisticsEyebrow}
        title="All-time Statistics"
        description="Career figures over every Legs Open since 2013."
        overlay={<ChampionshipWeekSwitcher onPhoto />}
      />

      <div className="bg-primary text-surface-dark-foreground">
        <Container className="grid grid-cols-1 gap-10 py-12 sm:py-16 lg:grid-cols-[1fr_320px] lg:items-start">
          <StatExplorer
            allTime
            nettCategories={all.nett}
            scratchCategories={all.scratch}
            streakCategories={all.streaks}
            drivingCategories={all.driving}
            approachCategories={all.approach}
            puttingCategories={all.putting}
            initialKey={statKey}
            mainEntries={[]}
            stablefordEntries={[]}
            scratchEntries={[]}
          />
          <ChampionshipSidebar featuredArticle={articles[0]} clockConfig={clockConfig} tone="dark" />
        </Container>
      </div>
    </>
  );
}
