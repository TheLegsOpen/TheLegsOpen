"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { CHIP_CLASS, FIGURE_CHIP_CLASS, PlayerStatPanel, RankText, StatCard } from "@/components/leaderboard/player-stat-panel";
import { CAREER_RANK_MINIMUM, formatStrokeAverage, type CareerRank, type CareerSummary, type StrokeAverage } from "@/lib/career-summary";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { StatCategory } from "@/lib/statistics";

type Mode = "career" | "year";

export interface SixCategories {
  nettCategories: StatCategory[];
  scratchCategories: StatCategory[];
  streakCategories: StatCategory[];
  drivingCategories: StatCategory[];
  approachCategories: StatCategory[];
  puttingCategories: StatCategory[];
}

interface StatsTabProps {
  playerId: string;
  careerCategories: SixCategories;
  years: { year: number; championshipId: string }[];
  /** His own career figures, shown in Career mode above the field-ranked ones. */
  careerSummary?: CareerSummary;
  /** Where each of those figures ranks against every other player's, by figure key. */
  careerRanks?: Record<string, CareerRank>;
}

/**
 * One career figure: what it is, then the value in a box with its rank beside it. Same look as the
 * stat panel's figures. A scoring average adds its weighted figure in an outlined box on a second
 * row, each row with its own rank.
 */
function SummaryValue({
  value,
  weighted,
  label,
  rank,
  weightedRank,
}: {
  value: string;
  weighted?: string;
  label: string;
  rank?: CareerRank;
  weightedRank?: CareerRank;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm font-bold">{label}</p>
      <div className="flex items-center gap-2.5">
        <span className={cn(CHIP_CLASS, "min-w-[3.75rem]", FIGURE_CHIP_CLASS)} title={weighted ? "Actual" : undefined}>
          {value}
        </span>
        <RankText {...rank} />
      </div>
      {weighted ? (
        <div className="flex items-center gap-2.5">
          <span className={cn(CHIP_CLASS, "min-w-[3.75rem] border border-[#FFD062] text-[#FFD062]")} title="Weighted">
            {weighted}
          </span>
          <RankText {...weightedRank} />
        </div>
      ) : null}
    </div>
  );
}

/** A scoring average's tiles, actual over weighted, with the rank of each by its key in `ranks`. */
function averageValue(figure: StrokeAverage, ranks: Record<string, CareerRank>, key: string) {
  return {
    value: formatStrokeAverage(figure.average),
    rank: ranks[`${key}.actual`],
    weighted: figure.weighted === undefined ? undefined : formatStrokeAverage(figure.weighted),
    weightedRank: ranks[key],
  };
}

/** Says which tile is which, under each scoring average card. */
function TileKey() {
  return (
    <span className="mr-1 inline-flex items-center gap-1.5 align-middle">
      <span className="inline-block size-2.5 bg-[#FFD062]" aria-hidden="true" /> Actual
      <span className="ml-1 inline-block size-2.5 border border-[#FFD062]" aria-hidden="true" /> Weighted.
    </span>
  );
}

function CareerSummaryCard({ summary, ranks = {} }: { summary: CareerSummary; ranks?: Record<string, CareerRank> }) {
  if (!summary.nett && !summary.gross) return null;
  const rounds = (n: number) => `${n} round${n === 1 ? "" : "s"}`;
  const { subPar, nines } = summary;
  const nineCount = (n: number) => `${n} nine${n === 1 ? "" : "s"}`;
  const nineTiles = (["nett", "gross"] as const).flatMap((mode) =>
    (["front", "back"] as const).flatMap((side) => {
      const figure = nines?.[mode]?.[side];
      const label = `${side === "front" ? "Front" : "Back"} 9 ${mode === "nett" ? "nett" : "gross"}`;
      return figure
        ? [{ key: `${mode}-${side}`, ...averageValue(figure, ranks, `nines.${mode}.${side}`), label: `${label}, ${nineCount(figure.rounds)}` }]
        : [];
    }),
  );
  const teeTimeTiles = (["nett", "gross"] as const).flatMap((mode) =>
    (["early", "late"] as const).flatMap((half) => {
      const figure = summary.teeTimes?.[mode]?.[half];
      const label = `${half === "early" ? "Early" : "Late"} ${mode}`;
      return figure
        ? [{ key: `${mode}-${half}`, ...averageValue(figure, ranks, `teeTimes.${mode}.${half}`), label: `${label}, ${rounds(figure.rounds)}` }]
        : [];
    }),
  );
  return (
    <div className="flex flex-col gap-3">
      <StatCard
        title="Scoring average"
        note={
          <>
            <TileKey /> Completed rounds only, in strokes. Weighted is the PGA Tour&apos;s method: each round adjusted by par less that
            year&apos;s field average, so a hard year counts for more than an easy one. Each ranked from {CAREER_RANK_MINIMUM} rounds.
          </>
        }
      >
        {summary.nett ? <SummaryValue {...averageValue(summary.nett, ranks, "nett")} label={`Nett, ${rounds(summary.nett.rounds)}`} /> : null}
        {summary.gross ? <SummaryValue {...averageValue(summary.gross, ranks, "gross")} label={`Gross, ${rounds(summary.gross.rounds)}`} /> : null}
      </StatCard>
      {nineTiles.length > 0 ? (
        <StatCard
          title="Scoring average by nine"
          note={
            <>
              <TileKey /> Every complete nine, in strokes, a no-return&apos;s finished nine included; weighted against the field&apos;s
              average for that nine. Each ranked from {CAREER_RANK_MINIMUM} nines.
            </>
          }
        >
          {nineTiles.map((tile) => (
            <SummaryValue
              key={tile.key}
              value={tile.value}
              weighted={tile.weighted}
              label={tile.label}
              rank={tile.rank}
              weightedRank={tile.weightedRank}
            />
          ))}
        </StatCard>
      ) : null}
      {teeTimeTiles.length > 0 ? (
        <StatCard
          title="Scoring average by tee time"
          note={
            <>
              <TileKey /> Completed rounds, in strokes. Early is the first half of that year&apos;s groups off, late the second; the
              middle group of an odd number is in neither. Each ranked from {CAREER_RANK_MINIMUM} rounds.
            </>
          }
        >
          {teeTimeTiles.map((tile) => (
            <SummaryValue
              key={tile.key}
              value={tile.value}
              weighted={tile.weighted}
              label={tile.label}
              rank={tile.rank}
              weightedRank={tile.weightedRank}
            />
          ))}
        </StatCard>
      ) : null}
      {subPar ? (
        <StatCard
          title="Rounds under par"
          note={
            <>
              Completed rounds below par; level par doesn&apos;t count.
              {subPar.nett.bestStreak > 1 || subPar.gross.bestStreak > 1 ? " A no-return ends a run." : ""}
            </>
          }
        >
          <SummaryValue value={String(subPar.nett.rounds)} label="Nett" rank={ranks["subPar.nett"]} />
          {/* A run only says something beyond the count once it reaches two. Through 2026 nobody
              has been under par nett more than once (nine rounds in all, nine players), so until
              someone does, this would only repeat the count. */}
          {subPar.nett.bestStreak > 1 ? <SummaryValue value={String(subPar.nett.bestStreak)} label="Nett, most in a row" /> : null}
          {/* Nobody has finished a Legs Open under par gross (the lowest round is a 74, two
              over), so the gross figures only appear for a player who has. */}
          {subPar.gross.rounds > 0 ? <SummaryValue value={String(subPar.gross.rounds)} label="Gross" rank={ranks["subPar.gross"]} /> : null}
          {subPar.gross.bestStreak > 1 ? <SummaryValue value={String(subPar.gross.bestStreak)} label="Gross, most in a row" /> : null}
        </StatCard>
      ) : null}
    </div>
  );
}

