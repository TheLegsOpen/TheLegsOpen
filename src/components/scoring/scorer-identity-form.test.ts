import { describe, expect, it } from "vitest";

import { suggestedPartner } from "./scorer-identity-form";

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), name: `Player ${i + 1}` }));

describe("suggestedPartner", () => {
  it("pairs a four-ball 1st with 2nd and 3rd with 4th", () => {
    const four = players(4);
    expect(["1", "2", "3", "4"].map((id) => suggestedPartner(four, id))).toEqual(["2", "1", "4", "3"]);
  });

  it("sends a three-ball round in a circle, so everyone is marked once", () => {
    const three = players(3);
    expect(["1", "2", "3"].map((id) => suggestedPartner(three, id))).toEqual(["2", "3", "1"]);
  });

  it("suggests nobody for someone not playing in the group", () => {
    expect(suggestedPartner(players(4), null)).toBeUndefined();
  });
});
