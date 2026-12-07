import { NextResponse } from "next/server";
import { getPayload } from "payload";
import { cookies } from "next/headers";

import config from "@/payload.config";
import { verifyScoringSession, SCORING_SESSION_COOKIE } from "@/lib/scoring-session";
import { postgresCardLock } from "./card-lock";
import { saveScores, SESSION_REJECTION, type HoleUpdateInput, type ScoringPayloadClient } from "./save-logic";

// Each update fires Scorecards' afterChange hooks, live-blog generation included, so a chunked
// backlog flush is still real work. The client caps a request at SYNC_CHUNK_SIZE holes (see
// use-offline-sync); this gives that chunk room to finish rather than being cut off mid-way, which
// would leave the queue unable to drain.
export const maxDuration = 60;

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const session = await verifyScoringSession(cookieStore.get(SCORING_SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ error: "Session expired -- log in again." }, { status: 401 });
  }

  const { updates, deviceId } = (await request.json().catch(() => ({}))) as { updates?: HoleUpdateInput[]; deviceId?: unknown };
  if (!Array.isArray(updates) || updates.length === 0) {
    return NextResponse.json({ error: "No updates provided." }, { status: 400 });
  }

  const payload = await getPayload({ config });
  // Payload's Local API is typed with narrow per-collection generics; saveScores is deliberately
  // typed against a minimal structural interface instead so it also runs against the fake-payload
  // test harness (see save-logic.ts) -- the real client satisfies that interface at runtime.
  const result = await saveScores(
    payload as unknown as ScoringPayloadClient,
    session,
    updates,
    typeof deviceId === "string" ? deviceId.slice(0, 64) : undefined,
    postgresCardLock(payload),
  );

  // 403 only when the session itself was refused. Any other refusal (a signed card, a card not in
  // this group) has to reach the phone as a 200 with the reasons, or use-offline-sync stops at the
  // error and re-sends the same refused holes every 15 seconds.
  const sessionRefused = result.applied.length === 0 && result.rejected.length > 0 && result.rejected.every((r) => r.reason === SESSION_REJECTION);
  return NextResponse.json(result, { status: sessionRefused ? 403 : 200 });
}
