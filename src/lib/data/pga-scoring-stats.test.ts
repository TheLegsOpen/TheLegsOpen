import { describe, expect, it } from "vitest";

import { birdieStreakCategories, eaglesOnPar, longestStreak, perRoundRow } from "@/lib/data/scoring-statistics";
import { orderAllTimeCategories, orderCategories, withoutYearDuplicates, type StatCategory } from "@/lib/statistics";
import type { Player } from "@/types/player";

const player = (id: string) => ({ id, name: id }) as Player;

// Pars for a short test course: 4, 3, 5, 4, 3, 4.
const holes = [4, 3, 5, 4, 3, 4].map((par) => ({ par }));

describe("longestStreak", () => {
  it("counts birdies only for a birdie streak, an eagle ending it", () => {
    // birdie, birdie, eagle, birdie, birdie, birdie
    expect(longestStreak([3, 2, 3, 3, 2, 3], holes, "birdie")).toBe(3);
    expect(longestStreak([3, 2, 3, 3, 2, 3], holes, "under-par")).toBe(6);
  });

  it("runs over one par's holes only, the holes between them not breaking it", () => {
    // Par 3s are holes 2 and 5: birdied both, with a bogey on the par 4 between.
    expect(longestStreak([4, 2, 5, 5, 2, 4], holes, "under-par", 3)).toBe(2);
    // An unplayed par 3 ends it.
    expect(longestStreak([4, 2, 5, 5, undefined, 4], holes, "under-par", 3)).toBe(1);
  });
});

describe("eaglesOnPar", () => {
  it("counts eagles or better on that par only", () => {
    // Eagle on the par 5, eagle on the first par 4, albatross-free; a birdie on the other par 4.
    expect(eaglesOnPar([2, 3, 3, 3, 3, 4], holes, 4)).toBe(1);
    expect(eaglesOnPar([2, 3, 3, 3, 3, 4], holes, 5)).toBe(1);
    expect(eaglesOnPar([2, 3, 3, 3, 3, 4], holes, 3)).toBe(0);
  });
});

describe("perRoundRow", () => {
  it("shows the average to two places with the counts behind it", () => {
    expect(perRoundRow(player("a"), 5, 3)).toMatchObject({ value: 1.67, display: "1.67 (5 in 3 rounds)" });
    expect(perRoundRow(player("a"), 2, 1).display).toBe("2.00 (2 in 1 round)");
  });
});

describe("birdieStreakCategories", () => {
  it("takes each player's best single round, and lists only players with a run", () => {
    const categories = birdieStreakCategories("nett", [
      // Two birdies in a row one year, three the next: his best is three, not five across the years.
      { player: player("a"), rounds: [{ scoreByHole: [4, 4, 5, 4, 2, 3], holeInfos: holes }, { scoreByHole: [3, 2, 4, 4, 3, 4], holeInfos: holes }] },
      { player: player("b"), rounds: [{ scoreByHole: [4, 3, 5, 4, 3, 4], holeInfos: holes }] },
    ]);
    const birdies = categories.find((c) => c.key === "longest-birdie-streak-nett")!;
    expect(birdies.rows.map((r) => [r.player.id, r.value, r.position])).toEqual([["a", 3, 1]]);
    expect(categories.map((c) => c.key)).toEqual([
      "longest-birdie-streak-nett",
      "consecutive-par-3-birdies-nett",
      "consecutive-par-4-birdies-nett",
      "consecutive-par-5-birdies-nett",
    ]);
  });
});

describe("orderCategories", () => {
  it("drops an empty gross par 4 or par 5 eagles table, as it does the other gross eagle tables", () => {
    const empty = (key: string): StatCategory => ({ key, title: key, columnLabel: "TOTAL", rows: [] });
    expect(orderCategories([empty("par-4-eagles-scratch"), empty("par-5-eagles-scratch")], "scratch")).toEqual([]);
    expect(orderCategories([empty("par-4-eagles-nett")], "nett")).toHaveLength(1);
  });
});

describe("orderAllTimeCategories", () => {
  it("leads with the career scoring averages, then the usual headline order", () => {
    const table = (key: string): StatCategory => ({ key, title: key, columnLabel: "TOTAL", rows: [] });
    const ordered = orderAllTimeCategories(
      [table("most-pars-nett"), table("strokes-gained-nett"), table("rounds-under-par-nett"), table("scoring-average-nett")],
      "nett",
    );
    expect(ordered.map((c) => c.key)).toEqual(["rounds-under-par-nett", "scoring-average-nett", "strokes-gained-nett", "most-pars-nett"]);
  });
});

describe("withoutYearDuplicates", () => {
  it("drops the tables a single round ranks the same as another, keeping their twins", () => {
    const table = (key: string): StatCategory => ({ key, title: key, columnLabel: "TOTAL", rows: [] });
    const keys = [
      "most-birdies-or-better-nett",
      "birdie-or-better-percentage-nett",
      "most-bogeys-or-worse-scratch",
      "bogey-avoidance-scratch",
      "most-eagles-or-better-nett",
      "holes-per-eagle-nett",
      "most-birdies-nett",
      "longest-under-par-streak-nett",
      "longest-birdie-streak-scratch",
      "consecutive-par-3-birdies-nett",
    ];
    expect(withoutYearDuplicates(keys.map(table)).map((c) => c.key)).toEqual([
      "most-birdies-or-better-nett",
      "most-bogeys-or-worse-scratch",
      "most-eagles-or-better-nett",
      "longest-under-par-streak-nett",
      "consecutive-par-3-birdies-nett",
    ]);
  });
});
