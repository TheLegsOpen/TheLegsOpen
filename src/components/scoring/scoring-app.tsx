"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn, splitSurnameFirst } from "@/lib/utils";
import {
  cacheGroup,
  forgetHoles,
  getAllHoles,
  getUnsyncedHoles,
  queueHoleUpdate,
} from "@/lib/scoring/offline-db";
import { useOfflineSync, type SyncNotice } from "@/hooks/use-offline-sync";
import { getDeviceId } from "@/lib/scoring/device-id";
import { useWakeLock } from "@/hooks/use-wake-lock";

export interface ScoringGroupData {
  groupLabel: string;
  /** Course this round is played on, shown in the header. Absent if the round has no venue set. */
  venueName?: string;
  /** yards is optional on Venues -- a card can be set up with par and stroke index alone -- so the
   * header simply leaves it out rather than printing a zero. */
  holeInfos: { par: number; si: number; yards?: number }[];
  players: {
    playerId: string;
    playerName: string;
    scorecardId: string;
    holes: { strokes?: number; noReturn: boolean }[];
    /** Set once the card is confirmed; the play page leaves signed cards out of the scoring screen. */
    signedAt?: string;
    signedBy?: string;
    withdrawn?: boolean;
  }[];
}

type HolesState = Record<string, { strokes?: number; noReturn: boolean }[]>;

type View = "entry" | "turn-review" | "final-review";

