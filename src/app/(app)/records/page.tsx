import type { Metadata } from "next";

import { PageHero } from "@/components/shared/page-hero";
import { Container } from "@/components/shared/container";
import { RecordsBoard } from "@/components/records/records-board";
import { getRecords } from "@/lib/data/records";
import { getPageBanners } from "@/lib/data/page-banners";
import { getSeoSettings } from "@/lib/data/seo-settings";

// See src/app/(app)/page.tsx for why this route is force-dynamic.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoSettings();
  return { title: seo.records.title, description: seo.records.description };
}

export default async function RecordsPage() {
  const [records, banners] = await Promise.all([getRecords(), getPageBanners()]);

  return (
    <>
      <PageHero
        variant="photo"
        size="compact"
        imageLabel="Records"
        imageUrl={banners.recordsUrl}
        imagePosition={banners.recordsPosition}
        eyebrow={banners.recordsEyebrow}
        title={banners.recordsTitle}
        hideTitle={banners.titleHidden.records}
        description={banners.recordsDescription}
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Records" }]}
      />
      <Container className="py-16 sm:py-24">
        <RecordsBoard records={records} />
      </Container>
    </>
  );
}
