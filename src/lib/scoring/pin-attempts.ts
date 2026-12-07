import type { PostgresAdapter } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

/**
 * Limits wrong scoring PINs per connection, so nobody can try PINs until one works. A PIN is five
 * characters from 32, so at this rate finding a live one would take years.
 *
 * The limit is generous because every phone at the course can share one public address on the
 * same mobile network, and a whole field mistyping at once must not lock anyone out. Right PINs
 * are never counted.
 *
 * The count lives in the scoring_pin_failures table (see photo-work/pin-attempts.sql), because
 * each Vercel instance has its own memory. If the table can't be reached the login goes ahead:
 * a database hiccup on the course must never stop a group from scoring.
 */
export const MAX_PIN_FAILURES = 20;
export const PIN_FAILURE_WINDOW_MINUTES = 15;

export type PinFailureRow = { failures: number; windowStart: Date };

/** The caller's address. Vercel sets both headers itself, so a client can't fake them there. */
export function clientIp(headers: Headers): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

/** True while this address has used up its wrong PINs and the window it started hasn't ended. */
export function isLockedOut(row: PinFailureRow | undefined, now: Date): boolean {
  if (!row) return false;
  const windowEnd = row.windowStart.getTime() + PIN_FAILURE_WINDOW_MINUTES * 60_000;
  return row.failures >= MAX_PIN_FAILURES && now.getTime() < windowEnd;
}

function drizzle(payload: Payload) {
  return (payload.db as unknown as PostgresAdapter).drizzle;
}

export async function pinLockedOut(payload: Payload, ip: string): Promise<boolean> {
  try {
    const result = await drizzle(payload).execute(
      sql`select failures, window_start from scoring_pin_failures where ip = ${ip}`,
    );
    const row = result.rows[0] as { failures: number; window_start: string | Date } | undefined;
    return isLockedOut(row && { failures: Number(row.failures), windowStart: new Date(row.window_start) }, new Date());
  } catch (err) {
    console.error("PIN limit check failed; letting the login through", err);
    return false;
  }
}

/** Counts one wrong PIN, starting a fresh window if the last one has ended. */
export async function recordPinFailure(payload: Payload, ip: string): Promise<void> {
  try {
    await drizzle(payload).execute(sql`
      insert into scoring_pin_failures (ip, failures, window_start) values (${ip}, 1, now())
      on conflict (ip) do update set
        failures = case when scoring_pin_failures.window_start < now() - make_interval(mins => ${PIN_FAILURE_WINDOW_MINUTES})
          then 1 else scoring_pin_failures.failures + 1 end,
        window_start = case when scoring_pin_failures.window_start < now() - make_interval(mins => ${PIN_FAILURE_WINDOW_MINUTES})
          then now() else scoring_pin_failures.window_start end
    `);
  } catch (err) {
    console.error("Couldn't record a wrong PIN", err);
  }
}
