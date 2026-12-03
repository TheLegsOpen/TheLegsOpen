"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";

import { StatPreviewCard } from "@/components/statistics/stat-preview-card";
import { ToughestHolesBoard } from "@/components/statistics/toughest-holes-board";
import { PlayoffsBoard } from "@/components/statistics/playoffs-board";
import { PlayerPopup } from "@/components/leaderboard/player-popup";
import { useFavorites } from "@/hooks/use-favorites";
import { ALL_TIME, orderAllTimeCategories, orderCategories, type StatCategory } from "@/lib/statistics";
import { cn, playerSlug } from "@/lib/utils";
import type { HoleToughnessRow } from "@/lib/data/scoring-statistics";
import type { PlayoffResult } from "@/lib/data/playoffs";
import type { CompetitionEntry } from "@/lib/data/scorecards";

type StatSection = "nett" | "scratch" | "streaks" | "driving" | "approach" | "putting" | "playoffs" | "course";
type CategorySection = Exclude<StatSection, "course" | "playoffs">;

interface StatPreviewBoardProps {
  nettCategories: StatCategory[];
  scratchCategories: StatCategory[];
  streakCategories: StatCategory[];
  drivingCategories: StatCategory[];
  approachCategories: StatCategory[];
  puttingCategories: StatCategory[];
  toughestHolesNett: HoleToughnessRow[];
  toughestHolesScratch: HoleToughnessRow[];
  playoffs: PlayoffResult[];
  mainEntries: CompetitionEntry[];
  stablefordEntries: CompetitionEntry[];
  scratchEntries: CompetitionEntry[];
  /** Pass when showing a specific past championship (e.g. Previous Opens) -- see StatPreviewCard. */
  championshipYear?: number;
  /** A Player dropdown beside the category one, and My players starred. */
  playerFilter?: boolean;
  /**
   * Career tables over every championship instead of one year's. A name goes to the player's
   * profile (there's no one card to pop up), and Full rankings to the All-time rankings page.
   */
  allTime?: boolean;
  /** The This year / All-time switch above the boards, on the Statistics pages. */
  viewToggle?: boolean;
}

/** This year's Statistics or All-time, as two linked pills. */
function ViewToggle({ allTime }: { allTime: boolean }) {
  const pill = (active: boolean) =>
    cn(
      "rounded-full border px-4 py-2 text-sm font-bold uppercase tracking-wide transition-colors",
      active ? "border-accent bg-accent text-accent-foreground" : "border-surface-dark-foreground/30 text-surface-dark-foreground hover:border-accent hover:text-accent",
    );
  return (
    <nav aria-label="Statistics period" className="mr-auto flex gap-2">
      <Link href="/statistics" aria-current={allTime ? undefined : "page"} className={pill(!allTime)}>
        This year
      </Link>
      <Link href="/statistics/all-time" aria-current={allTime ? "page" : undefined} className={pill(allTime)}>
        All-time
      </Link>
    </nav>
  );
}

const SECTION_CATEGORIES: Record<CategorySection, keyof StatPreviewBoardProps> = {
  nett: "nettCategories",
  scratch: "scratchCategories",
  streaks: "streakCategories",
  driving: "drivingCategories",
  approach: "approachCategories",
  putting: "puttingCategories",
};