export function StatsTab({ playerId, careerCategories, years, careerSummary, careerRanks }: StatsTabProps) {
  const [mode, setMode] = useState<Mode>("career");
  const [selectedChampionshipId, setSelectedChampionshipId] = useState<string | undefined>(undefined);
  const [cache, setCache] = useState<Record<string, SixCategories>>({});

  async function loadYear(championshipId: string) {
    if (cache[championshipId]) return;
    const res = await fetch(`/api/players/year-stats?championshipId=${championshipId}`);
    if (!res.ok) return;
    const data = (await res.json()) as SixCategories;
    setCache((prev) => ({ ...prev, [championshipId]: data }));
  }

  function selectYearMode() {
    setMode("year");
    // years is newest-first, so the most recent year this player has stats for is the sane default.
    const championshipId = selectedChampionshipId ?? years[0]?.championshipId;
    setSelectedChampionshipId(championshipId);
    if (championshipId) void loadYear(championshipId);
  }

  function selectChampionship(championshipId: string) {
    setSelectedChampionshipId(championshipId);
    void loadYear(championshipId);
  }

  const active = mode === "career" ? careerCategories : selectedChampionshipId ? cache[selectedChampionshipId] : undefined;
  const isLoading = mode === "year" && !active;

  return (
    <div className="-mx-5 flex flex-col gap-6 bg-primary px-5 py-6 text-white sm:mx-0 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode("career")}
            className={cn(
              "rounded-full border px-4 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors",
              mode === "career"
                ? "border-accent bg-accent text-accent-foreground"
                : "border-white/30 text-white hover:border-accent hover:text-accent",
            )}
          >
            Career
          </button>
          <button
            type="button"
            onClick={selectYearMode}
            disabled={years.length === 0}
            className={cn(
              "rounded-full border px-4 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors",
              mode === "year"
                ? "border-accent bg-accent text-accent-foreground"
                : "border-white/30 text-white hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/30 disabled:hover:text-white",
            )}
          >
            Year
          </button>
        </div>

        {mode === "year" ? (
          <label className="relative inline-flex w-fit items-center gap-2 rounded-full border border-white/30 px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-white">
            <span className="sr-only">Select year</span>
            <select
              value={selectedChampionshipId}
              onChange={(e) => selectChampionship(e.target.value)}
              className="cursor-pointer appearance-none bg-transparent pr-5 text-white focus:outline-none [&>option]:text-foreground"
            >
              {years.map((y) => (
                <option key={y.championshipId} value={y.championshipId}>
                  {y.year}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-4 h-4 w-4" />
          </label>
        ) : null}
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : null}

      {mode === "career" && careerSummary ? <CareerSummaryCard summary={careerSummary} ranks={careerRanks} /> : null}

      {isLoading ? null : active ? (
        <PlayerStatPanel
          playerId={playerId}
          nettCategories={active.nettCategories}
          scratchCategories={active.scratchCategories}
          streakCategories={active.streakCategories}
          drivingCategories={active.drivingCategories}
          approachCategories={active.approachCategories}
          puttingCategories={active.puttingCategories}
          mainThru="F"
          scratchThru="F"
        />
      ) : null}
    </div>
  );
}
