import { expect, test } from "vitest";
import { layoutSankey } from "./sankey";

const sources = [
  { name: "Income", value: 3000 },
  { name: "Refunds", value: 20 },
];
const uses = [
  { name: "Rent", value: 1200 },
  { name: "Food", value: 300 },
  { name: "Coffee", value: 20 },
  { name: "Kept", value: 1500 },
];

test("every column fits the height, on one scale, and links match their nodes", () => {
  const { left, right, mid, links } = layoutSankey(sources, uses, 300, 6);
  for (const col of [left, right]) {
    expect(col[0].y).toBeGreaterThanOrEqual(-1e-9);
    expect(col.at(-1)!.y + col.at(-1)!.h).toBeLessThanOrEqual(300 + 1e-9);
    for (let i = 1; i < col.length; i++) expect(col[i].y).toBeCloseTo(col[i - 1].y + col[i - 1].h + 6, 9);
  }
  // The busiest column (four nodes, three gaps) fills the height exactly.
  expect(right.at(-1)!.y + right.at(-1)!.h - right[0].y).toBeCloseTo(300, 9);
  expect(mid.h).toBeCloseTo(right.reduce((t, n) => t + n.h, 0), 9);
  expect(left[0].h / left[0].value).toBeCloseTo(right[0].h / right[0].value, 12);
  // Links into the middle stack from its top, and out of it the same way.
  const into = links.filter((l) => !l.out);
  expect(into.map((l) => l.y1)).toEqual([mid.y, mid.y + left[0].h]);
  const out = links.filter((l) => l.out);
  expect(out.map((l) => l.y1)).toEqual(right.map((n) => n.y));
  expect(out.reduce((t, l) => t + l.w, 0)).toBeCloseTo(mid.h, 9);
});
