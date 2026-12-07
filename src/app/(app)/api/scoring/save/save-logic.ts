import type { ScoringSessionPayload } from "@/lib/scoring-session";
import { buildChangeRow, holeValue, sameHoleValue, type HoleValue, type ScoreActor } from "@/lib/scoring/score-changes";

/**
 * The actual write logic behind /api/scoring/save, pulled out of the route handler so it's
 * directly testable against the fake-payload harness (src/lib/live-blog/__fixtures__/fake-payload.ts)
 * without needing a real Payload instance. Structurally typed against just the Local API methods it
 * actually calls, loosely enough that both the real `payload` and the fake one satisfy it --
 * Payload's own generated per-collection generics aren't worth fighting here.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface ScoringPayloadClient {
  findByID: (args: { collection: string; id: string; depth?: number; req?: unknown }) => Promise<Record<string, unknown>>;
  find: (args: { collection: string; where?: unknown; sort?: string; limit?: number; req?: unknown }) => Promise<{ docs: Record<string, unknown>[] }>;
  update: (args: {
    collection: string;
    id: string;
    data: Record<string, unknown>;
    context?: Record<string, unknown>;
    req?: unknown;
  }) => Promise<Record<string, unknown>>;
  create: (args: { collection: string; data: Record<string, unknown>; req?: unknown }) => Promise<Record<string, unknown>>;
}

/**
 * Runs `work` with one scorecard held, so a second save of the same card waits until this one has
 * finished. `work` gets the request to pass to every Payload call, which puts them all in the
 * transaction holding the card. The route's version locks the card's row (see card-lock.ts).
 */
export type CardLock = <T>(scorecardId: string, work: (req: unknown) => Promise<T>) => Promise<T>;

/** No lock: for the tests that save from one phone at a time. The route always passes a real one. */
const unlocked: CardLock = (_scorecardId, work) => work(undefined);

export interface HoleUpdateInput {
  scorecardId: string;
  holeNumber: number;
  strokes?: number;
  noReturn?: boolean;
  /**
   * What the phone believed the server held for this hole when the scorer changed it. Undefined
   * from a phone still running the app from before this existed: those saves skip the conflict
   * check and behave exactly as they always did.
   */
  base?: { strokes?: number | null; noReturn?: boolean } | null;
  /** When the score was typed in on the phone (ms since epoch). Times a hole that reached the server late. */
  enteredAt?: number;
}

export interface SaveScoresResult {
  applied: { scorecardId: string; holeNumber: number; holesCompleted?: number }[];
  rejected: { scorecardId: string; holeNumber: number; reason: string }[];
  /**
   * Holes not saved because the server already holds a different score from someone else. `saved`
   * is that score, and `savedBy` whether a phone or the organiser saved it, so the phone can say which.
   */
  conflicts: { scorecardId: string; holeNumber: number; saved: HoleValue; savedBy: "phone" | "organiser" }[];
}

export const SESSION_REJECTION = "session no longer valid -- log in again";
export const SIGNED_REJECTION = "card signed -- ask the organiser";

/** How far back a phone's entry time is believed. Beyond this, or in the future, the sync time is used instead. */
const MAX_ENTRY_AGE_MS = 12 * 60 * 60 * 1000;

interface Group {
  id?: string | null;
  pinVersion?: number | null;
  players?: (string | { id: string | number })[] | null;
}

/**
 * The phone's entry time, if it is believable: not in the future (allowing a minute of clock
 * drift) and no more than 12 hours old, so a phone with a wrong clock can't move a hole to
 * another day.
 */
export function believableEntryTime(enteredAt: number | undefined, now = Date.now()): string | undefined {
  if (typeof enteredAt !== "number" || !Number.isFinite(enteredAt)) return undefined;
  if (enteredAt > now + 60_000 || now - enteredAt > MAX_ENTRY_AGE_MS) return undefined;
  return new Date(Math.min(enteredAt, now)).toISOString();
}

/**
 * Re-derives which scorecards this session is allowed to touch fresh from the database on every
 * call -- never trusts the client-supplied scorecardId alone. The session token itself carries no
 * scorecard IDs (see scoring-session.ts), only the group's identity, specifically so a stolen or
 * guessed token can never be replayed against a different group's scores, and so an admin
 * correcting a group's player list takes effect on the very next save with no re-login needed.
 * A marker's session is narrowed to the one player they mark.
 */