export function StatPreviewBoard(props: StatPreviewBoardProps) {
  const {
    toughestHolesNett,
    toughestHolesScratch,
    playoffs,
    mainEntries,
    stablefordEntries,
    scratchEntries,
    nettCategories,
    scratchCategories,
    streakCategories,
    drivingCategories,
    approachCategories,
    puttingCategories,
    championshipYear,
    playerFilter = false,
    allTime = false,
    viewToggle = false,
  } = props;
  const router = useRouter();
  const [highlightId, setHighlightId] = useState<string>("");
  const [section, setSection] = useState<StatSection>("nett");
  const allCategories =
    section === "course" || section === "playoffs" ? [] : (props[SECTION_CATEGORIES[section]] as StatCategory[]);
  // Every stat in the section is on the page, Nett and Scratch with their headline eight first.
  const order = allTime ? orderAllTimeCategories : orderCategories;
  const categories = section === "nett" || section === "scratch" ? order(allCategories, section) : allCategories;

  // All-time names open the player's profile, where his career cards are.
  function selectPlayer(playerId: string) {
    if (!allTime) return setSelectedPlayerId(playerId);
    const player = allCategories.flatMap((c) => c.rows).find((row) => row.player.id === playerId)?.player;
    if (player) router.push(`/players/${playerSlug(player)}`);
  }

  const { favorites, toggleFavorite } = useFavorites();
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const selectedMain = mainEntries.find((e) => e.player.id === selectedPlayerId);
  const selectedStableford = stablefordEntries.find((e) => e.player.id === selectedPlayerId);
  const selectedScratch = scratchEntries.find((e) => e.player.id === selectedPlayerId);
  const leaderToPar = mainEntries[0]?.toPar ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap justify-end gap-3">
        {viewToggle ? <ViewToggle allTime={allTime} /> : null}
        {playerFilter ? (
          <label className="relative inline-flex items-center gap-2 rounded-full border border-surface-dark-foreground/30 px-4 py-2 text-sm font-bold uppercase tracking-wide text-surface-dark-foreground transition-colors hover:border-accent">
            <span className="sr-only">Highlight a player</span>
            <select value={highlightId} onChange={(e) => setHighlightId(e.target.value)} className="cursor-pointer appearance-none bg-transparent pr-5 focus:outline-none">
              <option value="" className="text-black">
                ALL PLAYERS
              </option>
              {[...mainEntries]
                .sort((a, b) => a.player.name.localeCompare(b.player.name))
                .map((e) => (
                  <option key={e.player.id} value={e.player.id} className="text-black">
                    {e.player.name.toUpperCase()}
                  </option>
                ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-4 h-4 w-4" />
          </label>
        ) : null}
        <label className="relative inline-flex items-center gap-2 rounded-full border border-surface-dark-foreground/30 px-4 py-2 text-sm font-bold uppercase tracking-wide text-surface-dark-foreground transition-colors hover:border-accent">
          <span className="sr-only">Select statistics category</span>
          <select
            value={section}
            onChange={(e) => setSection(e.target.value as StatSection)}
            className="cursor-pointer appearance-none bg-transparent pr-5 focus:outline-none"
          >
            <option value="nett" className="text-black">
              NETT SCORING
            </option>
            <option value="scratch" className="text-black">
              SCRATCH SCORING
            </option>
            <option value="streaks" className="text-black">
              STREAKS
            </option>
            <option value="driving" className="text-black">
              DRIVING
            </option>
            <option value="approach" className="text-black">
              APPROACH
            </option>
            <option value="putting" className="text-black">
              PUTTING
            </option>
            {playoffs.length > 0 && (
              <option value="playoffs" className="text-black">
                PLAYOFFS
              </option>
            )}
            {allTime ? null : (
              <option value="course" className="text-black">
                COURSE SCORING
              </option>
            )}
          </select>
          <ChevronDown className="pointer-events-none absolute right-4 h-4 w-4" />
        </label>
      </div>

      {/* The boards run edge to edge on phones (the filters above keep the margin). */}
      {section === "course" ? (
        <div className="-mx-5 flex flex-col gap-8 sm:mx-0">
          <ToughestHolesBoard title="Toughest Holes - Nett" rows={toughestHolesNett} />
          <ToughestHolesBoard title="Toughest Holes - Scratch" rows={toughestHolesScratch} />
        </div>
      ) : section === "playoffs" ? (
        <div className="-mx-5 sm:mx-0">
          <PlayoffsBoard results={playoffs} onSelectPlayer={setSelectedPlayerId} />
        </div>
      ) : (
        <div className="-mx-5 grid grid-cols-1 items-start gap-5 sm:mx-0 md:grid-cols-2">
          {categories.map((category) => (
            <StatPreviewCard
              key={category.key}
              category={category}
              onSelectPlayer={selectPlayer}
              championshipYear={allTime ? ALL_TIME : championshipYear}
              highlightId={playerFilter ? highlightId || undefined : undefined}
              favoriteIds={playerFilter ? favorites : []}
            />
          ))}
        </div>
      )}

      <PlayerPopup
        main={selectedMain}
        stableford={selectedStableford}
        scratch={selectedScratch}
        nettCategories={nettCategories}
        scratchCategories={scratchCategories}
        streakCategories={streakCategories}
        drivingCategories={drivingCategories}
        approachCategories={approachCategories}
        puttingCategories={puttingCategories}
        initialCompetition={section === "scratch" ? "scratch" : "main"}
        leaderToPar={leaderToPar}
        isFav={selectedPlayerId ? favorites.includes(selectedPlayerId) : false}
        onToggleFavorite={() => selectedPlayerId && toggleFavorite(selectedPlayerId)}
        open={!!selectedMain}
        onOpenChange={(next) => {
          if (!next) setSelectedPlayerId(null);
        }}
      />
    </div>
  );
}
