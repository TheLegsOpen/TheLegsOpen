import { describe, expect, it, vi } from "vitest";

import { believableEntryTime, saveScores, SESSION_REJECTION, SIGNED_REJECTION, type CardLock, type ScoringPayloadClient } from "./save-logic";
import { generateLiveBlogPosts } from "@/lib/live-blog/generate";
import { computeScorecardTotals } from "@/lib/scoring";
import { createFakePayload } from "@/lib/live-blog/__fixtures__/fake-payload";
import { CHAMPIONSHIP, PLAYERS, VENUE, VENUE_HOLES, findPlayer } from "@/lib/live-blog/__fixtures__/2013-replay-fixtures";
import type { PayloadRequest } from "payload";
import type { ScoringSessionPayload } from "@/lib/scoring-session";

const HOLE_INFOS = VENUE_HOLES.map((h) => ({ par: h.par, si: h.si }));

const TEE_TIME_ROUND_ID = "ttr-1";
const GROUP_A_ID = "group-a";
const GROUP_B_ID = "group-b";
const PLAYER_A_ID = "26"; // John Pow -- Group A, the group the tests log in as.
const PLAYER_B_ID = "24"; // Bobby Ferguson -- Group B, used to prove cross-group writes are rejected.

function blankScorecard(id: string, playerId: string) {
  return {
    id,
    player: findPlayer(playerId),
    championship: CHAMPIONSHIP,
    holes: Array.from({ length: 18 }, (_, i) => ({ holeNumber: i + 1, strokes: undefined, noReturn: false })),
    holesCompleted: 0,
    grossTotal: 0,
    nettTotal: 0,
    stablefordTotal: 0,
    toParGross: 0,
    toParNett: 0,
    noReturn: false,
    updatedAt: "2026-08-13T09:00:00.000Z",
    createdAt: "2026-08-13T09:00:00.000Z",
  };
}

function seedFixture() {
  const teeTimeRound = {
    id: TEE_TIME_ROUND_ID,
    round: "Championship",
    championship: CHAMPIONSHIP,
    date: "2026-08-13",
    archived: false,
    groups: [
      { id: GROUP_A_ID, time: "09.00", tee: "1st", players: [findPlayer(PLAYER_A_ID)], pin: "AAAAA", pinVersion: 1 },
      { id: GROUP_B_ID, time: "09.08", tee: "1st", players: [findPlayer(PLAYER_B_ID)], pin: "BBBBB", pinVersion: 1 },
    ],
  };

  const scorecardA = blankScorecard("sc-a", PLAYER_A_ID);
  const scorecardB = blankScorecard("sc-b", PLAYER_B_ID);

  const payload = createFakePayload({
    championships: [CHAMPIONSHIP] as unknown as (Record<string, unknown> & { id: string })[],
    players: PLAYERS as unknown as (Record<string, unknown> & { id: string })[],
    venues: [VENUE as unknown as Record<string, unknown> & { id: string }],
    scorecards: [scorecardA, scorecardB] as unknown as (Record<string, unknown> & { id: string })[],
    "tee-time-rounds": [teeTimeRound as unknown as Record<string, unknown> & { id: string }],
    globals: {
      "live-blog-config": { enabled: true, minimumSignificance: 35, cooldownSeconds: 90, maxPostsPerHour: 100 } as unknown as Record<string, unknown> & {
        id: string;
      },
    },
  });

  const sessionA: ScoringSessionPayload = {
    teeTimeRoundId: TEE_TIME_ROUND_ID,
    groupId: GROUP_A_ID,
    championshipId: String(CHAMPIONSHIP.id),
    pinVersion: 1,
  };

  return { payload: payload as unknown as ScoringPayloadClient, rawPayload: payload, sessionA, scorecardAId: "sc-a", scorecardBId: "sc-b" };
}

