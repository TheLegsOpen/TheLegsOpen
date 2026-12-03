import { describe, expect, it } from "vitest";

import {
  careerScoringAverage,
  careerSummary,
  fieldAverages,
  formatAverageToPar,
  formatStrokeAverage,
  nineAverages,
  rankCareerSummaries,
  subParRounds,
  teeHalf,
  teeTimeAverages,
} from "@/lib/career-summary";

// A par-72 round, given to par; its strokes follow.
const round = (toPar: number, extra: { noReturn?: boolean; withdrawn?: boolean; fieldAverage?: number } = {}) => ({
  position: 1,
  tied: false,
  score: 72 + toPar,
  toPar,
  ...extra,
});

describe("careerSummary scoring average", () => {
  it("averages strokes over completed rounds, and weights each by par less that year's field average", () => {
    const summary = careerSummary([
      // An easy year: the field averaged 80 on a par 72, so his 82 is adjusted by -8 to 74.
      { year: 2026, main: round(10, { fieldAverage: 80 }) },
      // A hard year: the field averaged 96, so his 90 is adjusted by -24 to 66.
      { year: 2025, main: round(18, { fieldAverage: 96 }) },
      { year: 2024, main: round(0, { noReturn: true, fieldAverage: 90 }) },
    ]);
    expect(summary.nett).toEqual({ average: 86, rounds: 2, weighted: 70, weightedRounds: 2 });
  });

  it("weights only the rounds whose field average is known", () => {
    // A winner's year with no scorecards: his round counts in strokes, not in the weighted figure.
    const summary = careerSummary([{ year: 2026, main: round(10, { fieldAverage: 80 }) }, { year: 2014, main: round(-4) }]);
    expect(summary.nett).toEqual({ average: 75, rounds: 2, weighted: 74, weightedRounds: 1 });
  });
});

describe("formatStrokeAverage", () => {
  it("shows one decimal", () => {
    expect(formatStrokeAverage(85.75)).toBe("85.8");
    expect(formatStrokeAverage(86)).toBe("86.0");
  });
});

describe("careerScoringAverage", () => {
  it("averages nett and gross to par over completed rounds only", () => {
    const results = [
      { main: round(2), scratch: round(14) },
      { main: round(-1), scratch: round(9) },
      // A no-return counts for neither: it isn't a completed round.
      { main: round(0, { noReturn: true }), scratch: round(0, { noReturn: true }) },
      { main: round(6, { withdrawn: true }), scratch: round(20, { withdrawn: true }) },
      { main: round(5), scratch: round(16) },
    ];
    expect(careerScoringAverage(results)).toEqual({ nett: { average: 2, rounds: 3 }, gross: { average: 13, rounds: 3 } });
  });

  it("has nothing to show for a player who has never completed a round", () => {
    expect(careerScoringAverage([{ main: round(0, { noReturn: true }) }])).toEqual({});
  });
});

describe("subParRounds", () => {
  it("counts rounds under par and the most in a row, oldest first, with level par and a no-return ending a run", () => {
    // Given newest first, as getPlayerResults returns them.
    const results = [
      { year: 2026, main: round(-1), scratch: round(9) },
      { year: 2025, main: round(-2), scratch: round(8) },
      { year: 2024, main: round(-1, { noReturn: true }), scratch: round(0, { noReturn: true }) },
      { year: 2022, main: round(-3), scratch: round(7) },
      { year: 2021, main: round(-1), scratch: round(6) },
      { year: 2020, main: round(-2), scratch: round(5) },
      { year: 2019, main: round(0), scratch: round(4) },
      { year: 2018, main: round(-4), scratch: round(-1) },
    ];
    expect(subParRounds(results)).toEqual({ nett: { rounds: 6, bestStreak: 3 }, gross: { rounds: 1, bestStreak: 1 } });
  });

  it("is nought for a player who has never been under par", () => {
    expect(subParRounds([{ year: 2026, main: round(4), scratch: round(16) }])).toEqual({ nett: { rounds: 0, bestStreak: 0 }, gross: { rounds: 0, bestStreak: 0 } });
  });
});

describe("formatAverageToPar", () => {
  it("shows one decimal and a sign, and level par as E", () => {
    expect(formatAverageToPar(7.43)).toBe("+7.4");
    expect(formatAverageToPar(-0.25)).toBe("-0.3");
    expect(formatAverageToPar(0.04)).toBe("E");
  });
});

