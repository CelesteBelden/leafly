import { expect, test } from "vitest";
import { axisMoney, niceScale } from "./scale";

test("clean ticks that include zero", () => {
  expect(niceScale(120, 3480)).toEqual({ lo: 0, hi: 4000, ticks: [0, 1000, 2000, 3000, 4000] });
  expect(niceScale(-640, 2300)).toEqual({ lo: -1000, hi: 3000, ticks: [-1000, 0, 1000, 2000, 3000] });
  expect(niceScale(-90, -10).ticks).toEqual([-100, -50, 0]);
  expect(niceScale(0, 0)).toEqual({ lo: 0, hi: 1, ticks: [0, 1] });
});

test("axis money is in full under $10,000 and compact above", () => {
  expect(axisMoney(2500, 4000)).toBe("$2,500");
  expect(axisMoney(20000, 40000)).toBe("$20K");
});
