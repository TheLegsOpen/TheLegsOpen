/**
 * Pure helpers behind the score-change log (the score-changes collection). Kept free of Payload
 * imports so they're unit-testable under vitest.
 */

export interface HoleValue {
  strokes: number | null;
  noReturn: boolean;
}

/** Normalises whatever a hole row holds (undefined, null, missing keys) into a comparable value. */
export function holeValue(hole: { strokes?: number | null; noReturn?: boolean | null } | null | undefined): HoleValue {
  return { strokes: hole?.noReturn ? null : (hole?.strokes ?? null), noReturn: Boolean(hole?.noReturn) };
}

export function sameHoleValue(a: HoleValue, b: HoleValue): boolean {
  return a.noReturn === b.noReturn && (a.noReturn || a.strokes === b.strokes);
}

/** How a hole reads in the log: "5", "NR", or "–" for blank. */
export function describeHoleValue(value: HoleValue): string {
  if (value.noReturn) return "NR";
  return value.strokes == null ? "–" : String(value.strokes);
}

export interface HoleChange {
  holeNumber: number;
  before: HoleValue;
  after: HoleValue;
}

/** Every hole whose strokes or NR differ between two versions of a card. Putts, fairways and timestamps don't count. */
export function diffHoles(
  previous: ({ strokes?: number | null; noReturn?: boolean | null } | null | undefined)[] | null | undefined,
  next: ({ strokes?: number | null; noReturn?: boolean | null } | null | undefined)[] | null | undefined,
): HoleChange[] {
  const changes: HoleChange[] = [];
  const length = Math.max(previous?.length ?? 0, next?.length ?? 0, 0);
  for (let i = 0; i < Math.min(length, 18); i++) {
    const before = holeValue(previous?.[i]);
    const after = holeValue(next?.[i]);
    if (!sameHoleValue(before, after)) changes.push({ holeNumber: i + 1, before, after });
  }
  return changes;
}

/**
 * Who made a change, passed to a scorecard update in its `context` as `scoreActor`. An update with
 * none is logged as the admin who is signed in (the Payload scorecard field), or "System".
 */
export interface ScoreActor {
  source: "phone" | "admin-tool";
  name?: string;
  playerId?: string;
  deviceId?: string;
}

export type ScoreChangeOutcome = "applied" | "conflict" | "rejected-signed";
export type ScoreChangeSource = "phone" | "admin" | "admin-tool";

export interface ScoreChangeRow {
  scorecard: string | number;
  player?: string | number | null;
  championship?: string | number | null;
  teeTimeRound?: string | number | null;
  holeNumber: number;
  before: string;
  after: string;
  outcome: ScoreChangeOutcome;
  source: ScoreChangeSource;
  scorer: string;
  scorerPlayer?: string | number | null;
  deviceId?: string | null;
  changedAt: string;
}

/**
 * Strips a relationship down to its id, whether Payload handed over the id or the populated doc.
 * A numeric string becomes a number: on this Postgres adapter Payload's validator accepts only a
 * number for a relationship id (see asRelationId in TeeTimeRounds.ts), and session ids are strings.
 */
export function relationId(value: unknown): string | number | null {
  if (value == null) return null;
  const id = typeof value === "object" ? (value as { id?: string | number }).id : (value as string | number);
  if (id == null) return null;
  return typeof id === "string" && /^\d+$/.test(id) ? Number(id) : id;
}

export function buildChangeRow(
  card: { id: string | number; player?: unknown; championship?: unknown; teeTimeRound?: unknown },
  change: HoleChange,
  outcome: ScoreChangeOutcome,
  source: ScoreChangeSource,
  actor: { name?: string; playerId?: string; deviceId?: string },
  now = new Date(),
): ScoreChangeRow {
  return {
    scorecard: relationId(card.id) ?? card.id,
    player: relationId(card.player),
    championship: relationId(card.championship),
    teeTimeRound: relationId(card.teeTimeRound),
    holeNumber: change.holeNumber,
    before: describeHoleValue(change.before),
    after: describeHoleValue(change.after),
    outcome,
    source,
    scorer: actor.name || (source === "phone" ? "Unknown scorer" : "System"),
    scorerPlayer: relationId(actor.playerId),
    deviceId: actor.deviceId ?? null,
    changedAt: now.toISOString(),
  };
}
