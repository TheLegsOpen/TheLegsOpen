import { NextRequest, NextResponse } from "next/server";
import { getPayload } from "payload";

import config from "@/payload.config";
import { issueGroupSessionResponse } from "@/lib/scoring-group-session";
import type { TeeTimeRound } from "@/payload-types";
import { adminAuth } from "@/lib/admin-auth";

/**
 * Lets an already-authenticated Payload admin (see /score/groups) drop straight into scoring a
 * chosen group without a PIN -- issues the exact same scorer_session cookie a PIN login would, so
 * /score/play and /api/scoring/save don't need to know or care which path a session came from.
 */
export async function POST(request: NextRequest) {
  const payload = await getPayload({ config });
  const { user } = await adminAuth(payload, request.headers);
  if (!user) {
    return NextResponse.json({ error: "Your admin session has expired — log in again." }, { status: 401 });
  }

  const { teeTimeRoundId, groupId } = (await request.json().catch(() => ({}))) as {
    teeTimeRoundId?: string;
    groupId?: string;
  };
  if (!teeTimeRoundId || !groupId) {
    return NextResponse.json({ error: "Missing group selection." }, { status: 400 });
  }

  const round = (await payload.findByID({ collection: "tee-time-rounds", id: teeTimeRoundId, depth: 1 }).catch(() => undefined)) as
    | TeeTimeRound
    | undefined;
  const group = round?.groups?.find((g) => String(g.id) === groupId);
  // A Practice round is scored against itself, never against a championship -- even though it
  // usually HAS one set, since Championship is how a practice day is filed under the year it
  // belongs to. Keying off that field instead of the round type is what sent Friday's scores into
  // Saturday's scorecards, and resolved Friday's par/SI from the championship venue rather than the
  // round's own Course.
  const isChampionshipRound = round?.round === "Championship";
  const rawChampionshipId = round && typeof round.championship === "object" ? round.championship?.id : round?.championship;
  const championshipId = isChampionshipRound ? rawChampionshipId : undefined;

  if (!round || !group) {
    return NextResponse.json({ error: "That group couldn't be found." }, { status: 404 });
  }

  // viaAdmin: this is the admin picker, the one entry point that may switch group.
  // The admin's email is the "who" in the score-change log, so an admin is never asked "Who's scoring?".
  const adminName = typeof (user as { email?: unknown }).email === "string" ? (user as { email: string }).email : "Admin";
  return issueGroupSessionResponse(round, group, championshipId ? String(championshipId) : undefined, true, adminName);
}
