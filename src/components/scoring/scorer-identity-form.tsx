"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { getDeviceId } from "@/lib/scoring/device-id";
import { splitSurnameFirst } from "@/lib/utils";

interface IdentityPlayer {
  id: string;
  name: string;
}

/**
 * Who a player marks by default: 1st with 2nd and 3rd with 4th in a four-ball; a three-ball (or
 * any odd number) goes round in a circle, so everyone is marked once.
 */
export function suggestedPartner(players: IdentityPlayer[], scorerId: string | null): string | undefined {
  const index = players.findIndex((p) => p.id === scorerId);
  if (index === -1) return undefined;
  const n = players.length;
  if (n < 2) return undefined;
  const partner = n % 2 === 0 ? index ^ 1 : (index + 1) % n;
  return players[partner]?.id;
}

function Name({ name }: { name: string }) {
  const { surname, firstName } = splitSurnameFirst(name);
  return (
    <span>
      <span className="font-bold">{surname}</span>
      <span className="font-normal">, {firstName}</span>
    </span>
  );
}

/**
 * Shown once after the PIN, before the first score. One tap in group scoring ("Who's scoring?");
 * in marker scoring, a second screen with the suggested partner as one big button.
 */
export function ScorerIdentityForm({
  groupLabel,
  players,
  markerMode,
}: {
  groupLabel: string;
  players: IdentityPlayer[];
  markerMode: boolean;
}) {
  // undefined: not chosen yet. null: "Not playing in this group".
  const [scorerId, setScorerId] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(chosenScorer: string | null, markedPlayerId?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/scoring/identify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scorerPlayerId: chosenScorer, markedPlayerId, deviceId: getDeviceId() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.status === 401) {
        window.location.assign("/score/login");
        return;
      }
      if (!res.ok) {
        setError(body.error ?? "That didn't work. Try again.");
        return;
      }
      window.location.reload();
    } catch {
      setError("No signal. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  function chooseScorer(id: string | null) {
    if (markerMode) setScorerId(id);
    else void submit(id);
  }

  const choosingPartner = markerMode && scorerId !== undefined;
  const suggestion = choosingPartner ? suggestedPartner(players, scorerId ?? null) : undefined;
  const others = players.filter((p) => p.id !== scorerId && p.id !== suggestion);
  const suggested = players.find((p) => p.id === suggestion);

  return (
    <div className="flex min-h-[100svh] flex-col gap-5 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <header className="flex flex-col gap-1">
        <p className="text-base uppercase tracking-wide text-primary-foreground/70">{groupLabel}</p>
        <h1 className="font-display text-2xl font-bold">
          {!markerMode ? "Who's scoring?" : choosingPartner ? "Whose card are you marking?" : "Who are you?"}
        </h1>
      </header>

      {error ? <p className="text-base text-accent">{error}</p> : null}

      {!choosingPartner ? (
        <div className="flex flex-col gap-3">
          {players.map((p) => (
            <Button
              key={p.id}
              variant="accent"
              size="lg"
              disabled={busy}
              className="h-16 w-full justify-start text-left text-lg"
              onClick={() => chooseScorer(p.id)}
            >
              <Name name={p.name} />
            </Button>
          ))}
          <Button
            variant="outline"
            size="lg"
            disabled={busy}
            className="h-14 w-full border-primary-foreground/30 text-base text-primary-foreground hover:bg-primary-foreground/10"
            onClick={() => chooseScorer(null)}
          >
            Not playing in this group
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {suggested ? (
            <Button
              variant="accent"
              size="lg"
              disabled={busy}
              className="h-20 w-full justify-start text-left text-xl"
              onClick={() => submit(scorerId ?? null, suggested.id)}
            >
              <Name name={suggested.name} />
            </Button>
          ) : null}
          {others.length > 0 ? (
            <p className="pt-2 text-sm uppercase tracking-wide text-primary-foreground/60">{suggested ? "Someone else" : "Pick a player"}</p>
          ) : null}
          {others.map((p) => (
            <Button
              key={p.id}
              variant="outline"
              size="lg"
              disabled={busy}
              className="h-14 w-full justify-start border-primary-foreground/30 text-left text-base text-primary-foreground hover:bg-primary-foreground/10"
              onClick={() => submit(scorerId ?? null, p.id)}
            >
              <Name name={p.name} />
            </Button>
          ))}
          <Button
            variant="ghost"
            size="lg"
            disabled={busy}
            className="mt-2 text-primary-foreground/70"
            onClick={() => setScorerId(undefined)}
          >
            Back
          </Button>
        </div>
      )}
    </div>
  );
}
