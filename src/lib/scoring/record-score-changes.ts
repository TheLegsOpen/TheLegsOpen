import type { CollectionAfterChangeHook } from "payload";

import { buildChangeRow, diffHoles, type ScoreActor } from "@/lib/scoring/score-changes";
import type { Scorecard } from "@/payload-types";

/**
 * Scorecards afterChange: writes one score-changes row for every hole whose strokes or NR changed.
 * Sitting on the collection, not in a route, means every way a score can be changed is logged --
 * the phone, the scorecard admin field and the Group Scoring tool -- with nothing for a new route
 * to remember. SQL is the only way round it.
 *
 * Who made the change comes from `context.scoreActor` (read off the hook's own `context` argument,
 * like suppressLiveBlog -- see Players.ts on why not req.context). With none, it was a save in the
 * Payload admin, so the signed-in user is recorded.
 *
 * Written with `req`, inside the scorecard's own transaction. It was first written without, so a
 * failed log row couldn't take a score down -- but the row's foreign key to the scorecard then had
 * to wait for the save's transaction to finish, while the save waited for this hook: every score
 * edit hung until the function timed out, from the phone, the admin and the Group Scoring tool
 * alike (found in the 2026-12-07 two-phone test, before any real round used it).
 *
 * Errors are not caught. Inside the transaction a failed insert aborts it, and swallowing that would
 * let the save report success for a score Postgres then rolls back. Failing loudly keeps the hole
 * queued on the phone, which re-sends it.
 */
export const recordScoreChanges: CollectionAfterChangeHook<Scorecard> = async ({ doc, previousDoc, req, operation, context }) => {
  if (operation !== "update") return doc;
  const changes = diffHoles(previousDoc?.holes, doc.holes);
  if (changes.length === 0) return doc;

  const actor = (context as { scoreActor?: ScoreActor } | undefined)?.scoreActor;
  const source = actor?.source ?? "admin";
  const email = (req.user as { email?: unknown } | null | undefined)?.email;
  const name = actor?.name ?? (typeof email === "string" ? email : undefined);

  for (const change of changes) {
    await req.payload.create({
      collection: "score-changes",
      data: buildChangeRow(doc, change, "applied", source, { name, playerId: actor?.playerId, deviceId: actor?.deviceId }) as never,
      req,
    });
  }
  return doc;
};
