import { NextResponse } from "next/server";
import { getPayload } from "payload";
import { cookies } from "next/headers";

import config from "@/payload.config";
import { verifyScoringSession, SCORING_SESSION_COOKIE, type ScoringSessionPayload } from "@/lib/scoring-session";
import { setScoringSessionCookie } from "@/lib/scoring-group-session";
import { relationId } from "@/lib/scoring/score-changes";
import type { Player, Scorecard, TeeTimeRound } from "@/payload-types";

/**
 * The step after the PIN: "Who's scoring?" and, on a marker round, "Who are you marking?". Re-issues
 * the session with the answer, so the score-change log can say who entered each score and a
 * marker's saves are confined to the one card they mark.
 *
 * On a marker round the marked card is claimed (Scorecards.marker), so two phones can't mark the
 * same player. The same person can take their claim over to another phone -- a flat battery
 * shouldn't need the organiser -- and changing partner releases the card they had before.
 */
export async function POST(request: Request) {
  const cookieStore = await cookies();
  const session = await verifyScoringSession(cookieStore.get(SCORING_SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ error: "Session expired -- log in again." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { scorerPlayerId?: unknown; markedPlayerId?: unknown; deviceId?: unknown };
  const scorerPlayerId = typeof body.scorerPlayerId === "string" ? body.scorerPlayerId : undefined;
  const markedPlayerId = typeof body.markedPlayerId === "string" ? body.markedPlayerId : undefined;
  const deviceId = typeof body.deviceId === "string" ? body.deviceId.slice(0, 64) : undefined;

  const payload = await getPayload({ config });
  const round = (await payload.findByID({ collection: "tee-time-rounds", id: session.teeTimeRoundId, depth: 1 }).catch(() => undefined)) as
    | TeeTimeRound
    | undefined;
  const group = round?.groups?.find((g) => String(g.id) === session.groupId);
  if (!round || !group || (group.pinVersion ?? 1) !== session.pinVersion) {
    return NextResponse.json({ error: "Session expired -- log in again." }, { status: 401 });
  }

  const players = (group.players ?? []).filter((p): p is Player => typeof p === "object");
  const scorer = scorerPlayerId ? players.find((p) => String(p.id) === scorerPlayerId) : undefined;
  if (scorerPlayerId && !scorer) {
    return NextResponse.json({ error: "That player isn't in this group." }, { status: 400 });
  }

  const next: ScoringSessionPayload = {
    teeTimeRoundId: session.teeTimeRoundId,
    groupId: session.groupId,
    championshipId: session.championshipId,
    pinVersion: session.pinVersion,
    scorerName: scorer?.name ?? "Not playing",
  };
  if (session.viaAdmin) next.viaAdmin = true;
  if (scorer) next.scorerPlayerId = String(scorer.id);

  const markerRound = round.scoringMode === "marker" && !session.viaAdmin;
  if (markerRound) {
    const marked = players.find((p) => String(p.id) === markedPlayerId);
    if (!marked) {
      return NextResponse.json({ error: "Pick the player you're marking." }, { status: 400 });
    }
    if (scorer && String(scorer.id) === String(marked.id)) {
      return NextResponse.json({ error: "You can't mark your own card." }, { status: 400 });
    }

    // Same scoping as save-logic: a Championship round's cards hang off the championship, a
    // Practice round's off the round itself.
    const isChampionshipRound = round.round === "Championship";
    const cards = (
      await payload.find({
        collection: "scorecards",
        where:
          isChampionshipRound && session.championshipId
            ? { and: [{ championship: { equals: session.championshipId } }, { player: { in: players.map((p) => p.id) } }] }
            : { and: [{ teeTimeRound: { equals: session.teeTimeRoundId } }, { player: { in: players.map((p) => p.id) } }] },
        limit: players.length + 5,
        depth: 0,
      })
    ).docs as Scorecard[];
    const card = cards.find((c) => String(relationId(c.player)) === String(marked.id));
    if (!card) {
      return NextResponse.json({ error: "That player has no scorecard yet. Ask the organiser." }, { status: 404 });
    }

    const isMine = (c: Scorecard) =>
      (scorer !== undefined && String(relationId(c.marker)) === String(scorer.id)) || (deviceId !== undefined && c.markerDevice === deviceId);
    if (card.marker && !isMine(card)) {
      const holder = players.find((p) => String(p.id) === String(relationId(card.marker)));
      return NextResponse.json(
        { error: `${marked.name} is already being marked${holder ? ` by ${holder.name}` : ""}. Ask the organiser if that's wrong.` },
        { status: 409 },
      );
    }

    // Changing partner: let go of any other card this person or phone had claimed in the group.
    for (const other of cards) {
      if (other.id !== card.id && other.marker && isMine(other)) {
        await payload.update({ collection: "scorecards", id: other.id, data: { marker: null, markerDevice: null } });
      }
    }
    await payload.update({
      collection: "scorecards",
      id: card.id,
      data: { marker: (scorer ? relationId(scorer.id) : null) as string | null, markerDevice: deviceId ?? null },
    });
    next.markedPlayerId = String(marked.id);
  }

  return setScoringSessionCookie(NextResponse.json({ ok: true }), next, round);
}
