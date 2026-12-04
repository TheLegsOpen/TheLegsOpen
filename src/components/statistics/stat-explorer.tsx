"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";

import { CountryFlag } from "@/components/shared/country-flag";
import { cn, playerSlug, surnameFirst } from "@/lib/utils";
import { scorePillClass, TILE_CLASS, NEUTRAL_TILE_CLASS } from "@/components/leaderboard/leaderboard-table";
import { PlayerPopup } from "@/components/leaderboard/player-popup";
import { useFavorites } from "@/hooks/use-favorites";
import { withoutPanelOnly, withoutYearDuplicates, type StatCategory } from "@/lib/statistics";
import type { CompetitionEntry } from "@/lib/data/scorecards";

type StatSection = "nett" | "scratch" | "streaks" | "driving" | "approach" | "putting";

interface StatExplorerProps {
  nettCategories: StatCategory[];
  scratchCategories: StatCategory[];
  streakCategories: StatCategory[];
  drivingCategories: StatCategory[];
  approachCategories: StatCategory[];
  puttingCategories: StatCategory[];
  /** Preselects a stat, e.g. when arriving from a "Full rankings" link -- otherwise defaults to the first Nett stat. */
  initialKey?: string;
  mainEntries: CompetitionEntry[];
  stablefordEntries: CompetitionEntry[];
  scratchEntries: CompetitionEntry[];
  /** All-time career tables: a name goes to the player's profile, as there's no one year's card to pop up. */
  allTime?: boolean;
}

function sectionForKey(key: string | undefined): StatSection {
  if (!key) return "nett";
  if (key.startsWith("longest-") || key.startsWith("consecutive-")) return "streaks";
  if (key === "fairways-hit" || key === "driving-strokes-gained") return "driving";
  if (key === "greens-in-regulation" || key === "approach-strokes-gained") return "approach";
  if (key === "putts" || key === "putting-strokes-gained") return "putting";
  return key.endsWith("-scratch") ? "scratch" : "nett";
}

export function StatExplorer({
  nettCategories,
  scratchCategories,
  streakCategories,
  drivingCategories,
  approachCategories,
  puttingCategories,
  initialKey,
  mainEntries,
  stablefordEntries,
  scratchEntries,
  allTime = false,
}: StatExplorerProps) {
  const router = useRouter();
  const categoriesBySection: Record<StatSection, StatCategory[]> = {
    nett: nettCategories,
    scratch: scratchCategories,
    streaks: streakCategories,
    driving: drivingCategories,
    approach: approachCategories,
    putting: puttingCategories,
  };

  const [section, setSection] = useState<StatSection>(sectionForKey(initialKey));
  const categories = withoutPanelOnly(allTime ? categoriesBySection[section] : withoutYearDuplicates(categoriesBySection[section]));
  const [selectedKey, setSelectedKey] = useState(initialKey ?? categories[0]?.key);
  const selected = categories.find((c) => c.key === selectedKey) ?? categories[0];

  const { favorites, toggleFavorite } = useFavorites();
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const selectedMain = mainEntries.find((e) => e.player.id === selectedPlayerId);
  const selectedStableford = stablefordEntries.find((e) => e.player.id === selectedPlayerId);
  const selectedScratch = scratchEntries.find((e) => e.player.id === selectedPlayerId);
  const leaderToPar = mainEntries[0]?.toPar ?? 0;

  function handleSectionChange(nextSection: StatSection) {
    setSection(nextSection);
    setSelectedKey(categoriesBySection[nextSection][0]?.key);
  }

  if (!selected) return null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap justify-end gap-3">
        <label className="relative inline-flex items-center gap-2 rounded-full border border-surface-dark-foreground/30 px-4 py-2 text-sm font-bold uppercase tracking-wide text-surface-dark-foreground transition-colors hover:border-accent">
          <span className="sr-only">Select statistics category</span>
          <select
            value={section}
            onChange={(e) => handleSectionChange(e.target.value as StatSection)}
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
          </select>
          <ChevronDown className="pointer-events-none absolute right-4 h-4 w-4" />
        </label>

        <label className="relative inline-flex items-center gap-2 rounded-full border border-surface-dark-foreground/30 px-4 py-2 text-sm font-bold uppercase tracking-wide text-surface-dark-foreground transition-colors hover:border-accent">
          <span className="sr-only">Select statistic</span>
          <select
            value={selectedKey}
            onChange={(e) => setSelectedKey(e.target.value)}
            className="cursor-pointer appearance-none bg-transparent pr-5 focus:outline-none"
          >
            {categories.map((category) => (
              <option key={category.key} value={category.key} className="text-black">
                {category.title.toUpperCase()}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-4 h-4 w-4" />
        </label>
      </div>

      <div className="overflow-hidden border border-surface-dark-foreground/15">
        <div className="flex items-center justify-between bg-surface-dark-foreground/5 px-4 py-3 text-xs font-bold uppercase tracking-wide text-surface-dark-foreground/60">
          <span>Rank</span>
          <span>{selected.columnLabel}</span>
        </div>

        {selected.rows.length === 0 ? (
          <div className="flex flex-col items-center gap-1 bg-primary py-8 text-center">
            <p className="text-sm text-primary-foreground/60">{selected.emptyMessage ?? "Nothing recorded yet."}</p>
          </div>
        ) : (
          selected.rows.map((row) => (
            <div
              key={row.player.id}
              className="flex items-center justify-between gap-4 border-b border-surface-dark-foreground/15 bg-accent/90 px-4 py-3 text-accent-foreground last:border-0"
            >
              <div className="flex items-center gap-3 text-sm">
                <span className="w-8 tabular-nums">
                  {row.unranked ? "—" : `${row.tied ? "T" : ""}${row.position}`}
                </span>
                <button
                  type="button"
                  onClick={() => (allTime ? router.push(`/players/${playerSlug(row.player)}`) : setSelectedPlayerId(row.player.id))}
                  className="font-medium hover:underline"
                >
                  {surnameFirst(row.player.name)}
                </button>
                <CountryFlag code={row.player.countryCode} className="h-3 w-4" />
              </div>
              <span className={cn(TILE_CLASS, "text-xs", selected.useParColoring ? scorePillClass(row.value) : NEUTRAL_TILE_CLASS)}>
                {row.display}
              </span>
            </div>
          ))
        )}
      </div>
      {selected.note ? <p className="text-xs text-surface-dark-foreground/60">{selected.note}</p> : null}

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
