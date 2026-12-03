"use client";

import { Fragment, useState } from "react";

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
 * nought. A player with a row in the `presentKey` table played, so his missing figure is 0, not
 * unknown, and he ranks below everyone listed, tied with the rest of the field on 0.
 */
function orZero(categories: StatCategory[], key: string, presentKey: string, playerId: string): StatRow | undefined {
  const row = findRow(categories, key, playerId);
  if (row) return row;
  const field = categories.find((c) => c.key === presentKey)?.rows ?? [];
  const present = field.find((r) => r.player.id === playerId);
  if (!present) return undefined;
  const ahead = (categories.find((c) => c.key === key)?.rows ?? []).filter((r) => r.value > 0).length;
  return { ...present, value: 0, display: "0", position: ahead + 1, tied: field.length - ahead > 1, unranked: undefined };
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
  const row = (key: string) => findRow(categories, `${key}-${mode}`, playerId);
  const has = (key: string) => categories.some((c) => c.key === `${key}-${mode}`);
  const birdies = row("most-birdies-or-better");
  // A year is one round, where some tiles only repeat another (see withoutYearDuplicates in
  // statistics.ts): those show on the career cards alone. Only a year has the best nines.
  const oneYear = has("best-front-9");
  // Tables that list only players who made one: anyone else who played is on nought.
  const zero = (key: string, presentKey: string) => orZero(categories, `${key}-${mode}`, `${presentKey}-${mode}`, playerId);
  const eagles = zero("most-eagles-or-better", "most-birdies-or-better");
  const par4Eagles = zero("par-4-eagles", "most-birdies-or-better");
  const par5Eagles = zero("par-5-eagles", "most-birdies-or-better");
  // Career only: one championship is one round, so a per-round average there would only repeat the counts.
  const birdieAverage = row("birdie-average");
  const inSixties = orZero(categories, "rounds-in-the-60s-nett", "birdie-average-nett", playerId);

  return (
    // auto-fit rather than a fixed number of columns: the cards wrap to fit the popup or the
    // profile, and a single card takes the full width.
    <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3">
      <StatCard title="Scoring by par vs field">
        <StatValue row={row("par-3-scoring")} useParColoring label="Par 3s" />
        <StatValue row={row("par-4-scoring")} useParColoring label="Par 4s" />
        <StatValue row={row("par-5-scoring")} useParColoring label="Par 5s" />
      </StatCard>
      {/* A year only: a career's nines are averaged on the Career cards above instead. */}
      {oneYear ? (
        <StatCard title="Nines">
          <StatValue row={row("best-front-9")} useParColoring label="Front 9" />
          <StatValue row={row("best-back-9")} useParColoring label="Back 9" />
        </StatCard>
      ) : null}
      <StatCard title="Hole scores">
        <StatValue row={birdies} label="Birdies or Better" />
        {oneYear ? null : <StatValue row={row("most-birdies")} label="Birdies" />}
        <StatValue row={row("most-pars")} label="Pars" />
        <StatValue row={row("most-bogeys-or-worse")} label="Bogeys or Worse" />
      </StatCard>
      <StatCard title="Eagles">
        <StatValue row={eagles} label="Eagles or Better" />
        <StatValue row={par4Eagles} label="Par 4s" />
        <StatValue row={par5Eagles} label="Par 5s" />
        {oneYear ? null : <StatValue row={row("holes-per-eagle")} label="Holes per Eagle" />}
      </StatCard>
      {has("birdie-average") ? (
        <StatCard title="Per round">
          <StatValue row={birdieAverage} label="Birdie Average" />
          <StatValue row={row("bogey-average")} label="Bogey Average" />
          <StatValue row={row("stroke-differential")} useParColoring label="Stroke Differential" />
          {mode === "nett" ? <StatValue row={inSixties} label="Rounds in the 60s" /> : null}
        </StatCard>
      ) : null}
      {/* Shares of the holes played, so a no-return's shorter card compares fairly. Bounce Back is
          missing for a player who never went over par on a hole with another after it. */}
      <StatCard title="Hole rates">
        {oneYear ? null : (
          <>
            <StatValue row={row("birdie-or-better-percentage")} label="Birdie or Better" />
            <StatValue row={row("bogey-avoidance")} label="Bogey or Worse" />
          </>
        )}
        <StatValue row={row("birdie-to-bogey-ratio")} label="Birdie to Bogey" />
        <StatValue row={row("bounce-back")} label="Bounce Back" />
        <StatValue row={row("reverse-bounce-back")} label="Reverse Bounce Back" />
      </StatCard>
      <StatCard title="Birdie or better by par">
        <StatValue row={row("par-3-birdie-or-better")} label="Par 3s" />
        <StatValue row={row("par-4-birdie-or-better")} label="Par 4s" />
        <StatValue row={row("par-5-birdie-or-better")} label="Par 5s" />
      </StatCard>
      <StatCard title="Strokes Gained">
        <StatValue row={row("strokes-gained")} useParColoring label={strokesGainedLabel(thru)} />
      </StatCard>
    </div>
  );
}

const STREAK_MODES = [
  { mode: "nett", label: "Nett" },
  { mode: "scratch", label: "Scratch" },
] as const;

/** Nett and scratch side by side, a row of each in every card. */
function StreakCards({ categories, playerId, oneYear }: { categories: StatCategory[]; playerId: string; oneYear: boolean }) {
  const row = (key: string) => findRow(categories, key, playerId);
  // The under-par and birdie tables list only players with a run, so a player who has a streak
  // row but none there simply never had one: that's 0, ranked with everyone else on 0.
  const run = (key: string, mode: ScoringMode) => orZero(categories, key, `longest-par-or-better-streak-${mode}`, playerId);
  const modeRow = (label: string, children: React.ReactNode) => (
    <div className="flex w-full flex-col gap-2">
      <p className="text-xs font-bold uppercase tracking-wide text-surface-dark-foreground/70">{label}</p>
      <div className="flex flex-wrap gap-6">{children}</div>
    </div>
  );

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3">
      <StatCard title="Longest streaks">
        {STREAK_MODES.map(({ mode, label }) => (
          <Fragment key={mode}>
            {modeRow(
              label,
              <>
                <StatValue row={run(`longest-under-par-streak-${mode}`, mode)} label="Under Par" />
                {oneYear ? null : <StatValue row={run(`longest-birdie-streak-${mode}`, mode)} label="Birdies" />}
                <StatValue row={row(`longest-par-or-better-streak-${mode}`)} label="Par or Better" />
                <StatValue row={row(`longest-par-streak-${mode}`)} label="Par" />
                <StatValue row={row(`longest-bogey-or-worse-streak-${mode}`)} label="Bogey or Worse" />
              </>,
            )}
          </Fragment>
        ))}
      </StatCard>
      <StatCard title="Consecutive birdies by par">
        {STREAK_MODES.map(({ mode, label }) => (
          <Fragment key={mode}>
            {modeRow(
              label,
              <>
                <StatValue row={run(`consecutive-par-3-birdies-${mode}`, mode)} label="Par 3s" />
                <StatValue row={run(`consecutive-par-4-birdies-${mode}`, mode)} label="Par 4s" />
                <StatValue row={run(`consecutive-par-5-birdies-${mode}`, mode)} label="Par 5s" />
              </>,
            )}
          </Fragment>
        ))}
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
        <StreakCards categories={streakCategories} playerId={playerId} oneYear={nettCategories.some((c) => c.key === "best-front-9-nett")} />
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