export async function loadSessionScorecards(payload: ScoringPayloadClient, session: ScoringSessionPayload) {
  const round = await payload.findByID({ collection: "tee-time-rounds", id: session.teeTimeRoundId }).catch(() => undefined);
  const group = ((round?.groups as Group[] | undefined) ?? []).find((g) => String(g.id) === session.groupId);
  if (!round || !group || (group.pinVersion ?? 1) !== session.pinVersion) return undefined;

  let playerIds = (group.players ?? []).map((p) => String(typeof p === "object" ? p.id : p));
  // An admin picking the group scores all of it, whatever the round's mode.
  const markerRound = round.scoringMode === "marker" && !session.viaAdmin;
  if (markerRound) {
    // A marker who hasn't yet said whose card they mark can't save anything. Treated like an
    // expired session, so a phone keeps the scores queued rather than throwing them away.
    if (!session.markedPlayerId || !playerIds.includes(session.markedPlayerId)) return undefined;
    playerIds = [session.markedPlayerId];
  }

  // Scoped by the round's own type, not by whether the session carries a championshipId. A
  // Practice round normally does have a championship set -- that is how it is filed under a year --
  // and trusting that field sent Friday's scores into Saturday's championship scorecards.
  // Re-checked here as well as at login so an already-issued session cannot do it either.
  const isChampionshipRound = round.round === "Championship";
  const scorecards = await payload.find({
    collection: "scorecards",
    where: isChampionshipRound && session.championshipId
      ? { and: [{ championship: { equals: session.championshipId } }, { player: { in: playerIds } }] }
      : { and: [{ teeTimeRound: { equals: session.teeTimeRoundId } }, { player: { in: playerIds } }] },
    limit: playerIds.length + 5,
  });
  return { round, group, scorecards: scorecards.docs };
}

/**
 * Whether the score a phone just clashed with was saved by a phone or by the organiser (the admin
 * field or the admin-scoring tool), from the hole's last applied change in the log. A hole with
 * no logged change counts as a phone's. Only runs on a conflict, so it costs nothing normally.
 */
async function whoSavedHole(payload: ScoringPayloadClient, scorecardId: unknown, holeNumber: number, req: unknown): Promise<"phone" | "organiser"> {
  const last = await payload.find({
    collection: "score-changes",
    where: { and: [{ scorecard: { equals: scorecardId } }, { holeNumber: { equals: holeNumber } }, { outcome: { equals: "applied" } }] },
    sort: "-changedAt",
    limit: 1,
    req,
  });
  const source = last.docs[0]?.source;
  return source === "admin" || source === "admin-tool" ? "organiser" : "phone";
}

/** Who this session is, for the score-change log. */
export function sessionActor(session: ScoringSessionPayload, deviceId?: string): ScoreActor {
  return { source: "phone", name: session.scorerName, playerId: session.scorerPlayerId, deviceId };
}

