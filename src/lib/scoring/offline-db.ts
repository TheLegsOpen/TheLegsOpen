import { openDB, type IDBPDatabase } from "idb";

/**
 * Local-first save queue for the on-course scoring app. Every hole entered writes here
 * immediately, synced to the server opportunistically (see use-offline-sync.ts) -- a scorer never
 * loses a hole to patchy course signal, and never has to wait for a network round trip to move on
 * to the next hole.
 *
 * Two stores: pending-holes (the actual queue, one row per scorecard+hole) and group-cache (a
 * snapshot of the server-provided group/player/hole-info data, so a page that reloads while
 * signal is merely weak-but-present can render immediately from cache rather than waiting on a
 * fresh server round trip -- this does NOT make a full page load work with zero connectivity at
 * all; that needs the app shell itself to be served from a service worker, which is Stage 3, not
 * this).
 */

const DB_NAME = "legs-open-scoring";
const DB_VERSION = 1;
const HOLES_STORE = "pending-holes";
const GROUP_CACHE_STORE = "group-cache";
const GROUP_CACHE_KEY = "current";

export interface PendingHole {
  key: string;
  scorecardId: string;
  holeNumber: number;
  strokes?: number;
  noReturn: boolean;
  updatedAt: number;
  synced: boolean;
  /**
   * What the server held for this hole before this phone changed it -- sent with the save, so the
   * server can tell a correction from a clash with another phone (see save-logic.ts). Undefined on
   * a row queued before this existed, which the server then saves without checking.
   */
  base?: { strokes: number | null; noReturn: boolean } | null;
  /** When the score was first typed in, kept across edits until it syncs. Times a hole that synced late. */
  enteredAt?: number;
}

export type HoleScore = { strokes?: number | null; noReturn?: boolean };

function asBase(value: HoleScore | undefined | null): { strokes: number | null; noReturn: boolean } {
  return { strokes: value?.noReturn ? null : (value?.strokes ?? null), noReturn: Boolean(value?.noReturn) };
}

function sameScore(a: HoleScore | undefined | null, b: HoleScore | undefined | null): boolean {
  const x = asBase(a);
  const y = asBase(b);
  return x.noReturn === y.noReturn && (x.noReturn || x.strokes === y.strokes);
}

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (typeof indexedDB === "undefined") {
    throw new Error("IndexedDB isn't available in this environment.");
  }
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(HOLES_STORE)) {
          db.createObjectStore(HOLES_STORE, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(GROUP_CACHE_STORE)) {
          db.createObjectStore(GROUP_CACHE_STORE);
        }
      },
    });
  }
  return dbPromise;
}

function holeKey(scorecardId: string, holeNumber: number): string {
  return `${scorecardId}:${holeNumber}`;
}

/**
 * `server` is what the server held for this hole when the page loaded. It becomes the hole's base
 * the first time this phone touches it; after that the base is this phone's own last synced value.
 */
export async function queueHoleUpdate(
  update: { scorecardId: string; holeNumber: number; strokes?: number; noReturn: boolean },
  server?: HoleScore,
): Promise<void> {
  const db = await getDb();
  const key = holeKey(update.scorecardId, update.holeNumber);
  const existing = (await db.get(HOLES_STORE, key)) as PendingHole | undefined;
  const now = Date.now();
  if (!existing) {
    // Never touched by this phone, and already what the server holds: nothing to send. Saving a
    // hole sends every player on it, so this is most of them once another phone is scoring too.
    if (server && sameScore(server, update)) return;
    await db.put(HOLES_STORE, { ...update, key, updatedAt: now, synced: false, base: server ? asBase(server) : undefined, enteredAt: now } satisfies PendingHole);
    return;
  }
  // Re-marking an already-synced hole as unsynced re-sends it to the server, which re-fires
  // Scorecards' afterChange hook (generateLiveBlogPosts included) as if it were a brand new score
  // -- observed live: a duplicated "Save & Next Hole" call (double-tap, a re-mount picking the
  // hole back up, patchy signal prompting a retry) produced two live-blog posts for the same
  // real event. If the value genuinely hasn't changed since the last sync, there's nothing new to
  // send, so this is a no-op rather than requeuing identical data.
  if (existing.synced && existing.strokes === update.strokes && existing.noReturn === update.noReturn) {
    return;
  }
  // A synced row is what the server holds as far as this phone knows, so it is the new base. An
  // unsynced row is still waiting to replace its original base, so that base stays.
  const base = existing.synced ? asBase(existing) : existing.base;
  const enteredAt = existing.synced ? now : (existing.enteredAt ?? now);
  await db.put(HOLES_STORE, { ...update, key, updatedAt: now, synced: false, base, enteredAt } satisfies PendingHole);
}

export async function getAllHoles(): Promise<PendingHole[]> {
  const db = await getDb();
  return db.getAll(HOLES_STORE);
}

export async function getUnsyncedHoles(): Promise<PendingHole[]> {
  return (await getAllHoles()).filter((h) => !h.synced);
}

/**
 * Forgets queued holes entirely.
 *
 * Needed because a synced entry is not harmless once the server no longer agrees with it: a score
 * cleared in the admin leaves this device still holding it, and queueHoleUpdate's "already synced,
 * same value" shortcut would then refuse to re-send that exact score if it were entered again.
 * Dropping the entry restores a clean slate for that hole.
 */
export async function forgetHoles(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(HOLES_STORE, "readwrite");
  for (const key of keys) await tx.store.delete(key);
  await tx.done;
}

export async function markHolesSynced(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(HOLES_STORE, "readwrite");
  for (const key of keys) {
    const existing = await tx.store.get(key);
    if (existing) await tx.store.put({ ...existing, synced: true });
  }
  await tx.done;
}

/**
 * The server kept a different score (another phone's, or an admin's) and refused this phone's.
 * The row takes the server's score and counts as synced, so it isn't sent again and again; typing
 * a new score over it afterwards is a deliberate correction, sent with the server's score as base.
 */
export async function adoptServerScores(conflicts: { key: string; saved: { strokes: number | null; noReturn: boolean } }[]): Promise<void> {
  if (conflicts.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(HOLES_STORE, "readwrite");
  for (const { key, saved } of conflicts) {
    const existing = (await tx.store.get(key)) as PendingHole | undefined;
    if (!existing) continue;
    await tx.store.put({ ...existing, strokes: saved.strokes ?? undefined, noReturn: saved.noReturn, synced: true, base: saved } satisfies PendingHole);
  }
  await tx.done;
}

export async function cacheGroup<T>(group: T): Promise<void> {
  const db = await getDb();
  await db.put(GROUP_CACHE_STORE, group, GROUP_CACHE_KEY);
}

export async function getCachedGroup<T>(): Promise<T | undefined> {
  const db = await getDb();
  return db.get(GROUP_CACHE_STORE, GROUP_CACHE_KEY);
}

/** Test-only reset -- clears both stores so tests don't leak state into each other. */
export async function _resetForTests(): Promise<void> {
  const db = await getDb();
  await db.clear(HOLES_STORE);
  await db.clear(GROUP_CACHE_STORE);
}
