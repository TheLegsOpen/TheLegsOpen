import { SignJWT, jwtVerify, errors as joseErrors } from "jose";

/**
 * PIN-based scorer auth for the on-course scoring app -- deliberately separate from Payload's own
 * admin auth (email/password-shaped, not a fit for a 5-character group PIN). Pure functions, no
 * `payload`/`@/payload.config` import, so this is directly unit-testable under vitest (test files
 * can't import Payload's config -- see the Node 24 + @next/env issue noted elsewhere in this repo).
 */

// Excludes 0/O and 1/I -- easy to misread on a phone screen in bright sunlight.
const PIN_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const PIN_LENGTH = 5;

export function generatePin(): string {
  let pin = "";
  for (let i = 0; i < PIN_LENGTH; i++) {
    pin += PIN_ALPHABET[Math.floor(Math.random() * PIN_ALPHABET.length)];
  }
  return pin;
}

export interface ScoringSessionPayload {
  teeTimeRoundId: string;
  groupId: string;
  /** Unset for a Practice-round session -- those have no championship at all, see TeeTimeRounds.ts. */
  championshipId?: string;
  pinVersion: number;
  /** True only for a session created through the admin group picker. Drives the "Switch" link:
   * holding a Payload cookie is not the same thing, since an admin testing on their own phone
   * signs in with a PIN like everyone else and should see exactly what a scorer sees. */
  viaAdmin?: boolean;
  /** Who is holding the phone, as shown in the score-change log: a player's name, "Not playing", or
   * an admin's email. Unset until the scorer has answered "Who's scoring?" after the PIN. */
  scorerName?: string;
  /** The player holding the phone, when that is a player in the group. */
  scorerPlayerId?: string;
  /** Marker scoring only: the one player whose card this phone marks. Saves and sign-off are
   * confined to that player's scorecard. */
  markedPlayerId?: string;
}

function getSecretKey(): Uint8Array {
  const secret = process.env.PAYLOAD_SECRET;
  if (!secret) throw new Error("PAYLOAD_SECRET is not set -- required to sign scoring sessions.");
  return new TextEncoder().encode(secret);
}

/** `expiresAt` is the caller's call (typically the round's date plus a same-day buffer) -- kept
 * out of this module so the date logic lives with the route that actually has the round doc. */
export async function issueScoringSession(payload: ScoringSessionPayload, expiresAt: Date): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(getSecretKey());
}

/** Returns null for a missing, malformed, tampered, or expired token -- callers should treat any
 * null the same way (redirect to login), not distinguish the reason. */
export async function verifyScoringSession(token: string | undefined | null): Promise<ScoringSessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (
      typeof payload.teeTimeRoundId !== "string" ||
      typeof payload.groupId !== "string" ||
      (payload.championshipId !== undefined && typeof payload.championshipId !== "string") ||
      typeof payload.pinVersion !== "number"
    ) {
      return null;
    }
    // Every optional field has to be carried across by name. viaAdmin used to be left out here, so
    // the admin's Switch link never showed however the session had been issued.
    const optionalString = (value: unknown) => (typeof value === "string" ? value : undefined);
    const session: ScoringSessionPayload = {
      teeTimeRoundId: payload.teeTimeRoundId,
      groupId: payload.groupId,
      championshipId: optionalString(payload.championshipId),
      pinVersion: payload.pinVersion,
    };
    if (payload.viaAdmin === true) session.viaAdmin = true;
    if (optionalString(payload.scorerName)) session.scorerName = optionalString(payload.scorerName);
    if (optionalString(payload.scorerPlayerId)) session.scorerPlayerId = optionalString(payload.scorerPlayerId);
    if (optionalString(payload.markedPlayerId)) session.markedPlayerId = optionalString(payload.markedPlayerId);
    return session;
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired || err instanceof joseErrors.JWSSignatureVerificationFailed || err instanceof joseErrors.JWSInvalid) {
      return null;
    }
    return null;
  }
}

export const SCORING_SESSION_COOKIE = "scorer_session";
