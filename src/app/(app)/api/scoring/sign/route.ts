import { NextResponse } from "next/server";
import { getPayload } from "payload";
import { cookies } from "next/headers";

import config from "@/payload.config";
import { verifyScoringSession, SCORING_SESSION_COOKIE } from "@/lib/scoring-session";
import { loadSessionScorecards, type ScoringPayloadClient } from "../save/save-logic";
import { relationId } from "@/lib/scoring/score-changes";

/**
 * The scorer confirms a finished card on the phone, like signing a paper card. After this the
 * phone can't change it (save-logic refuses), and only an admin can.
 *
 * Signs the cards named, but only those this session may score (the group, or a marker's one
 * player), and only when every hole has a score or an NR -- the phone checks this too, but the
 * server is what counts. A card already signed is left as it was. A withdrawn card isn't signed:
 * that's the organiser's call, not the marker's.
 */
export async function POST(request: Request) {
  const cookieStore = await cookies();
  const session = await verifyScoringSession(cookieStore.get(SCORING_SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ error: "Session expired -- log in again." }, { status: 401 });
  }

  const { scorecardIds, deviceId } = (await request.json().catch(() => ({}))) as { scorecardIds?: unknown; deviceId?: unknown };
  if (!Array.isArray(scorecardIds) || scorecardIds.length === 0) {
    return NextResponse.json({ error: "No cards to confirm." }, { status: 400 });
  }
  const wanted = new Set(scorecardIds.map(String));

  const payload = await getPayload({ config });
  const loaded = await loadSessionScorecards(payload as unknown as ScoringPayloadClient, session);
  if (!loaded) {
    return NextResponse.json({ error: "Session expired -- log in again." }, { status: 401 });
  }

  const cards = loaded.scorecards.filter((card) => wanted.has(String(card.id)));
  if (cards.length !== wanted.size) {
    return NextResponse.json({ error: "One of these cards isn't in your group." }, { status: 403 });
  }

  const incomplete = cards.filter((card) => {
    if (card.withdrawn) return false;
    const holes = (card.holes as { strokes?: number | null; noReturn?: boolean | null }[] | undefined) ?? [];
    return holes.length < 18 || holes.slice(0, 18).some((h) => h?.strokes == null && !h?.noReturn);
  });
  if (incomplete.length > 0) {
    return NextResponse.json({ error: "A card still has a blank hole. Fill it in, then confirm." }, { status: 409 });
  }

  const signedAt = new Date().toISOString();
  for (const card of cards) {
    if (card.signedAt || card.withdrawn) continue;
    await payload.update({
      collection: "scorecards",
      id: card.id as string,
      data: {
        signedAt,
        signedBy: session.scorerName ?? "Unknown scorer",
        signedByPlayer: relationId(session.scorerPlayerId) as string | null,
        signedDevice: typeof deviceId === "string" ? deviceId.slice(0, 64) : null,
      },
    });
  }

  return NextResponse.json({ signedAt });
}