describe("saveScores", () => {
  it("applies an update for a scorecard genuinely in the session's own group", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    const result = await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: 4 }]);
    expect(result.rejected).toEqual([]);
    expect(result.applied).toHaveLength(1);

    const updated = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    expect((updated.holes as { holeNumber: number; strokes?: number; noReturn: boolean }[])[0]).toMatchObject({
      holeNumber: 1,
      strokes: 4,
      noReturn: false,
    });
  });

  it("rejects an update for a scorecard belonging to a different group", async () => {
    const { payload, sessionA, scorecardBId } = seedFixture();
    const result = await saveScores(payload, sessionA, [{ scorecardId: scorecardBId, holeNumber: 1, strokes: 4 }]);
    expect(result.applied).toEqual([]);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0].reason).toMatch(/not a scorecard in this group/);
  });

  it("rejects every update when the session's pinVersion is stale (e.g. the PIN was regenerated)", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    const staleSession: ScoringSessionPayload = { ...sessionA, pinVersion: 999 };
    const result = await saveScores(payload, staleSession, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: 4 }]);
    expect(result.applied).toEqual([]);
    expect(result.rejected[0].reason).toMatch(/log in again/);
  });

  it("records a No Return as strokes:null, noReturn:true -- null, so it actually clears any score already there", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 3, noReturn: true }]);

    const updated = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    expect((updated.holes as { holeNumber: number; strokes?: number; noReturn: boolean }[])[2]).toMatchObject({
      holeNumber: 3,
      strokes: null,
      noReturn: true,
    });
  });

  it("keeps every hole when one scorecard has several holes in the same batch", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();

    // What the offline queue flushes after a spell without signal: more than one hole for the same
    // player in a single request. Each update rewrites the whole holes array, so if the loop works
    // from the card it fetched before starting, all but the last are silently discarded.
    await saveScores(payload, sessionA, [
      { scorecardId: scorecardAId, holeNumber: 3, strokes: 4, noReturn: false },
      { scorecardId: scorecardAId, holeNumber: 7, strokes: 5, noReturn: false },
      { scorecardId: scorecardAId, holeNumber: 11, strokes: 6, noReturn: false },
    ]);

    const updated = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    const holes = updated.holes as { strokes?: number | null }[];
    expect(holes[2].strokes).toBe(4);
    expect(holes[6].strokes).toBe(5);
    expect(holes[10].strokes).toBe(6);
  });

  it("clears several holes at once without any of them coming back", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    await saveScores(payload, sessionA, [
      { scorecardId: scorecardAId, holeNumber: 3, strokes: 4, noReturn: false },
      { scorecardId: scorecardAId, holeNumber: 7, strokes: 5, noReturn: false },
    ]);
    await saveScores(payload, sessionA, [
      { scorecardId: scorecardAId, holeNumber: 3, noReturn: false },
      { scorecardId: scorecardAId, holeNumber: 7, noReturn: false },
    ]);

    const updated = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    const holes = updated.holes as { strokes?: number | null }[];
    expect(holes[2].strokes).toBeNull();
    expect(holes[6].strokes).toBeNull();
  });

  it("survives a real offline backlog -- every player, every hole, one flush", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();

    // Nine holes out of signal: what the queue hands over in one flush on reconnect. sc-b in this
    // fixture belongs to a different group by design, so this stays with the one card -- the bug
    // was per-scorecard anyway, since each update rewrote that card whole.
    const updates = [];
    for (let hole = 1; hole <= 9; hole++) {
      updates.push({ scorecardId: scorecardAId, holeNumber: hole, strokes: 3 + (hole % 3), noReturn: false });
    }

    const result = await saveScores(payload, sessionA, updates);
    expect(result.rejected).toHaveLength(0);

    const a = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    const holesA = a.holes as { strokes?: number | null }[];
    for (let hole = 1; hole <= 9; hole++) {
      expect(holesA[hole - 1].strokes).toBe(3 + (hole % 3));
    }
  });

  it("clears a score back to null when the hole arrives with no strokes", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 3, strokes: 5, noReturn: false }]);
    // What the phone sends after Clear: JSON.stringify drops an undefined strokes key entirely,
    // so the hole arrives with no strokes at all. This used to leave the 5 in place.
    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 3, noReturn: false }]);

    const updated = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    expect((updated.holes as { holeNumber: number; strokes?: number | null; noReturn: boolean }[])[2]).toMatchObject({
      holeNumber: 3,
      strokes: null,
      noReturn: false,
    });
  });

  it("never passes a suppressLiveBlog context to payload.update -- on-course saves are real-time, unlike the bulk admin-scoring tool", async () => {
    const { payload, rawPayload, sessionA, scorecardAId } = seedFixture();
    const updateSpy = vi.spyOn(rawPayload, "update");
    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: 4 }]);

    expect(updateSpy).toHaveBeenCalled();
    for (const call of updateSpy.mock.calls) {
      // The context carries only who scored, for the score-change log.
      expect((call[0] as { context?: Record<string, unknown> }).context?.suppressLiveBlog).toBeUndefined();
    }
  });

  it("logs who scored: the session's scorer and the phone's device id reach the update's context", async () => {
    const { payload, rawPayload, sessionA, scorecardAId } = seedFixture();
    const updateSpy = vi.spyOn(rawPayload, "update");
    await saveScores(payload, { ...sessionA, scorerName: "John Pow", scorerPlayerId: PLAYER_A_ID }, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: 4 }], "device-1");
    expect((updateSpy.mock.calls[0][0] as { context?: Record<string, unknown> }).context?.scoreActor).toEqual({
      source: "phone",
      name: "John Pow",
      playerId: PLAYER_A_ID,
      deviceId: "device-1",
    });
  });

  it("writes nothing when the hole already holds that score -- a retry or a second phone agreeing", async () => {
    const { payload, rawPayload, sessionA, scorecardAId } = seedFixture();
    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: 4 }]);
    const updateSpy = vi.spyOn(rawPayload, "update");
    const result = await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: 4, base: null }]);
    expect(result.applied).toHaveLength(1);
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("keeps the saved score and flags a conflict when someone else changed the hole after this phone last knew it", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    // Phone 1 enters a 4 on a blank hole.
    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 7, strokes: 4, base: null }], "phone-1");
    // Phone 2 still thinks the hole is blank and sends a 5.
    const result = await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 7, strokes: 5, base: null }], "phone-2");

    expect(result.applied).toEqual([]);
    expect(result.conflicts).toEqual([{ scorecardId: scorecardAId, holeNumber: 7, saved: { strokes: 4, noReturn: false }, savedBy: "phone" }]);
    const card = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    expect((card.holes as { strokes?: number }[])[6].strokes).toBe(4);
    const logged = (await payload.find({ collection: "score-changes" })).docs;
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ holeNumber: 7, before: "4", after: "5", outcome: "conflict", deviceId: "phone-2" });
  });

  it("says when the score it kept was the organiser's, so the phone doesn't blame another phone", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 7, strokes: 6, base: null }], "phone-1");
    // The fake runs no hooks, so log the organiser's correction the way Scorecards' afterChange would.
    await payload.create({
      collection: "score-changes",
      data: { scorecard: scorecardAId, holeNumber: 7, before: "–", after: "6", outcome: "applied", source: "admin", changedAt: "2026-08-13T10:00:00.000Z" },
    });
    const result = await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 7, strokes: 5, base: null }], "phone-2");
    expect(result.conflicts).toEqual([{ scorecardId: scorecardAId, holeNumber: 7, saved: { strokes: 6, noReturn: false }, savedBy: "organiser" }]);
  });

  it("applies a change whose base matches what's saved -- the scorer correcting their own score", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 7, strokes: 4, base: null }]);
    const result = await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 7, strokes: 5, base: { strokes: 4, noReturn: false } }]);
    expect(result.conflicts).toEqual([]);
    const card = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    expect((card.holes as { strokes?: number }[])[6].strokes).toBe(5);
  });

  it("refuses any phone change to a signed card, and logs it", async () => {
    const { payload, rawPayload, sessionA, scorecardAId } = seedFixture();
    await rawPayload.update({ collection: "scorecards", id: scorecardAId, data: { signedAt: "2026-08-13T16:00:00.000Z" } });
    const result = await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: 4 }]);
    expect(result.rejected).toEqual([{ scorecardId: scorecardAId, holeNumber: 1, reason: SIGNED_REJECTION }]);
    const logged = (await payload.find({ collection: "score-changes" })).docs;
    expect(logged[0]).toMatchObject({ outcome: "rejected-signed", after: "4" });
  });

  it("stamps a first-entered hole with the phone's entry time, so a late sync doesn't move it", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    const enteredAt = Date.now() - 40 * 60 * 1000;
    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 2, strokes: 4, base: null, enteredAt }]);
    const card = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    expect((card.holes as { recordedAt?: string }[])[1].recordedAt).toBe(new Date(enteredAt).toISOString());
  });

  it("confines a marker to the one card they mark", async () => {
    const { payload, rawPayload, sessionA, scorecardAId } = seedFixture();
    const round = await rawPayload.findByID({ collection: "tee-time-rounds", id: "ttr-1" });
    const groups = round.groups as { id: string; players: unknown[] }[];
    groups[0].players = [findPlayer(PLAYER_A_ID), findPlayer(PLAYER_B_ID)];
    await rawPayload.update({ collection: "tee-time-rounds", id: "ttr-1", data: { scoringMode: "marker", groups } });

    // Marking Bobby Ferguson: John Pow's card is off limits.
    const marking = { ...sessionA, markedPlayerId: PLAYER_B_ID };
    const result = await saveScores(payload, marking, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: 4 }]);
    expect(result.rejected[0].reason).toBe("not a scorecard in this group");

    // Without having said whose card they mark, nothing saves -- and it reads as a session problem, so the phone keeps the scores.
    const unidentified = await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: 4 }]);
    expect(unidentified.rejected[0].reason).toBe(SESSION_REJECTION);
  });

  it("really does let a live-blog post fire for an on-course save, end to end", async () => {
    const { payload, rawPayload, sessionA, scorecardAId } = seedFixture();
    const before = await payload.findByID({ collection: "scorecards", id: scorecardAId });

    await saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 1, strokes: HOLE_INFOS[0].par - 1 }]);

    // saveScores only merges the raw hole into holes[] -- exactly what a real beforeValidate hook
    // receives as input. fake-payload doesn't run hooks, so this reproduces what Scorecards'
    // beforeValidate would have computed on a real save, before generateLiveBlogPosts runs.
    const merged = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    const strokes = (merged.holes as { strokes?: number }[]).map((h) => h.strokes ?? null);
    const noReturns = (merged.holes as { noReturn?: boolean }[]).map((h) => Boolean(h.noReturn));
    const totals = computeScorecardTotals(strokes, noReturns, HOLE_INFOS, findPlayer(PLAYER_A_ID).championshipHandicap ?? 0);

    const doc = { ...merged, ...totals, scoreUpdatedAt: "2026-08-13T09:05:00.000Z" };
    const previousDoc = { ...before, scoreUpdatedAt: undefined };

    const req = { payload: rawPayload } as unknown as PayloadRequest;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await generateLiveBlogPosts({ doc, previousDoc, req, operation: "update", context: {} } as any);

    expect(rawPayload.liveBlogPosts().length).toBeGreaterThan(0);
  });
});