describe("nineAverages", () => {
  // Par 4s throughout; each nine's holes given as scores to par.
  const card = (front: (number | undefined)[], back: (number | undefined)[]) =>
    [...front, ...back].map((toPar, i) => ({ holeNumber: i + 1, par: 4, value: toPar === undefined ? undefined : 4 + toPar, relative: toPar ?? 0 }));
  const nine = (toPar: number) => [toPar, 0, 0, 0, 0, 0, 0, 0, 0];
  const missingLast = (toPar: number) => [toPar, 0, 0, 0, 0, 0, 0, 0, undefined];

  it("averages every complete nine to par, a no-return's finished front nine included", () => {
    const results = [
      { main: { toPar: 1, holes: card(nine(2), nine(-1)) }, scratch: { toPar: 19, holes: card(nine(9), nine(10)) } },
      // Picked up on the 17th: his front nine still counts, his back nine doesn't.
      { main: { toPar: 0, noReturn: true, holes: card(nine(4), missingLast(3)) }, scratch: { toPar: 0, noReturn: true, holes: card(nine(11), missingLast(9)) } },
      // A winner's year with no scorecard has no nines to give.
      { main: { toPar: -2 } },
    ];
    expect(nineAverages(results)).toEqual({
      nett: { front: { average: 39, rounds: 2, weightedRounds: 0 }, back: { average: 35, rounds: 1, weightedRounds: 0 } },
      gross: { front: { average: 46, rounds: 2, weightedRounds: 0 }, back: { average: 46, rounds: 1, weightedRounds: 0 } },
    });
  });

  it("weights each nine by its par less the field's average for that nine", () => {
    // Par 36 each side; the field averaged 40 out and 44 back.
    const fieldNines = { front: 40, back: 44 };
    const results = [{ main: { holes: card(nine(2), nine(4)), fieldNines } }];
    expect(nineAverages(results).nett).toEqual({
      front: { average: 38, rounds: 1, weighted: 34, weightedRounds: 1 },
      back: { average: 40, rounds: 1, weighted: 32, weightedRounds: 1 },
    });
  });

  it("leaves out a side with no complete nines", () => {
    expect(nineAverages([{ main: { toPar: 0, noReturn: true, holes: card(missingLast(2), missingLast(2)) } }])).toEqual({});
  });
});

describe("fieldAverages", () => {
  const card = (toPars: number[]) => toPars.map((toPar, i) => ({ holeNumber: i + 1, par: 4, value: 4 + toPar }));
  it("averages the field's completed rounds, and every complete nine a no-return's included", () => {
    const entries = [
      { score: 80, toPar: 8, holes: card([...Array(9).fill(0), 1, 1, 1, 1, 1, 1, 1, 1, 0]) },
      { score: 90, toPar: 18, holes: card([2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1]) },
      // Picked up on the back nine: no round, but his front nine (36 + 9) counts.
      { noReturn: true, holes: card(Array(9).fill(1)) },
      { withdrawn: true, score: 100 },
    ];
    expect(fieldAverages(entries)).toEqual({ round: 85, nines: { front: (36 + 54 + 45) / 3, back: (44 + 45) / 2 } });
  });
});

describe("teeHalf", () => {
  it("splits a year's groups into the earlier and later half, on a 12-hour sheet with no am/pm", () => {
    const field = ["12.40", "12.20", "1.05", "12.30", "12.20"];
    // Groups in order: 12.20, 12.30, 12.40, 1.05.
    expect(teeHalf("12.20", field)).toBe("early");
    expect(teeHalf("12.30", field)).toBe("early");
    expect(teeHalf("12.40", field)).toBe("late");
    expect(teeHalf("1.05", field)).toBe("late");
  });

  it("puts the middle group of an odd number in neither half, and an unknown time nowhere", () => {
    const field = ["11.00", "11.10", "11.20"];
    expect(teeHalf("11.00", field)).toBe("early");
    expect(teeHalf("11.10", field)).toBeUndefined();
    expect(teeHalf("11.20", field)).toBe("late");
    expect(teeHalf("", field)).toBeUndefined();
  });
});

describe("teeTimeAverages", () => {
  it("averages completed rounds in strokes by half of the field, nett and gross", () => {
    const results = [
      { teeHalf: "early" as const, main: round(2), scratch: round(14) },
      { teeHalf: "early" as const, main: round(4), scratch: round(16) },
      { teeHalf: "late" as const, main: round(-1), scratch: round(11) },
      // A no-return, a middle group and a year with no tee sheet count for neither half.
      { teeHalf: "late" as const, main: round(0, { noReturn: true }), scratch: round(0, { noReturn: true }) },
      { main: round(9), scratch: round(20) },
    ];
    expect(teeTimeAverages(results)).toEqual({
      nett: { early: { average: 75, rounds: 2, weightedRounds: 0 }, late: { average: 71, rounds: 1, weightedRounds: 0 } },
      gross: { early: { average: 87, rounds: 2, weightedRounds: 0 }, late: { average: 83, rounds: 1, weightedRounds: 0 } },
    });
  });
});

