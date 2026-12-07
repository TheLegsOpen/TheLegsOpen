import { describe, expect, it } from "vitest";

import { clientIp, isLockedOut, MAX_PIN_FAILURES, PIN_FAILURE_WINDOW_MINUTES } from "./pin-attempts";

const start = new Date("2027-07-10T09:00:00Z");
const minutesLater = (m: number) => new Date(start.getTime() + m * 60_000);

describe("isLockedOut", () => {
  it("lets an address with no wrong PINs through", () => {
    expect(isLockedOut(undefined, start)).toBe(false);
  });

  it("lets an address through below the limit", () => {
    expect(isLockedOut({ failures: MAX_PIN_FAILURES - 1, windowStart: start }, minutesLater(1))).toBe(false);
  });

  it("locks an address at the limit inside the window", () => {
    expect(isLockedOut({ failures: MAX_PIN_FAILURES, windowStart: start }, minutesLater(PIN_FAILURE_WINDOW_MINUTES - 1))).toBe(true);
  });

  it("unlocks once the window has ended", () => {
    expect(isLockedOut({ failures: MAX_PIN_FAILURES + 5, windowStart: start }, minutesLater(PIN_FAILURE_WINDOW_MINUTES))).toBe(false);
  });
});

describe("clientIp", () => {
  it("prefers x-real-ip", () => {
    expect(clientIp(new Headers({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8" }))).toBe("1.2.3.4");
  });

  it("falls back to the first x-forwarded-for address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "5.6.7.8, 10.0.0.1" }))).toBe("5.6.7.8");
  });

  it("returns a fixed key when neither header is there", () => {
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
