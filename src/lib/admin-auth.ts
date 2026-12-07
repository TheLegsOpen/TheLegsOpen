import type { AccessArgs, Payload } from "payload";
import { totpAccess } from "payload-totp";

/**
 * payload.auth() for the site's own admin pages and routes (the tools, the scoring organiser
 * view), with two-factor sign-in enforced. payload.auth() alone returns the user as soon as the
 * password is right, before the authenticator-app code has been entered, so every check of the
 * form `if (!user)` would have let a password alone through. Here a user who still owes the
 * code, or who hasn't set two-factor up yet, counts as signed out. The decision is the plugin's
 * own, the same one it puts in front of the admin's access rules.
 */
export async function adminAuth(payload: Payload, headers: Headers) {
  const { user } = await payload.auth({ headers });
  if (!user) return { user: null };
  const allowed = await totpAccess()({ req: { payload, user } } as AccessArgs);
  return { user: allowed === true ? user : null };
}
