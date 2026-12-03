"use client";

import { useState } from "react";

import { cn, ordinal } from "@/lib/utils";
import { scorePillClass, TILE_CLASS, NEUTRAL_TILE_CLASS } from "@/components/leaderboard/leaderboard-table";
import type { StatCategory, StatRow } from "@/lib/statistics";
import type { ScoringMode } from "@/lib/data/scoring-statistics";

type StatTabKey = "nett" | "scratch" | "streaks" | "driving" | "approach" | "putting";

/** Add a new entry here (plus a case in the switch below) to bring on another stat category later. */
const STAT_TABS: { key: StatTabKey; label: string }[] = [
  { key: "nett", label: "Nett Scoring" },
  { key: "scratch", label: "Scratch Scoring" },
  { key: "streaks", label: "Streaks" },
  { key: "driving", label: "Driving" },
  { key: "approach", label: "Approach" },
  { key: "putting", label: "Putting" },
];

function findRow(categories: StatCategory[], key: string, playerId: string): StatRow | undefined {
  return categories.find((category) => category.key === key)?.rows.find((row) => row.player.id === playerId);
}

function StatCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border border-surface-dark-foreground/15 bg-surface-dark-foreground/5 p-4">
      <p className="mb-3 font-display text-base font-bold">{title}</p>
      <div className="flex flex-wrap gap-6">{children}</div>
    </div>
  );
}

/**
 * The tables that list only players who made one (eagles, birdie runs) leave out everyone on
 * nought. A player with a row in `present` played, so his missing figure is 0, not unknown.
 */
function orZero(row: StatRow | undefined, present: StatRow | undefined): StatRow | undefined {
  return row ?? (present ? { ...present, value: 0, display: "0", position: undefined, tied: undefined } : undefined);
}

function StatValue({ row, useParColoring, label }: { row: StatRow | undefined; useParColoring?: boolean; label: string }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="flex items-center gap-2">
        <span className={cn(TILE_CLASS, "min-w-[3rem]", row && useParColoring ? scorePillClass(row.value) : NEUTRAL_TILE_CLASS)}>
          {row ? row.display : "—"}
        </span>
        {row?.position ? (
          <span className="text-sm text-surface-dark-foreground/60">
            {row.tied ? "T" : ""}
            {ordinal(row.position)}
          </span>
        ) : null}
      </div>
      <p className="text-xs uppercase tracking-wide text-surface-dark-foreground/50">{label}</p>
    </div>
  );
}

/** "NR" and "WD" come from the popup for a no-return or withdrawn card, which has no Strokes Gained figure. */
function strokesGainedLabel(thru: string): string {
  if (thru === "NR") return "No return";
  if (thru === "WD") return "Withdrawn";
  return `Thru ${formatThru(thru)} of 18 holes`;
}

function formatThru(thru: string): string {
  if (thru === "F") return "18";
  if (thru === "-") return "0";
  return thru;
}

