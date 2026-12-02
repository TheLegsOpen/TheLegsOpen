import { describe, expect, it } from "vitest";

import { courseDifficulty, toughestHoles } from "@/lib/course-difficulty";
import type { HoleToughnessRow } from "@/lib/data/scoring-statistics";

const card = (toPar: number, extra: { noReturn?: boolean; withdrawn?: boolean } = {}) => ({ toPar, ...extra });

describe("courseDifficulty", () => {
  it("averages every completed round at each venue, across the years it hosted, and ranks the toughest first on nett", () => {
    const championships = [
      { venueSlug: "carnwath", nett: [card(2), card(4)], gross: [card(14), card(18)] },
      // A no-return or a withdrawal isn't a round's score.
      { venueSlug: "carnwath", nett: [card(-3), card(0, { noReturn: true })], gross: [card(10), card(30, { withdrawn: true })] },
      { venueSlug: "southerness", nett: [card(8), card(6)], gross: [card(20), card(22)] },
      // Easier than Carnwath on gross, but tougher nett: the nett figure decides.
      { venueSlug: "dundonald", nett: [card(3)], gross: [card(9)] },
    ];
    const result = courseDifficulty(championships);
    expect(result.get("southerness")).toEqual({ nett: { average: 7, rounds: 2 }, gross: { average: 21, rounds: 2 }, rank: 1, tied: false, of: 3 });
    expect(result.get("dundonald")).toMatchObject({ rank: 2, of: 3 });
    expect(result.get("carnwath")).toEqual({ nett: { average: 1, rounds: 3 }, gross: { average: 14, rounds: 3 }, rank: 3, tied: false, of: 3 });
  });

  it("ties venues whose nett averages read the same to one decimal", () => {
    const result = courseDifficulty([
      { venueSlug: "a", nett: [card(4.04)], gross: [card(12)] },
      { venueSlug: "b", nett: [card(4)], gross: [card(15)] },
      { venueSlug: "c", nett: [card(3)], gross: [card(20)] },
    ]);
    expect([result.get("a")?.rank, result.get("a")?.tied, result.get("b")?.rank, result.get("b")?.tied, result.get("c")?.rank]).toEqual([1, true, 1, true, 3]);
  });

  it("leaves out a venue with no completed rounds", () => {
    expect(courseDifficulty([{ venueSlug: "a", nett: [card(0, { noReturn: true })], gross: [] }]).size).toBe(0);
  });
});

describe("toughestHoles", () => {
  const hole = (holeNumber: number, relativeToPar: number | undefined, counts: Partial<HoleToughnessRow> = {}): HoleToughnessRow => ({
    holeNumber, par: 4, relativeToPar, eagleOrBetter: 0, birdie: 0, parCount: 0, bogey: 0, doubleBogey: 0, doubleBogeyPlus: 0, ...counts,
  });

  it("ranks every hole of every championship toughest first on nett, with gross and the times it was played beside it", () => {
    const result = toughestHoles([
      { year: 2016, venueName: "Southerness", venueSlug: "southerness", nett: [hole(14, 3.714, { bogey: 2, doubleBogeyPlus: 5 }), hole(1, 0.5)], gross: [hole(14, 4.571), hole(1, 1.2)] },
      { year: 2026, venueName: "Castle Stuart", venueSlug: "castle-stuart", nett: [hole(2, 1.485, { parCount: 6, bogey: 27 }), hole(3, undefined)], gross: [hole(2, 2.364), hole(3, undefined)] },
    ]);
    expect(result.map((h) => [h.year, h.hole, h.nett])).toEqual([[2016, 14, 3.714], [2026, 2, 1.485], [2016, 1, 0.5]]);
    expect(result[0]).toMatchObject({ venueName: "Southerness", par: 4, gross: 4.571, played: 7, rank: 1, tied: false });
    expect(result[1].played).toBe(33);
  });

  it("keeps the first ten, plus any hole level with the tenth on the figure shown", () => {
    const nett = Array.from({ length: 12 }, (_, i) => hole(i + 1, i < 9 ? 2 - i / 10 : 1.004 - (i === 11 ? 0.5 : 0)));
    const result = toughestHoles([{ year: 2020, venueName: "X", venueSlug: "x", nett, gross: nett }]);
    expect(result).toHaveLength(11);
    expect(result.slice(9).map((h) => [h.rank, h.tied])).toEqual([[10, true], [10, true]]);
  });
});
