"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { adoptServerScores, forgetHoles, getUnsyncedHoles, markHolesSynced } from "@/lib/scoring/offline-db";
import { getDeviceId } from "@/lib/scoring/device-id";
// SESSION_REJECTION: the session no longer checks out, so the hole stays queued for after the
// scorer logs back in. Anything else saveScores rejects is a permanent refusal, not a retryable one.
import { SESSION_REJECTION, SIGNED_REJECTION } from "@/app/(app)/api/scoring/save/save-logic";

const POLL_INTERVAL_MS = 15_000;

/** A hole the server would not take from this phone, for the scoring screen to explain. */
export interface SyncNotice {
  scorecardId: string;
  holeNumber: number;
  /** conflict: someone else's score is saved and was kept. signed: the card is confirmed. */
  kind: "conflict" | "signed";
  /** The score the server kept (conflict only). */
  saved?: { strokes: number | null; noReturn: boolean };
  /** Who saved the score that was kept (conflict only). Absent from an older server: read as a phone. */
  savedBy?: "phone" | "organiser";
  /** The score this phone tried to save. */
  refused: { strokes?: number; noReturn: boolean };
}

/**
 * Holes per request when flushing a backlog.
 *
 * The server applies updates one at a time, and every one fires Scorecards' afterChange hooks --
 * live-blog generation included, which runs its own leaderboard queries. A scorer who was out of
 * signal for nine holes comes back with 36 of them (four players x nine), and sending that as one
 * request risks outrunning the function timeout. Nothing would then be marked synced, so the next
 * attempt would send the same oversized batch and fail the same way: a backlog that can never
 * drain, which is the one failure this queue exists to prevent.
 *
 * Chunking makes the flush incremental instead of all-or-nothing. Each chunk that lands is marked
 * synced and never sent again, so progress is kept even if signal dies again part-way through.
 */
const SYNC_CHUNK_SIZE = 8;

interface SaveResponse {
  applied: { scorecardId: string; holeNumber: number }[];
  rejected: { scorecardId: string; holeNumber: number; reason: string }[];
  /** Absent from a server still running the code from before conflicts were checked. */
  conflicts?: { scorecardId: string; holeNumber: number; saved: { strokes: number | null; noReturn: boolean }; savedBy?: "phone" | "organiser" }[];
}

/**
 * Drives the offline queue (src/lib/scoring/offline-db.ts): fires a sync attempt on mount, on the
 * `online` event, whenever the tab becomes visible again, and on a ~15s foreground poll while the
 * tab stays open. Deliberately not the Background Sync API -- support for it is unreliable-to-
 * absent on iOS Safari, which this golf-course audience will include, so the primary mechanism has
 * to work with nothing more than "the tab is open," not a service worker background event.
 */
export function useOfflineSync() {
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [notices, setNotices] = useState<SyncNotice[]>([]);
  const dismissNotices = useCallback(() => setNotices([]), []);
  const syncingRef = useRef(false);

  const refreshPendingCount = useCallback(async () => {
    const unsynced = await getUnsyncedHoles();
    setPendingCount(unsynced.length);
  }, []);

  const sync = useCallback(async () => {
    if (syncingRef.current) return;
    const unsynced = await getUnsyncedHoles();
    if (unsynced.length === 0) {
      setPendingCount(0);
      return;
    }

    syncingRef.current = true;
    setSyncing(true);
    try {
      for (let i = 0; i < unsynced.length; i += SYNC_CHUNK_SIZE) {
        const chunk = unsynced.slice(i, i + SYNC_CHUNK_SIZE);
        const res = await fetch("/api/scoring/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deviceId: getDeviceId(),
            updates: chunk.map((h) => ({
              scorecardId: h.scorecardId,
              holeNumber: h.holeNumber,
              strokes: h.strokes,
              noReturn: h.noReturn,
              base: h.base,
              enteredAt: h.enteredAt,
            })),
          }),
        });

        if (res.status === 401) {
          setSessionExpired(true);
          return;
        }
        if (!res.ok) {
          // Stop here rather than pressing on: whatever stopped this chunk will most likely stop
          // the next. Everything not yet marked stays queued for the next trigger.
          break;
        }

        const body = (await res.json()) as SaveResponse;
        await markHolesSynced(body.applied.map((a) => `${a.scorecardId}:${a.holeNumber}`));

        // Someone else's score was kept. The phone takes it on, and the scoring screen says so.
        const conflicts = body.conflicts ?? [];
        await adoptServerScores(conflicts.map((c) => ({ key: `${c.scorecardId}:${c.holeNumber}`, saved: c.saved })));
        const byKey = new Map(chunk.map((h) => [`${h.scorecardId}:${h.holeNumber}`, h]));
        const refusedValue = (scorecardId: string, holeNumber: number) => {
          const h = byKey.get(`${scorecardId}:${holeNumber}`);
          return { strokes: h?.strokes, noReturn: Boolean(h?.noReturn) };
        };
        const newNotices: SyncNotice[] = [
          ...conflicts.map((c) => ({ ...c, kind: "conflict" as const, refused: refusedValue(c.scorecardId, c.holeNumber) })),
          ...body.rejected
            .filter((r) => r.reason === SIGNED_REJECTION)
            .map((r) => ({ scorecardId: r.scorecardId, holeNumber: r.holeNumber, kind: "signed" as const, refused: refusedValue(r.scorecardId, r.holeNumber) })),
        ];
        if (newNotices.length > 0) setNotices((prev) => [...prev, ...newNotices]);

        // A hole the server says does not belong to this group is never going to be accepted:
        // typically one left over from a previous round on a phone now signed in to a different
        // group. Without this it stays unsynced and is re-sent on every trigger -- every 15 seconds,
        // all day, for a write that can only ever be refused. Dropping it is the only outcome that
        // ends.
        //
        // Session rejections are deliberately left queued: those become valid again once the scorer
        // logs back in, and sessionExpired above already sends them there.
        const permanentlyRejected = body.rejected
          .filter((r) => r.reason !== SESSION_REJECTION)
          .map((r) => `${r.scorecardId}:${r.holeNumber}`);
        if (permanentlyRejected.length > 0) await forgetHoles(permanentlyRejected);
        // Show the backlog draining chunk by chunk rather than jumping at the end.
        await refreshPendingCount();
      }
      // A thrown network error (caught below) leaves everything still unmarked queued -- the next
      // trigger (poll/online/visibility) retries automatically. No error is surfaced here; losing
      // connectivity mid-round is the expected case this exists to survive.
    } catch {
      // offline -- leave queued, retry on the next trigger
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      await refreshPendingCount();
    }
  }, [refreshPendingCount]);

  useEffect(() => {
    // The first count and sync start from a microtask rather than the effect body: both only touch
    // state after an await, but the lint rule can't see that and flags a direct call. Same timing
    // for practical purposes -- it runs before anything else gets a turn.
    queueMicrotask(() => {
      void refreshPendingCount();
      void sync();
    });

    const interval = setInterval(sync, POLL_INTERVAL_MS);
    function handleOnline() {
      sync();
    }
    function handleVisibility() {
      if (document.visibilityState === "visible") sync();
    }
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [sync, refreshPendingCount]);

  return { pendingCount, syncing, sessionExpired, syncNow: sync, notices, dismissNotices };
}
