import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Two-factor sign-in (payload-totp) needs to know which admin page is being rendered, to send a
 * user who still owes their code to the code page without sending the code page to itself in
 * an endless loop. A server component can't see the path, so it's passed in as a request header.
 * Only the admin needs it, so nothing else on the site runs through here.
 */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set("x-pathname", request.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/admin", "/admin/:path*"],
};
