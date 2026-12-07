import type { PostgresAdapter } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";
import { commitTransaction, createLocalReq, initTransaction, killTransaction, type Payload } from "payload";

import type { CardLock } from "./save-logic";

/**
 * Holds one scorecard's row for the length of a transaction, so a second save of the same card
 * waits for this one to commit and then reads what it wrote. Every Payload call inside `work` is
 * given the transaction's request, so its reads, the update and the change-log rows all run in it.
 *
 * FOR NO KEY UPDATE, not FOR UPDATE: the score-changes rows reference the card, and their foreign-key
 * check takes a KEY SHARE lock on it, which FOR UPDATE would block. It is the same lock an UPDATE of
 * the card takes anyway, so holding it from the read changes nothing else.
 */
export function postgresCardLock(payload: Payload): CardLock {
  return async (scorecardId, work) => {
    const req = await createLocalReq({}, payload);
    await initTransaction(req);
    try {
      const transaction = (payload.db as unknown as PostgresAdapter).sessions[String(await req.transactionID)].db;
      await transaction.execute(sql`select id from scorecards where id = ${Number(scorecardId)} for no key update`);
      const result = await work(req);
      await commitTransaction(req);
      return result;
    } catch (err) {
      await killTransaction(req);
      throw err;
    }
  };
}
