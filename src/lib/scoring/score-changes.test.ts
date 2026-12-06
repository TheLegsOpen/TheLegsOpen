import { describe, expect, it } from "vitest";

import { buildChangeRow, describeHoleValue, diffHoles, relationId } from "./score-changes";

describe("diffHoles", () => {
  it("finds changed strokes and NRs, and ignores holes that read the same", () => {
    const before = [{ strokes: 4 }, { strokes: 5 }, { strokes: null, noReturn: false }, { strokes: 6 }];
    const after = [{ strokes: 4, putts: 2 }, { strokes: 6 }, { strokes: undefined }, { strokes: null, noReturn: true }];
    expect(diffHoles(before, after)).toEqual([
      { holeNumber: 2, before: { strokes: 5, noReturn: false }, after: { strokes: 6, noReturn: false } },
      { holeNumber: 4, before: { strokes: 6, noReturn: false }, after: { strokes: null, noReturn: true } },
    ]);
  });

  it("treats a missing card as blank holes", () => {
    expect(diffHoles(undefined, [{ strokes: 3 }])).toHaveLength(1);
    expect(diffHoles(null, null)).toEqual([]);
  });
});

describe("describeHoleValue", () => {
  it("reads as a number, NR, or a dash for blank", () => {
    expect(describeHoleValue({ strokes: 5, noReturn: false })).toBe("5");
    expect(describeHoleValue({ strokes: null, noReturn: true })).toBe("NR");
    expect(describeHoleValue({ strokes: null, noReturn: false })).toBe("–");
  });
});

describe("buildChangeRow", () => {
  it("turns numeric string ids into numbers -- Payload's Postgres validator takes nothing else", () => {
    expect(relationId("14")).toBe(14);
    expect(relationId({ id: 7 })).toBe(7);
    expect(relationId("sc-a")).toBe("sc-a");
    const row = buildChangeRow(
      { id: 3, player: { id: 26 }, championship: 15 },
      { holeNumber: 7, before: { strokes: null, noReturn: false }, after: { strokes: 4, noReturn: false } },
      "applied",
      "phone",
      { name: "John Pow", playerId: "26", deviceId: "d1" },
      new Date("2026-08-13T10:00:00.000Z"),
    );
    expect(row).toMatchObject({ scorecard: 3, player: 26, championship: 15, before: "–", after: "4", scorer: "John Pow", scorerPlayer: 26 });
  });
});