function ScoringCards({
  categories,
  mode,
  playerId,
  thru,
}: {
  categories: StatCategory[];
  mode: ScoringMode;
  playerId: string;
  thru: string;
}) {
  const par3 = findRow(categories, `par-3-scoring-${mode}`, playerId);
  const par4 = findRow(categories, `par-4-scoring-${mode}`, playerId);
  const par5 = findRow(categories, `par-5-scoring-${mode}`, playerId);
  const birdies = findRow(categories, `most-birdies-or-better-${mode}`, playerId);
  const bogeys = findRow(categories, `most-bogeys-or-worse-${mode}`, playerId);
  const strokesGained = findRow(categories, `strokes-gained-${mode}`, playerId);
  const birdieRate = findRow(categories, `birdie-or-better-percentage-${mode}`, playerId);
  const bogeyRate = findRow(categories, `bogey-avoidance-${mode}`, playerId);
  const bounceBack = findRow(categories, `bounce-back-${mode}`, playerId);
  const birdiesOnly = findRow(categories, `most-birdies-${mode}`, playerId);
  const par4Eagles = orZero(findRow(categories, `par-4-eagles-${mode}`, playerId), birdies);
  const par5Eagles = orZero(findRow(categories, `par-5-eagles-${mode}`, playerId), birdies);
  // Career only: one championship is one round, so a per-round average there would only repeat the counts.
  const hasPerRound = categories.some((c) => c.key === `birdie-average-${mode}`);
  const birdieAverage = findRow(categories, `birdie-average-${mode}`, playerId);
  const bogeyAverage = findRow(categories, `bogey-average-${mode}`, playerId);
  const strokeDifferential = findRow(categories, `stroke-differential-${mode}`, playerId);
  const inSixties = orZero(findRow(categories, "rounds-in-the-60s-nett", playerId), birdieAverage);

  return (
    // These three stacked, which is what forced the popup to scroll: each card was 969px wide
    // carrying 252, 213 and 114px of content, so the panel spent 380px of height on about a
    // third of a row's worth of numbers. Side by side they come to one row.
    //
    // auto-fit rather than a fixed three columns because the other tabs put a single card
    // through here-shaped markup: with one item the empty tracks collapse and it takes the full
    // width, and on a narrow dialog the three wrap to two then one on their own.
    <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3">
      <StatCard title="Scoring by par vs field">
        <StatValue row={par3} useParColoring label="Par 3s" />
        <StatValue row={par4} useParColoring label="Par 4s" />
        <StatValue row={par5} useParColoring label="Par 5s" />
      </StatCard>
      <StatCard title="Hole scores">
        <StatValue row={birdies} label="Birdies or Better" />
        <StatValue row={birdiesOnly} label="Birdies" />
        <StatValue row={bogeys} label="Bogeys or Worse" />
      </StatCard>
      <StatCard title="Eagles by par">
        <StatValue row={par4Eagles} label="Par 4s" />
        <StatValue row={par5Eagles} label="Par 5s" />
      </StatCard>
      {hasPerRound ? (
        <StatCard title="Per round">
          <StatValue row={birdieAverage} label="Birdie Average" />
          <StatValue row={bogeyAverage} label="Bogey Average" />
          <StatValue row={strokeDifferential} useParColoring label="Stroke Differential" />
          {mode === "nett" ? <StatValue row={inSixties} label="Rounds in the 60s" /> : null}
        </StatCard>
      ) : null}
      {/* Shares of the holes played, so a no-return's shorter card compares fairly. Bounce Back is
          missing for a player who never went over par on a hole with another after it. */}
      <StatCard title="Hole rates">
        <StatValue row={birdieRate} label="Birdie or Better" />
        <StatValue row={bogeyRate} label="Bogey or Worse" />
        <StatValue row={bounceBack} label="Bounce Back" />
      </StatCard>
      <StatCard title="Strokes Gained">
        <StatValue row={strokesGained} useParColoring label={strokesGainedLabel(thru)} />
      </StatCard>
    </div>
  );
}

function StreakCards({ categories, playerId }: { categories: StatCategory[]; playerId: string }) {
  const parOrBetter = findRow(categories, "longest-par-or-better-streak-nett", playerId);
  const parStreak = findRow(categories, "longest-par-streak-nett", playerId);
  const bogeyOrWorse = findRow(categories, "longest-bogey-or-worse-streak-nett", playerId);
  // The under-par table lists only players with a hole under par, so a player who has a streak
  // row but no under-par row simply never went under: that's 0, not a missing figure.
  const underPar =
    findRow(categories, "longest-under-par-streak-nett", playerId) ?? (parOrBetter ? { ...parOrBetter, value: 0, display: "0", position: undefined } : undefined);

  // Birdie runs list only players with one, so the same 0 for anyone else who played.
  const birdieRun = (key: string) => orZero(findRow(categories, key, playerId), parOrBetter);

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3">
      <StatCard title="Longest streaks">
        <StatValue row={underPar} label="Under Par" />
        <StatValue row={birdieRun("longest-birdie-streak-nett")} label="Birdies" />
        <StatValue row={parOrBetter} label="Par or Better" />
        <StatValue row={parStreak} label="Par" />
        <StatValue row={bogeyOrWorse} label="Bogey or Worse" />
      </StatCard>
      <StatCard title="Consecutive birdies by par">
        <StatValue row={birdieRun("consecutive-par-3-birdies-nett")} label="Par 3s" />
        <StatValue row={birdieRun("consecutive-par-4-birdies-nett")} label="Par 4s" />
        <StatValue row={birdieRun("consecutive-par-5-birdies-nett")} label="Par 5s" />
      </StatCard>
    </div>
  );
}