/**
 * One card at a time, like the row lock the route takes: a second save of the same card waits
 * until the first has finished. Different cards don't wait for each other.
 */
function cardMutex(): CardLock {
  const tails = new Map<string, Promise<void>>();
  return async (scorecardId, work) => {
    const before = tails.get(scorecardId) ?? Promise.resolve();
    let release!: () => void;
    tails.set(scorecardId, before.then(() => new Promise<void>((resolve) => (release = resolve))));
    await before;
    try {
      return await work(undefined);
    } finally {
      release();
    }
  };
}

describe("overlapping saves from two phones", () => {
  const blank = { strokes: null, noReturn: false };

  it("flags the second of two different scores for the same hole instead of silently overwriting the first", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    const lock = cardMutex();
    const [first, second] = await Promise.all([
      saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 2, strokes: 6, base: blank }], "phone-1", lock),
      saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 2, strokes: 5, base: blank }], "phone-2", lock),
    ]);

    expect(first.applied).toHaveLength(1);
    expect(second.applied).toEqual([]);
    expect(second.conflicts).toEqual([{ scorecardId: scorecardAId, holeNumber: 2, saved: { strokes: 6, noReturn: false }, savedBy: "phone" }]);
    const card = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    expect((card.holes as { strokes?: number }[])[1].strokes).toBe(6);
  });

  it("keeps both phones' scores when they save different holes of the same card at once", async () => {
    const { payload, sessionA, scorecardAId } = seedFixture();
    const lock = cardMutex();
    await Promise.all([
      saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 5, strokes: 4, base: blank }], "phone-1", lock),
      saveScores(payload, sessionA, [{ scorecardId: scorecardAId, holeNumber: 6, strokes: 3, base: blank }], "phone-2", lock),
    ]);

    const card = await payload.findByID({ collection: "scorecards", id: scorecardAId });
    const strokes = (card.holes as { strokes?: number }[]).map((h) => h.strokes);
    expect(strokes[4]).toBe(4);
    expect(strokes[5]).toBe(3);
  });
});

describe("believableEntryTime", () => {
  const now = Date.parse("2026-08-13T15:00:00.000Z");
  it("uses the phone's time when it is recent", () => {
    expect(believableEntryTime(now - 30 * 60 * 1000, now)).toBe("2026-08-13T14:30:00.000Z");
  });
  it("ignores a time in the future or more than 12 hours old -- a phone with a wrong clock", () => {
    expect(believableEntryTime(now + 10 * 60 * 1000, now)).toBeUndefined();
    expect(believableEntryTime(now - 13 * 60 * 60 * 1000, now)).toBeUndefined();
    expect(believableEntryTime(undefined, now)).toBeUndefined();
  });
  it("allows a minute of clock drift, clamped to now", () => {
    expect(believableEntryTime(now + 30_000, now)).toBe(new Date(now).toISOString());
  });
});