function firstUnplayedHole(players: ScoringGroupData["players"]): number {
  for (let i = 0; i < 18; i++) {
    const anyMissing = players.some(
      (p) => p.holes[i]?.strokes === undefined && !p.holes[i]?.noReturn,
    );
    if (anyMissing) return i + 1;
  }
  return 18;
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

/** "REITH, Callum" -- same surname-first format and bold/normal weight split as the main site's leaderboard. */
function PlayerName({ name, className }: { name: string; className?: string }) {
  const { surname, firstName } = splitSurnameFirst(name);
  return (
    <span className={className}>
      <span className="font-bold">{surname}</span>
      <span className="font-normal">, {firstName}</span>
    </span>
  );
}

export function ScoringApp({
  group,
  canSwitchGroup = false,
  startOnReview = false,
}: {
  group: ScoringGroupData;
  canSwitchGroup?: boolean;
  /** Every hole is in but the card isn't confirmed yet: open on the final review, where it's confirmed. */
  startOnReview?: boolean;
}) {
  const [holesState, setHolesState] = useState<HolesState>(() =>
    Object.fromEntries(group.players.map((p) => [p.scorecardId, [...p.holes]])),
  );
  const [currentHole, setCurrentHole] = useState(() =>
    firstUnplayedHole(group.players),
  );
  const [view, setView] = useState<View>(startOnReview ? "final-review" : "entry");
  const [pickerOpen, setPickerOpen] = useState(false);
  const { pendingCount, syncing, sessionExpired, syncNow, notices, dismissNotices } = useOfflineSync();
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  // A score the server refused because someone else's was already saved: show the saved one, so
  // the screen matches the leaderboard. Typing over it afterwards is a deliberate correction.
  // Done while rendering, as with aimedHole below, so it lands once per new batch of notices.
  const [shownNotices, setShownNotices] = useState(notices);
  if (shownNotices !== notices) {
    setShownNotices(notices);
    const conflicts = notices.filter((n) => n.kind === "conflict" && n.saved && !shownNotices.includes(n));
    if (conflicts.length > 0) {
      setHolesState((prev) => {
        const next: HolesState = { ...prev };
        for (const c of conflicts) {
          if (!next[c.scorecardId]) continue;
          const holes = [...next[c.scorecardId]];
          holes[c.holeNumber - 1] = { strokes: c.saved!.strokes ?? undefined, noReturn: c.saved!.noReturn };
          next[c.scorecardId] = holes;
        }
        return next;
      });
    }
  }

  /**
   * Confirms every card on this screen. The server checks each one is complete and stamps it
   * signed; from then on the phone can't change it. Only once everything has synced, so a card is
   * never signed with a score the server hasn't seen.
   */
  async function confirmCards() {
    setSigning(true);
    setSignError(null);
    try {
      const res = await fetch("/api/scoring/sign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scorecardIds: group.players.map((p) => p.scorecardId), deviceId: getDeviceId() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setSignError(body.error ?? "Couldn't confirm the card. Try again.");
        return;
      }
      // A hard reload: the server now shows the signed card instead of the entry screen.
      window.location.reload();
    } catch {
      setSignError("No signal. Try again in a moment.");
    } finally {
      setSigning(false);
    }
  }
  useWakeLock(true);
  // Which player the keypad is aimed at, and any half-typed number. digitBuffer only ever holds
  // "1": a leading 1 is the one digit that might still become 10-19, so the keypad waits on it
  // instead of advancing. Everything else is a complete score the moment it is pressed.
  const [activePlayer, setActivePlayer] = useState(0);
  const [digitBuffer, setDigitBuffer] = useState("");
  // Belt-and-suspenders alongside queueHoleUpdate's own idempotency check -- guards the moment
  // between a tap and the view actually advancing, where a second, near-simultaneous tap could
  // otherwise fire saveCurrentHole again for the same hole before currentHole updates.
  const savingRef = useRef(false);

  const holeInfo = group.holeInfos[currentHole - 1];

  /**
   * Mount only. Lays any hole still waiting to sync over the server's card, and picks the hole to
   * start on.
   *
   * Deliberately not re-run when new server data arrives. It used to be, paired with a
   * router.refresh() to defeat Next's client router cache -- and that combination broke score entry
   * outright on championship morning: refresh re-rendered the server component, the new group prop
   * re-ran this, and setHolesState replaced the card wholesale. A typed score lives only in local
   * state until Save is pressed, so it was wiped the moment it was typed.
   *
   * The server is still the authority for anything already synced -- only a queued hole, one the
   * server has never seen, is laid on top. That is what stops a scorecard cleared in the admin
   * reappearing on the phone.
   */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const unsynced = await getUnsyncedHoles();
      if (cancelled || unsynced.length === 0) return;

      setHolesState((prev) => {
        const merged: HolesState = { ...prev };
        for (const h of unsynced) {
          if (!merged[h.scorecardId]) continue;
          const holes = [...merged[h.scorecardId]];
          holes[h.holeNumber - 1] = {
            strokes: h.strokes,
            noReturn: h.noReturn,
          };
          merged[h.scorecardId] = holes;
        }
        setCurrentHole(
          firstUnplayedHole(
            group.players.map((p) => ({
              ...p,
              holes: merged[p.scorecardId] ?? p.holes,
            })),
          ),
        );
        return merged;
      });
    })();
    cacheGroup(group);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Drops queued holes the server no longer agrees with.
   *
   * A synced entry is not inert once a score has been cleared or changed in the admin:
   * queueHoleUpdate skips anything already synced with the same value, so re-entering that exact
   * score would never be sent, and it would also be the base for the next change, so that change
   * would be flagged as a clash with the admin's. Forgetting the entry restores a clean slate for
   * that hole, with the server's score as its base. Read-only as far as React is concerned -- it
   * touches IndexedDB and nothing else, so it cannot disturb entry.
   */
  useEffect(() => {
    (async () => {
      const entered = await getAllHoles();
      const byCard = new Map(
        group.players.map((p) => [p.scorecardId, p.holes]),
      );
      const stale = entered
        .filter((h) => {
          if (!h.synced) return false;
          const serverHole = byCard.get(h.scorecardId)?.[h.holeNumber - 1];
          if (!serverHole) return false;
          const serverNR = Boolean(serverHole.noReturn);
          return serverNR !== h.noReturn || (!serverNR && (serverHole.strokes ?? undefined) !== (h.strokes ?? undefined));
        })
        .map((h) => `${h.scorecardId}:${h.holeNumber}`);
      if (stale.length > 0) await forgetHoles(stale);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (sessionExpired) window.location.href = "/score/login";
  }, [sessionExpired]);

  function setPlayerHole(
    scorecardId: string,
    patch: Partial<{ strokes?: number; noReturn: boolean }>,
  ) {
    setHolesState((prev) => {
      const holes = [...prev[scorecardId]];
      holes[currentHole - 1] = { ...holes[currentHole - 1], ...patch };
      return { ...prev, [scorecardId]: holes };
    });
  }

  async function saveCurrentHole() {
    // Guarded here as well as on the button: nothing else should reach this with a hole part-filled,
    // but a saved gap is not recoverable from the leaderboard's point of view.
    if (missingHere.length > 0) return;
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      await saveCurrentHoleInner();
    } finally {
      savingRef.current = false;
    }
  }

  async function saveCurrentHoleInner() {
    for (const p of group.players) {
      const hole = holesState[p.scorecardId][currentHole - 1];
      await queueHoleUpdate(
        {
          scorecardId: p.scorecardId,
          holeNumber: currentHole,
          strokes: hole?.noReturn ? undefined : hole?.strokes,
          noReturn: hole?.noReturn ?? false,
        },
        // What the server held when this page loaded -- the base for the conflict check.
        p.holes[currentHole - 1],
      );
    }
    // Best-effort immediate sync -- but advance regardless of whether it actually reaches the
    // server. The whole point of the local queue is that a scorer's progress is never gated on
    // connectivity; use-offline-sync retries automatically once signal returns.
    void syncNow();

    if (currentHole === 9) setView("turn-review");
    else if (currentHole === 18) setView("final-review");
    else setCurrentHole((h) => Math.min(18, h + 1));
  }

  /**
   * Whenever the hole changes (and on first render), aim the keypad at the first player still to
   * be scored on it. Keyed on the hole alone: re-running this as scores change would yank the
   * highlight away from whoever the scorer is part-way through typing.
   *
   * Done while rendering rather than in an effect -- React's way to reset state when a value
   * changes -- so the new hole never paints for a frame with the previous hole's highlight.
   */
  const [aimedHole, setAimedHole] = useState<number | null>(null);
  if (aimedHole !== currentHole) {
    setAimedHole(currentHole);
    const firstEmpty = group.players.findIndex((p) => {
      const h = holesState[p.scorecardId][currentHole - 1];
      return h?.strokes === undefined && !h?.noReturn;
    });
    setActivePlayer(firstEmpty === -1 ? 0 : firstEmpty);
    setDigitBuffer("");
  }

  function jumpToHole(hole: number) {
    setCurrentHole(hole);
    setView("entry");
    setPickerOpen(false);
  }

  const holePickerStatus = useMemo(() => {
    return Array.from({ length: 18 }, (_, i) => {
      const allEntered = group.players.every(
        (p) =>
          holesState[p.scorecardId][i]?.strokes !== undefined ||
          holesState[p.scorecardId][i]?.noReturn,
      );
      const anyEntered = group.players.some(
        (p) =>
          holesState[p.scorecardId][i]?.strokes !== undefined ||
          holesState[p.scorecardId][i]?.noReturn,
      );
      return allEntered ? "complete" : anyEntered ? "partial" : "empty";
    });
  }, [group.players, holesState]);

  /** Moves to the next player still without a score, or stays put if they all have one. */
  function advance(from: number) {
    for (let step = 1; step <= group.players.length; step++) {
      const i = (from + step) % group.players.length;
      const h = holesState[group.players[i].scorecardId][currentHole - 1];
      if (h?.strokes === undefined && !h?.noReturn) {
        setActivePlayer(i);
        return;
      }
    }
  }

  /** A hole counts as entered once it has strokes or an X -- blank is the only thing that blocks. */
  function isEntered(
    hole: { strokes?: number; noReturn: boolean } | undefined,
  ) {
    return hole !== undefined && (hole.strokes !== undefined || hole.noReturn);
  }

  /** Players with nothing on the hole currently being scored. */
  const missingHere = group.players.filter(
    (p) => !isEntered(holesState[p.scorecardId]?.[currentHole - 1]),
  );

  /**
   * Every gap across holes 1..upTo, as "SURNAME 4, 7". Used by the two review screens, where the
   * table scrolls sideways and a blank cell can easily be off screen.
   */
  function gapsUpTo(upTo: number): string[] {
    return group.players.flatMap((p) => {
      const holes = holesState[p.scorecardId] ?? [];
      const missed = [];
      for (let i = 0; i < upTo; i++) {
        if (!isEntered(holes[i])) missed.push(i + 1);
      }
      if (missed.length === 0) return [];
      return [
        `${splitSurnameFirst(p.playerName).surname} ${missed.join(", ")}`,
      ];
    });
  }

  function pressKey(key: string) {
    const player = group.players[activePlayer];
    if (!player) return;

    if (key === "clear") {
      // Empties this hole for everyone in the group, not just the highlighted player: fixing one
      // wrong score is done by typing over it, so clearing was only ever wanted for a hole entered
      // against the wrong players or started by mistake. Local only until Save, like every other
      // key here.
      for (const p of group.players) {
        setPlayerHole(p.scorecardId, { strokes: undefined, noReturn: false });
      }
      setActivePlayer(0);
      setDigitBuffer("");
      return;
    }

    if (key === "nr") {
      setPlayerHole(player.scorecardId, { noReturn: true, strokes: undefined });
      setDigitBuffer("");
      advance(activePlayer);
      return;
    }

    // A 0 on its own is not a score -- it only means anything as the second digit of 10.
    if (digitBuffer === "" && key === "0") return;

    if (digitBuffer === "1") {
      setPlayerHole(player.scorecardId, {
        strokes: Number("1" + key),
        noReturn: false,
      });
      setDigitBuffer("");
      advance(activePlayer);
      return;
    }

    setPlayerHole(player.scorecardId, {
      strokes: Number(key),
      noReturn: false,
    });
    if (key === "1") {
      // Could still be the start of 10-19, so hold here and let the next press decide.
      setDigitBuffer("1");
      return;
    }
    setDigitBuffer("");
    advance(activePlayer);
  }

  const HolePicker = (
    <Sheet open={pickerOpen} onOpenChange={setPickerOpen}>
      <SheetTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="border-primary-foreground/30 text-primary-foreground hover:bg-primary-foreground/10"
        >
          Holes
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom">
        <SheetTitle>Jump to a hole</SheetTitle>
        <div className="mt-4 grid grid-cols-6 gap-2">
          {holePickerStatus.map((status, i) => (
            <button
              key={i}
              type="button"
              onClick={() => jumpToHole(i + 1)}
              className={cn(
                "flex h-12 flex-col items-center justify-center rounded-md border font-display text-base font-bold",
                status === "complete" &&
                  "border-primary bg-primary text-primary-foreground",
                status === "partial" &&
                  "border-accent bg-accent/20 text-foreground",
                status === "empty" && "border-border text-muted-foreground",
                currentHole === i + 1 && "ring-2 ring-accent ring-offset-2",
              )}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );

  if (view === "turn-review" || view === "final-review") {
    const upTo = view === "turn-review" ? 9 : 18;
    const reviewGaps = gapsUpTo(upTo);
    return (
      <div className="flex h-[100svh] flex-col gap-6 overflow-hidden p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <header className="flex shrink-0 items-center justify-between">
          <div>
            <p className="text-base uppercase tracking-wide text-primary-foreground/70">
              {group.groupLabel}
            </p>
            <h1 className="font-display text-xl font-bold">
              {view === "turn-review"
                ? "Front 9 review"
                : "Round complete — review"}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            {canSwitchGroup ? <SwitchGroupLink /> : null}
            {HolePicker}
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-primary-foreground/15">
          <table className="w-full min-w-[620px] border-collapse text-base">
            <thead>
              <tr className="border-b border-primary-foreground/15 text-left text-sm uppercase tracking-wide text-primary-foreground/70">
                <th className="px-3 py-2">Player</th>
                {Array.from({ length: upTo }, (_, i) => (
                  <th key={i} className="px-2 py-2 text-center">
                    {i + 1}
                  </th>
                ))}
                {view === "turn-review" ? (
                  <th className="px-3 py-2 text-right">Out</th>
                ) : (
                  <>
                    <th className="px-3 py-2 text-right">Out</th>
                    <th className="px-3 py-2 text-right">In</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {group.players.map((p) => {
                const holes = holesState[p.scorecardId];
                const range = holes.slice(0, upTo);
                const hasNoReturn = range.some((h) => h.noReturn);
                const sum = (rows: { strokes?: number; noReturn: boolean }[]) =>
                  rows.reduce(
                    (acc, h) => acc + (h.noReturn ? 0 : (h.strokes ?? 0)),
                    0,
                  );
                const front = holes.slice(0, 9);
                const back = holes.slice(9, 18);
                const total = sum(range);
                const frontNR = front.some((h) => h.noReturn);
                const backNR = back.some((h) => h.noReturn);
                const cell = (nr: boolean, value: number) =>
                  nr ? "NR" : value || "-";
                return (
                  <tr
                    key={p.scorecardId}
                    className="border-b border-primary-foreground/10 last:border-0"
                  >
                    <td className="px-3 py-2">
                      <PlayerName name={p.playerName} />
                    </td>
                    {holes.slice(0, upTo).map((h, i) => (
                      <td
                        key={i}
                        className="px-2 py-2 text-center tabular-nums"
                      >
                        <button
                          type="button"
                          onClick={() => jumpToHole(i + 1)}
                          className="underline decoration-dotted underline-offset-2"
                        >
                          {h.noReturn ? "NR" : (h.strokes ?? "-")}
                        </button>
                      </td>
                    ))}
                    {view === "turn-review" ? (
                      <td className="px-3 py-2 text-right font-bold tabular-nums">
                        {hasNoReturn ? "NR" : total || "-"}
                      </td>
                    ) : (
                      <>
                        <td className="px-3 py-2 text-right tabular-nums text-primary-foreground/70">
                          {cell(frontNR, sum(front))}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-primary-foreground/70">
                          {cell(backNR, sum(back))}
                        </td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums">
                          {hasNoReturn ? "NR" : total || "-"}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {view === "turn-review" ? (
          <div className="flex shrink-0 flex-col gap-2">
            {reviewGaps.length > 0 ? (
              <p className="text-center text-sm text-accent">
                Missing: {reviewGaps.join(" · ")}. Tap a blank to fill it in.
              </p>
            ) : null}
            <Button
              variant="accent"
              size="lg"
              disabled={reviewGaps.length > 0}
              className="w-full uppercase tracking-wide disabled:opacity-50"
              onClick={() => jumpToHole(10)}
            >
              {reviewGaps.length > 0
                ? "Front 9 incomplete"
                : "Continue to the 10th"}
            </Button>
          </div>
        ) : (
          <div className="flex shrink-0 flex-col gap-3">
            <p className="text-center text-base text-primary-foreground/70">
              {reviewGaps.length > 0
                ? `Missing: ${reviewGaps.join(" · ")}. Tap a blank to fill it in.`
                : "Tap any score above to go back and correct it."}
            </p>
            {reviewGaps.length > 0 ? (
              <Button
                variant="accent"
                size="lg"
                disabled
                className="w-full uppercase tracking-wide disabled:opacity-50"
              >
                Round incomplete
              </Button>
            ) : (
              <>
                <NoticeBanner notices={notices} players={group.players} onDismiss={dismissNotices} />
                {signError ? (
                  <p className="text-center text-sm text-accent">{signError}</p>
                ) : (
                  <p className="text-center text-sm text-primary-foreground/70">
                    Check Out, In and Total. Once confirmed, only the organiser can change{" "}
                    {group.players.length === 1 ? "this card" : "these cards"}.
                  </p>
                )}
                {/* Only once every score has reached the server: a card is never signed with a
                 * score still sitting on the phone. */}
                <Button
                  variant="accent"
                  size="lg"
                  disabled={signing || pendingCount > 0 || syncing}
                  className="w-full uppercase tracking-wide disabled:opacity-50"
                  onClick={confirmCards}
                >
                  {signing
                    ? "Confirming…"
                    : pendingCount > 0 || syncing
                      ? "Waiting for signal…"
                      : group.players.length === 1
                        ? "Confirm card"
                        : "Confirm cards"}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-[100svh] flex-col gap-3 overflow-hidden p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {/* One compact line. "1st hole" at display size used to wrap onto two lines and eat a
       * quarter of the screen before a single score was visible. */}
      <header className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h1 className="truncate font-display text-xl font-bold leading-tight">
            Hole {currentHole}
          </h1>
          {holeInfo ? (
            <p className="truncate text-xs text-primary-foreground/70">
              Par {holeInfo.par} · SI {holeInfo.si}
              {holeInfo.yards ? ` · ${holeInfo.yards} yds` : ""}
            </p>
          ) : null}
        </div>
        {/* Course sits above the controls rather than beside them: this row is already tight enough
         * at 412px that an admin's extra Switch link once pushed the two halves into each other. */}
        <div className="flex shrink-0 flex-col items-end gap-1">
          {group.venueName ? (
            <p className="max-w-[10rem] truncate text-xs font-semibold uppercase tracking-wide text-primary-foreground/50">
              {group.venueName}
            </p>
          ) : null}
          <div className="flex items-center gap-2 text-xs">
            <SyncStatus pendingCount={pendingCount} syncing={syncing} />
            {/* A plain link, not next/link, here and on Switch below. Coming back with the phone's
                Back button after a next/link navigation re-showed the card the router had kept from
                the first visit: holes already scored came back blank and entry restarted at hole 1
                (found 2026-12-07). A full page load hands Back to the browser, which reloads the
                card or restores the page exactly as it was left. */}
            <a
              href="/score/leaderboard"
              className="font-semibold uppercase tracking-wide text-primary-foreground/70 hover:text-primary-foreground"
            >
              Board
            </a>
            {canSwitchGroup ? <SwitchGroupLink /> : null}
            {HolePicker}
          </div>
        </div>
      </header>

      <NoticeBanner notices={notices} players={group.players} onDismiss={dismissNotices} />

      {/* Player rows: compact, because the keypad below does the typing. Tapping a row aims the
       * keypad at that player -- the highlighted row is the one being scored. */}
      <div className="flex shrink-0 flex-col gap-2">
        {group.players.map((p, i) => {
          const hole = holesState[p.scorecardId][currentHole - 1];
          const active = i === activePlayer;
          return (
            <button
              key={p.scorecardId}
              type="button"
              onClick={() => {
                setActivePlayer(i);
                setDigitBuffer("");
              }}
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg border p-2 text-left transition-colors",
                active
                  ? "border-accent bg-accent/15"
                  : "border-primary-foreground/15 bg-primary-foreground/5",
              )}
            >
              <PlayerName
                name={p.playerName}
                className="min-w-0 flex-1 truncate rounded-md border-t-[3px] border-black/15 bg-accent px-3 py-2 font-display text-xl text-accent-foreground"
              />
              <span
                className={cn(
                  "flex h-11 w-14 shrink-0 items-center justify-center rounded-md border font-display text-3xl font-bold leading-none",
                  active
                    ? "border-accent text-accent"
                    : "border-primary-foreground/25 text-primary-foreground",
                )}
              >
                {hole?.noReturn ? "NR" : (hole?.strokes ?? "")}
              </span>
            </button>
          );
        })}
      </div>

      {/* Keypad. This is the whole point of the redesign: the native numeric keyboard covered half
       * the screen whenever a score was being entered, which is what forced the rows to be huge in
       * the first place. Buttons are flex-1 so the pad grows into whatever height is left. */}
      <div className="grid min-h-0 flex-1 grid-cols-3 grid-rows-4 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "nr"].map(
          (key) => (
            <button
              key={key}
              type="button"
              onClick={() => pressKey(key)}
              className={cn(
                "flex items-center justify-center rounded-lg border border-primary-foreground/20 font-display font-bold leading-none active:bg-primary-foreground/20",
                key === "clear" || key === "nr"
                  ? "text-lg uppercase tracking-wide text-primary-foreground/70"
                  : "text-4xl text-primary-foreground",
              )}
            >
              {key === "clear" ? "Clear hole" : key === "nr" ? "NR" : key}
            </button>
          ),
        )}
      </div>

      <div className="flex shrink-0 gap-2">
        {currentHole > 1 ? (
          <Button
            variant="outline"
            size="lg"
            className="h-14 border-primary-foreground/30 px-5 text-base text-primary-foreground hover:bg-primary-foreground/10"
            onClick={() => jumpToHole(currentHole - 1)}
          >
            Back
          </Button>
        ) : null}
        {/* A blank is a gap in the record that reaches the leaderboard; making the scorer fill it
         * in is the lesser cost. An X is a perfectly good answer -- this only rejects nothing at
         * all. The label says why rather than leaving a dead button with no explanation. */}
        <Button
          variant="accent"
          size="lg"
          disabled={missingHere.length > 0}
          className="h-14 flex-1 text-base uppercase tracking-wide disabled:opacity-50"
          onClick={saveCurrentHole}
        >
          {missingHere.length > 0
            ? "Enter every score"
            : currentHole === 18
              ? "Finish Round"
              : "Save & Next Hole"}
        </Button>
      </div>
    </div>
  );
}

/**
 * Explains a score the server wouldn't take. Never blocks entry: one tap clears it. The organiser
 * sees the same thing in Score Changes.
 */
function NoticeBanner({
  notices,
  players,
  onDismiss,
}: {
  notices: SyncNotice[];
  players: ScoringGroupData["players"];
  onDismiss: () => void;
}) {
  if (notices.length === 0) return null;
  const surname = (scorecardId: string) => {
    const player = players.find((p) => p.scorecardId === scorecardId);
    return player ? splitSurnameFirst(player.playerName).surname : "A player";
  };
  const score = (v: { strokes?: number | null; noReturn: boolean } | undefined) =>
    v?.noReturn ? "NR" : v?.strokes == null ? "blank" : String(v.strokes);
  return (
    <button
      type="button"
      onClick={onDismiss}
      className="flex shrink-0 flex-col gap-1 rounded-lg border border-accent bg-accent/15 p-3 text-left text-sm"
    >
      {notices.slice(-3).map((n) => (
        <span key={`${n.kind}:${n.scorecardId}:${n.holeNumber}`}>
          {n.kind === "conflict" && n.savedBy === "organiser"
            ? `${surname(n.scorecardId)}, hole ${n.holeNumber}: the organiser has changed it to ${score(n.saved)}, so your ${score(n.refused)} wasn't saved.`
            : n.kind === "conflict"
            ? `${surname(n.scorecardId)}, hole ${n.holeNumber}: another phone already saved ${score(n.saved)}, so your ${score(n.refused)} wasn't saved. The organiser will check. Type over it to change it.`
            : `${surname(n.scorecardId)}'s card is signed, so hole ${n.holeNumber} wasn't changed. Ask the organiser.`}
        </span>
      ))}
      <span className="font-semibold uppercase tracking-wide text-primary-foreground/70">Tap to dismiss</span>
    </button>
  );
}

function SwitchGroupLink() {
  return (
    // A full page load, not next/link: see the Board link.
    <a
      href="/score/groups"
      className="text-sm font-semibold uppercase tracking-wide text-primary-foreground/70 hover:text-primary-foreground"
    >
      Switch
    </a>
  );
}

/** Never blocks -- purely informational. A scorer's progress never waits on this. */
function SyncStatus({
  pendingCount,
  syncing,
}: {
  pendingCount: number;
  syncing: boolean;
}) {
  if (pendingCount === 0 && !syncing) {
    return (
      <span className="text-sm font-semibold uppercase tracking-wide text-primary-foreground/50">
        Synced
      </span>
    );
  }
  return (
    <span
      className={cn(
        "text-sm font-semibold uppercase tracking-wide",
        pendingCount > 0 ? "text-accent" : "text-primary-foreground/60",
      )}
    >
      {syncing ? "Syncing…" : `${pendingCount} pending`}
    </span>
  );
}