export async function saveScores(
  payload: ScoringPayloadClient,
  session: ScoringSessionPayload,
  updates: HoleUpdateInput[],
  deviceId?: string,
  lockCard: CardLock = unlocked,
): Promise<SaveScoresResult> {
  const result: SaveScoresResult = { applied: [], rejected: [], conflicts: [] };
  if (updates.length === 0) return result;

  const loaded = await loadSessionScorecards(payload, session);
  if (!loaded) {
    for (const u of updates) result.rejected.push({ scorecardId: u.scorecardId, holeNumber: u.holeNumber, reason: SESSION_REJECTION });
    return result;
  }
  // Which cards this session may touch. Their scores are not used: each card is read again below,
  // once it is held, so the comparison is against what is really saved at that moment.
  const sessionCardIds = new Set(loaded.scorecards.map((doc) => String(doc.id)));
  const actor = sessionActor(session, deviceId);

  /** A refused change is still logged, so the organiser sees it. */
  async function logRefused(
    card: Record<string, unknown>,
    holeNumber: number,
    before: HoleValue,
    after: HoleValue,
    outcome: "conflict" | "rejected-signed",
    req: unknown,
  ) {
    // Inside the card's transaction, like every other write here. Outside it, the row's foreign key
    // would wait for the card this save is holding. A failed insert fails the save, and the phone
    // keeps the hole and re-sends it.
    const row = buildChangeRow(card as { id: string }, { holeNumber, before, after }, outcome, "phone", actor);
    await payload.create({ collection: "score-changes", data: row as unknown as Record<string, unknown>, req });
  }

  // One card at a time, each held from its read to its last write. Without that, two phones saving
  // the same card at the same moment both read it before either wrote: neither saw the other's
  // score, so neither was flagged, and the second write -- of the WHOLE holes array -- silently
  // replaced the first (found in the 2026-12-07 two-phone test, hole 2). Different holes of one
  // card were lost the same way. The order of a card's own updates is kept.
  const updatesByCard = new Map<string, HoleUpdateInput[]>();
  for (const update of updates) {
    if (!sessionCardIds.has(update.scorecardId) || update.holeNumber < 1 || update.holeNumber > 18) {
      result.rejected.push({ scorecardId: update.scorecardId, holeNumber: update.holeNumber, reason: "not a scorecard in this group" });
      continue;
    }
    updatesByCard.set(update.scorecardId, [...(updatesByCard.get(update.scorecardId) ?? []), update]);
  }

  for (const [scorecardId, cardUpdates] of updatesByCard) {
    await lockCard(scorecardId, async (req) => {
      const card = await payload.findByID({ collection: "scorecards", id: scorecardId, depth: 0, req });
      for (const update of cardUpdates) await applyUpdate(card, update, req);
    });
  }

  return result;

  async function applyUpdate(card: Record<string, unknown>, update: HoleUpdateInput, req: unknown) {
    const holes = [...((card.holes as Record<string, unknown>[] | undefined) ?? [])];
    const index = update.holeNumber - 1;
    const stored = holeValue(holes[index] as { strokes?: number | null; noReturn?: boolean | null } | undefined);
    const incoming = holeValue({ strokes: update.strokes ?? null, noReturn: Boolean(update.noReturn) });

    // Already there: a retry, or a second phone agreeing. Nothing to write, and nothing to narrate.
    if (sameHoleValue(stored, incoming)) {
      result.applied.push({ scorecardId: update.scorecardId, holeNumber: update.holeNumber, holesCompleted: card.holesCompleted as number | undefined });
      return;
    }

    // A confirmed card belongs to the organiser now.
    if (card.signedAt) {
      await logRefused(card, update.holeNumber, stored, incoming, "rejected-signed", req);
      result.rejected.push({ scorecardId: update.scorecardId, holeNumber: update.holeNumber, reason: SIGNED_REJECTION });
      return;
    }

    // Someone else -- another phone, or an admin -- changed this hole after this phone last knew
    // it. Keep what's saved and flag it, rather than let a late sync quietly write over it.
    if (update.base !== undefined && !sameHoleValue(stored, holeValue(update.base))) {
      await logRefused(card, update.holeNumber, stored, incoming, "conflict", req);
      const savedBy = await whoSavedHole(payload, card.id, update.holeNumber, req);
      result.conflicts.push({ scorecardId: update.scorecardId, holeNumber: update.holeNumber, saved: stored, savedBy });
      return;
    }

    const wasBlank = stored.strokes == null && !stored.noReturn;
    const enteredAt = wasBlank ? believableEntryTime(update.enteredAt) : undefined;
    holes[index] = {
      ...(holes[index] ?? {}),
      holeNumber: update.holeNumber,
      // null, not undefined. Payload reads undefined as "field not supplied" and keeps whatever
      // was there, so clearing a score left the old one in the database while the phone showed it
      // gone -- and JSON.stringify drops an undefined key entirely on the way here, so a cleared
      // hole arrives with no strokes key at all. null is what actually empties it.
      strokes: incoming.strokes,
      noReturn: incoming.noReturn,
      // A hole entered with no signal reaches the server late. Its first-entered stamp (see
      // Scorecards' beforeValidate, which keeps a stamp it is handed) should say when it was
      // played, not when the phone found signal, or the leaderboard replay drags it forwards.
      ...(enteredAt ? { recordedAt: enteredAt } : {}),
    };

    // Deliberately no context.suppressLiveBlog -- the opposite of admin-scoring/save's bulk
    // backfill tool. On-course entry is real-time play, so generateLiveBlogPosts (Scorecards'
    // own afterChange hook) must fire exactly as it would for an admin typing a score in live.
    const updated = await payload.update({ collection: "scorecards", id: update.scorecardId, data: { holes }, context: { scoreActor: actor }, req });

    // Fold the result back into the cached card. Every update rewrites the WHOLE holes array, and
    // the cards are fetched once before this loop -- so without this, a second update for the same
    // scorecard rebuilds from the original snapshot and silently discards the first. One hole per
    // player per save hides it, but the offline queue flushes everything pending at once: a scorer
    // who loses signal for a few holes would have had all but the last of them thrown away on
    // reconnect, with the request still returning 200.
    (card as Record<string, unknown>).holes = (updated.holes as unknown) ?? holes;
    (card as Record<string, unknown>).holesCompleted = updated.holesCompleted;

    result.applied.push({ scorecardId: update.scorecardId, holeNumber: update.holeNumber, holesCompleted: updated.holesCompleted as number | undefined });
  }
}