describe("rankCareerSummaries", () => {
  const avg = (weighted: number, rounds: number) => ({ average: 80, rounds, weighted, weightedRounds: rounds });
  const sub = (rounds: number) => ({ nett: { rounds, bestStreak: rounds }, gross: { rounds: 0, bestStreak: 0 } });

  it("ranks on the weighted figure, not the actual one", () => {
    const ranks = rankCareerSummaries(
      new Map([
        ["a", { nett: { average: 70, rounds: 3, weighted: 75, weightedRounds: 3 } }],
        ["b", { nett: { average: 80, rounds: 3, weighted: 72, weightedRounds: 3 } }],
        // Three rounds, but only two with a field average: not enough to rank.
        ["c", { nett: { average: 60, rounds: 3, weighted: 60, weightedRounds: 2 } }],
      ]),
    );
    expect(ranks.get("b")?.nett).toEqual({ position: 1, tied: false });
    expect(ranks.get("a")?.nett).toEqual({ position: 2, tied: false });
    expect(ranks.get("c")?.nett).toBeUndefined();
  });

  it("ranks the actual average too, from three rounds whether or not they have a field average", () => {
    const ranks = rankCareerSummaries(
      new Map([
        ["a", { nett: { average: 70, rounds: 3, weighted: 75, weightedRounds: 3 } }],
        ["b", { nett: { average: 80, rounds: 3, weighted: 72, weightedRounds: 3 } }],
        ["c", { nett: { average: 60, rounds: 3, weighted: 60, weightedRounds: 2 } }],
      ]),
    );
    expect(ranks.get("c")?.["nett.actual"]).toEqual({ position: 1, tied: false });
    expect(ranks.get("a")?.["nett.actual"]).toEqual({ position: 2, tied: false });
    expect(ranks.get("b")?.["nett.actual"]).toEqual({ position: 3, tied: false });
  });

  it("ranks each average lowest first among players with at least three rounds, ties on the figure shown", () => {
    const ranks = rankCareerSummaries(
      new Map([
        ["a", { nett: avg(4.04, 5), gross: avg(20, 5), subPar: sub(1) }],
        ["b", { nett: avg(4, 3), gross: avg(18, 3), subPar: sub(0) }],
        ["c", { nett: avg(9, 4), gross: avg(25, 4), subPar: sub(2) }],
        // Two rounds: shown without a rank, and not counted against anyone else.
        ["d", { nett: avg(-3, 2), gross: avg(10, 2), subPar: sub(0) }],
      ]),
    );
    expect(ranks.get("a")?.nett).toEqual({ position: 1, tied: true });
    expect(ranks.get("b")?.nett).toEqual({ position: 1, tied: true });
    expect(ranks.get("c")?.nett).toEqual({ position: 3, tied: false });
    expect(ranks.get("d")?.nett).toBeUndefined();
    expect(ranks.get("b")?.gross).toEqual({ position: 1, tied: false });
  });

  it("ranks rounds under par most first, among every player with a completed round", () => {
    const ranks = rankCareerSummaries(
      new Map([
        ["a", { nett: avg(4, 5), subPar: sub(1) }],
        ["b", { nett: avg(4, 1), subPar: sub(0) }],
        ["c", { nett: avg(9, 4), subPar: sub(2) }],
        ["d", { nett: avg(9, 1), subPar: sub(0) }],
      ]),
    );
    expect(["c", "a", "b", "d"].map((id) => ranks.get(id)?.["subPar.nett"])).toEqual([
      { position: 1, tied: false },
      { position: 2, tied: false },
      { position: 3, tied: true },
      { position: 3, tied: true },
    ]);
  });

  it("ranks the nines and tee-time halves on their own counts", () => {
    const ranks = rankCareerSummaries(
      new Map([
        ["a", { nines: { nett: { front: avg(2, 3), back: avg(5, 2) } }, teeTimes: { gross: { late: avg(12, 3) } } }],
        ["b", { nines: { nett: { front: avg(1, 4) } }, teeTimes: { gross: { late: avg(15, 3) } } }],
      ]),
    );
    expect(ranks.get("a")?.["nines.nett.front"]).toEqual({ position: 2, tied: false });
    expect(ranks.get("a")?.["nines.nett.back"]).toBeUndefined();
    expect(ranks.get("a")?.["teeTimes.gross.late"]).toEqual({ position: 1, tied: false });
  });
});
