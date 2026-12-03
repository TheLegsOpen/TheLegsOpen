"use client";

import Link from "next/link";
import { ChevronRight, Star } from "lucide-react";

import { CountryFlag } from "@/components/shared/country-flag";
import { cn, surnameFirst } from "@/lib/utils";
import { scorePillClass, TILE_CLASS, NEUTRAL_TILE_CLASS } from "@/components/leaderboard/leaderboard-table";
import type { StatCategory, StatRow } from "@/lib/statistics";

const PREVIEW_COUNT = 3;

export function StatPreviewCard({
  category,
  onSelectPlayer,
  championshipYear,
  highlightId,
  favoriteIds = [],
}: {
  category: StatCategory;
  onSelectPlayer: (playerId: string) => void;
  /** Pass when showing a specific past championship (e.g. Previous Opens) so "Full rankings" links to that year's detail page instead of whichever championship is currently active. */
  championshipYear?: number | string;
  /** The player picked in the Player filter -- ringed, and added below the top rows if outside them. */
  highlightId?: string;
  /** My players, starred in the rows. */
  favoriteIds?: string[];
}) {
  // Always the top three ranked rows, all alike, as theopen.com's scoring cards: no feature row for
  // 1st and no note for a tie the cut runs through, so every card is the same height. The full
  // rankings carry the rest. A player short of a table's minimum only appears when picked.
  const top = category.rows.filter((row) => !row.unranked).slice(0, PREVIEW_COUNT);
  // Player ids reach the client as numbers (42), but a <select> hands back text ("42"), so compare
  // them as strings -- a strict number-to-string match is why the Player filter never matched anyone.
  const isPicked = (row: StatRow) => highlightId !== undefined && String(row.player.id) === String(highlightId);
  const isFavourite = (row: StatRow) => favoriteIds.map(String).includes(String(row.player.id));
  const extra = highlightId && !top.some(isPicked) ? category.rows.find(isPicked) : undefined;

  return (
    <div className="flex flex-col gap-px overflow-hidden border-y border-surface-dark-foreground/15 sm:border-x">
      <div className="flex items-center justify-between gap-3 bg-primary px-4 py-2.5">
        <h3 className="font-display text-[15px] font-bold uppercase leading-tight tracking-wide text-primary-foreground">{category.title}</h3>
        <Link
          href={championshipYear ? `/statistics/${category.key}?year=${championshipYear}` : `/statistics/${category.key}`}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-primary-foreground/30 px-3 py-1 text-xs font-bold uppercase tracking-wide text-primary-foreground transition-colors hover:border-accent hover:text-accent"
        >
          Full rankings <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="flex items-center justify-between bg-surface-dark-foreground/5 px-4 py-1.5 text-[11px] font-bold uppercase tracking-wide text-surface-dark-foreground/60">
        <span>Rank</span>
        <span>{category.columnLabel}</span>
      </div>

      {top.length === 0 ? (
        <div className="flex flex-col items-center gap-1 bg-primary py-8 text-center">
          <p className="text-sm text-primary-foreground/60">{category.emptyMessage ?? "Nothing recorded yet."}</p>
        </div>
      ) : (
        [...top, ...(extra ? [extra] : [])].map((row) => (
          <div
            key={row.player.id}
            className={cn(
              "flex min-h-12 items-center justify-between gap-4 border-b border-surface-dark-foreground/15 bg-accent/90 px-4 py-2 text-accent-foreground last:border-0",
              isPicked(row) && "ring-2 ring-inset ring-primary",
              row === extra && "border-t-4 border-t-primary",
            )}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="w-8 shrink-0 text-sm font-bold tabular-nums">
                {row.unranked ? "—" : `${row.tied ? "T" : ""}${row.position}`}
              </span>
              <button type="button" onClick={() => onSelectPlayer(row.player.id)} className="inline-flex min-w-0 items-center gap-1.5 font-menu text-[16px] hover:underline">
                {isFavourite(row) ? <Star className="h-3 w-3 shrink-0 fill-primary text-primary" aria-label="My player" /> : null}
                <span className="truncate">{surnameFirst(row.player.name)}</span>
              </button>
              <CountryFlag code={row.player.countryCode} className="h-3 w-4 shrink-0" />
            </div>
            <span className={cn(TILE_CLASS, "shrink-0 text-xs", category.useParColoring ? scorePillClass(row.value) : NEUTRAL_TILE_CLASS)}>
              {row.display}
            </span>
          </div>
        ))
      )}
    </div>
  );
}
