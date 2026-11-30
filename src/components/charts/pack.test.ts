import { describe, expect, it } from "vitest";
import { fitCircles, largestParts, packCircles } from "./pack";

const overlaps = (cs: { x: number; y: number; r: number }[]) =>
  cs.some((a, i) => cs.some((b, j) => j > i && Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 1e-6));

describe("packCircles", () => {
  it("places every circle, in input order, without overlap", () => {
    const radii = [3, 10, 1, 7, 7, 2, 5, 0.5, 4, 9, 6, 1.5, 8, 3, 2.5];
    const cs = packCircles(radii);
    expect(cs.map((c) => c.r)).toEqual(radii);
    expect(overlaps(cs)).toBe(false);
  });

  it("keeps the cluster tight: each circle touches another", () => {
    const cs = packCircles([5, 4, 3, 3, 2, 2, 1]);
    for (const [i, a] of cs.entries()) {
      const gap = Math.min(...cs.filter((_, j) => j !== i).map((b) => Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r));
      expect(gap).toBeCloseTo(0, 6);
    }
  });

  it("handles one circle and none", () => {
    expect(packCircles([4])).toEqual([{ x: 0, y: 0, r: 4 }]);
    expect(packCircles([])).toEqual([]);
  });
});

describe("fitCircles", () => {
  it("fits the packing inside the box, touching its tighter side", () => {
    const cs = fitCircles(packCircles([10, 8, 6, 3, 3]), 400, 200);
    expect(Math.min(...cs.map((c) => c.x - c.r))).toBeGreaterThanOrEqual(-1e-6);
    expect(Math.max(...cs.map((c) => c.x + c.r))).toBeLessThanOrEqual(400 + 1e-6);
    expect(Math.min(...cs.map((c) => c.y - c.r))).toBeCloseTo(0, 6);
    expect(Math.max(...cs.map((c) => c.y + c.r))).toBeCloseTo(200, 6);
    expect(overlaps(cs)).toBe(false);
  });
});

describe("largestParts", () => {
  it("drops parts of zero or less and sorts largest first", () => {
    expect(largestParts([{ name: "a", value: 1 }, { name: "b", value: 0 }, { name: "c", value: 3 }, { name: "d", value: -2 }], 6)).toEqual([
      { name: "c", value: 3 },
      { name: "a", value: 1 },
    ]);
  });

  it("folds the tail into Other so there are at most `max` parts", () => {
    const parts = [5, 4, 3, 2, 1].map((value, i) => ({ name: `p${i}`, value }));
    expect(largestParts(parts, 3)).toEqual([
      { name: "p0", value: 5 },
      { name: "p1", value: 4 },
      { name: "Other (3)", value: 6 },
    ]);
  });
});
