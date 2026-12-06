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
 * Written without `req`, so outside the scorecard's own transaction, and never thrown: a log row
 * that fails to write must not take a score down with it. The cost is that a scorecard save which
 * fails after this point leaves a log row for a change that didn't land -- rare, and visible,
 * because the card itself will disagree.
 */
export const recordScoreChanges: CollectionAfterChangeHook<Scorecard> = async ({ doc, previousDoc, req, operation, context }) => {
  if (operation !== "update") return doc;
  const changes = diffHoles(previousDoc?.holes, doc.holes);
  if (changes.length === 0) return doc;

  const actor = (context as { scoreActor?: ScoreActor } | undefined)?.scoreActor;
  const source = actor?.source ?? "admin";
  const email = (req.user as { email?: unknown } | null | undefined)?.email;
  const name = actor?.name ?? (typeof email === "string" ? email : undefined);

  try {
    for (const change of changes) {
      await req.payload.create({
        collection: "score-changes",
        data: buildChangeRow(doc, change, "applied", source, { name, playerId: actor?.playerId, deviceId: actor?.deviceId }) as never,
      });
    }
  } catch (err) {
    req.payload.logger.error({ err, scorecard: doc.id }, "Could not write the score-change log");
  }
  return doc;
};