function DrivingCards({ categories, playerId }: { categories: StatCategory[]; playerId: string }) {
  const fairwaysHit = findRow(categories, "fairways-hit", playerId);
  const strokesGained = findRow(categories, "driving-strokes-gained", playerId);

  return (
    <StatCard title="Driving">
      <StatValue row={fairwaysHit} label="Fairways Hit" />
      <StatValue row={strokesGained} useParColoring label="Strokes Gained" />
    </StatCard>
  );
}

function ApproachCards({ categories, playerId }: { categories: StatCategory[]; playerId: string }) {
  const gir = findRow(categories, "greens-in-regulation", playerId);
  const strokesGained = findRow(categories, "approach-strokes-gained", playerId);

  return (
    <StatCard title="Approach">
      <StatValue row={gir} label="Greens in Regulation" />
      <StatValue row={strokesGained} useParColoring label="Strokes Gained" />
    </StatCard>
  );
}

function PuttingCards({ categories, playerId }: { categories: StatCategory[]; playerId: string }) {
  const putts = findRow(categories, "putts", playerId);
  const strokesGained = findRow(categories, "putting-strokes-gained", playerId);

  return (
    <StatCard title="Putting">
      <StatValue row={putts} label="Number of Putts" />
      <StatValue row={strokesGained} useParColoring label="Strokes Gained" />
    </StatCard>
  );
}

export function PlayerStatPanel({
  playerId,
  nettCategories,
  scratchCategories,
  streakCategories,
  drivingCategories,
  approachCategories,
  puttingCategories,
  mainThru,
  scratchThru,
}: {
  playerId: string;
  nettCategories: StatCategory[];
  scratchCategories: StatCategory[];
  streakCategories: StatCategory[];
  drivingCategories: StatCategory[];
  approachCategories: StatCategory[];
  puttingCategories: StatCategory[];
  mainThru: string;
  scratchThru: string;
}) {
  const [tab, setTab] = useState<StatTabKey>("nett");

  // Driving, Approach and Putting need fairways, greens and putts entered hole by hole, which the
  // Legs Open has never recorded. Their buttons only appear once someone has a non-zero figure in
  // one, so they come back on their own if those stats are ever kept; until then they only led to
  // boxes of noughts. Non-zero rather than "has rows": a hole with a score but no fairway or green
  // ticked is counted as missed, so every player gets a 0/14 fairways row whether anything was
  // recorded or not.
  const hasFigures = (categories: StatCategory[]) => categories.some((c) => c.rows.some((r) => r.value !== 0));
  const recorded: Partial<Record<StatTabKey, boolean>> = {
    driving: hasFigures(drivingCategories),
    approach: hasFigures(approachCategories),
    putting: hasFigures(puttingCategories),
  };
  const tabs = STAT_TABS.filter((t) => recorded[t.key] !== false);

  const hasAnyData = [nettCategories, scratchCategories, streakCategories, drivingCategories, approachCategories, puttingCategories].some(
    (categories) => categories.some((category) => category.rows.some((row) => row.player.id === playerId)),
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "rounded-full border px-4 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors",
              tab === t.key
                ? "border-accent bg-accent text-accent-foreground"
                : "border-surface-dark-foreground/30 text-surface-dark-foreground hover:border-accent hover:text-accent",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!hasAnyData ? (
        <p className="border border-dashed border-surface-dark-foreground/20 p-4 text-sm text-surface-dark-foreground/60">
          No statistics yet — this player hasn&apos;t posted a score.
        </p>
      ) : tab === "nett" ? (
        <ScoringCards categories={nettCategories} mode="nett" playerId={playerId} thru={mainThru} />
      ) : tab === "scratch" ? (
        <ScoringCards categories={scratchCategories} mode="scratch" playerId={playerId} thru={scratchThru} />
      ) : tab === "streaks" ? (
        <StreakCards categories={streakCategories} playerId={playerId} />
      ) : tab === "driving" ? (
        <DrivingCards categories={drivingCategories} playerId={playerId} />
      ) : tab === "approach" ? (
        <ApproachCards categories={approachCategories} playerId={playerId} />
      ) : (
        <PuttingCards categories={puttingCategories} playerId={playerId} />
      )}
    </div>
  );
}
