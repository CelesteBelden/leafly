import type { Part } from "./pack";

export type SankeyNode = Part & { y: number; h: number };
/** A band from one node to another: `y0` is its top at the start, `y1` at the end; `w` its thickness. */
export type SankeyLink = { from: string; to: string; value: number; y0: number; y1: number; w: number; out: boolean };

/**
 * A three-column Sankey: `sources` flow into one middle node, which flows out to `uses`.
 * Heights are in proportion to value, on one scale for every column, with `gap` between nodes;
 * each column is centred in `height`. The two sides should add up to the same total.
 */
export function layoutSankey(sources: Part[], uses: Part[], height: number, gap = 6) {
  const sum = (ps: Part[]) => ps.reduce((t, p) => t + p.value, 0);
  const total = Math.max(sum(sources), sum(uses));
  const k = Math.min(...[sources.length, uses.length].map((n) => (height - (n - 1) * gap) / total));
  const column = (ps: Part[]): SankeyNode[] => {
    let y = (height - sum(ps) * k - (ps.length - 1) * gap) / 2;
    return ps.map((p) => {
      const node = { ...p, y, h: p.value * k };
      y += node.h + gap;
      return node;
    });
  };
  const left = column(sources);
  const right = column(uses);
  const mid = { y: (height - total * k) / 2, h: total * k };
  const links: SankeyLink[] = [];
  let at = mid.y;
  for (const n of left) {
    links.push({ from: n.name, to: "", value: n.value, y0: n.y, y1: at, w: n.h, out: false });
    at += n.h;
  }
  at = mid.y;
  for (const n of right) {
    links.push({ from: "", to: n.name, value: n.value, y0: at, y1: n.y, w: n.h, out: true });
    at += n.h;
  }
  return { left, right, mid, links };
}
