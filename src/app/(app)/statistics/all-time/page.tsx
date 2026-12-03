import type { Metadata } from "next";

import { PageHero } from "@/components/shared/page-hero";
import { ChampionshipWeekSwitcher } from "@/components/shared/championship-week-switcher";
import { Container } from "@/components/shared/container";
import { ChampionshipSidebar } from "@/components/shared/championship-sidebar";
import { StatPreviewBoard } from "@/components/statistics/stat-preview-board";
import { getAllTimeCategories } from "@/lib/data/all-time-statistics";
import { getArticles } from "@/lib/data/articles";
import { getPageBanners } from "@/lib/data/page-banners";
import { getSponsorClock } from "@/lib/data/sponsor-clock";

export const metadata: Metadata = {
  title: "All-time Statistics",
  description: "Career statistics over every Legs Open since 2013, ranked across every player.",
  // Not linked from the site: reached by its address only, and kept out of search.
  robots: { index: false, follow: false },
};

// As /statistics: on-demand rendering, with the career tables themselves cached until a scorecard,
// player, venue or championship is saved (see getCachedCareerCategories in career-statistics.ts).
export const dynamic = "force-dynamic";

export default async function AllTimeStatisticsPage() {
  const [categories, articles, clockConfig, banners] = await Promise.all([getAllTimeCategories(), getArticles(), getSponsorClock(), getPageBanners()]);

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
        <Container className="grid grid-cols-1 gap-x-5 gap-y-10 py-12 sm:py-16 xl:grid-cols-main-side xl:items-start">
          <StatPreviewBoard
            allTime
            nettCategories={categories.nett}
            scratchCategories={categories.scratch}
            streakCategories={categories.streaks}
            drivingCategories={categories.driving}
            approachCategories={categories.approach}
            puttingCategories={categories.putting}
            toughestHolesNett={[]}
            toughestHolesScratch={[]}
            playoffs={[]}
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
