/** A circle: centre and radius. */
export type Circle = { x: number; y: number; r: number };

/**
 * Packs circles without overlap, largest first: each one touches two already placed, at the
 * spot nearest the middle, so the cluster stays round. Returns them in input order.
 */
export function packCircles(radii: number[]): Circle[] {
  const order = radii.map((_, i) => i).sort((a, b) => radii[b] - radii[a]);
  const placed: Circle[] = [];
  const out: Circle[] = new Array(radii.length);
  for (const i of order) {
    const r = radii[i];
    let c: Circle | null = null;
    if (placed.length === 0) c = { x: 0, y: 0, r };
    else if (placed.length === 1) c = { x: placed[0].r + r, y: 0, r };
    else {
      let nearest = Infinity;
      for (let a = 0; a < placed.length; a++) {
        for (let b = a + 1; b < placed.length; b++) {
          for (const p of touching(placed[a], placed[b], r)) {
            if (placed.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < q.r + r - 1e-9)) continue;
            const d = Math.hypot(p.x, p.y);
            if (d < nearest) [nearest, c] = [d, p];
          }
        }
      }
    }
    // Never expected, but a circle off to the right is better than a crash.
    c ??= { x: Math.max(...placed.map((q) => q.x + q.r)) + r, y: 0, r };
    placed.push(c);
    out[i] = c;
  }
  return out;
}

/** The (up to two) centres where a circle of radius `r` touches both `a` and `b`. */
function touching(a: Circle, b: Circle, r: number): Circle[] {
  const da = a.r + r;
  const db = b.r + r;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  if (d === 0 || d > da + db || d < Math.abs(da - db)) return [];
  const along = (da * da - db * db + d * d) / (2 * d);
  const across = Math.sqrt(Math.max(0, da * da - along * along));
  const mx = a.x + (dx * along) / d;
  const my = a.y + (dy * along) / d;
  return [
    { x: mx - (dy * across) / d, y: my + (dx * across) / d, r },
    { x: mx + (dy * across) / d, y: my - (dx * across) / d, r },
  ];
}

/** Scales and centres circles to fill a `width` × `height` box as far as they can. */
export function fitCircles(circles: Circle[], width: number, height: number): Circle[] {
  if (circles.length === 0) return [];
  const minX = Math.min(...circles.map((c) => c.x - c.r));
  const maxX = Math.max(...circles.map((c) => c.x + c.r));
  const minY = Math.min(...circles.map((c) => c.y - c.r));
  const maxY = Math.max(...circles.map((c) => c.y + c.r));
  const s = Math.min(width / (maxX - minX), height / (maxY - minY));
  const ox = width / 2 - (s * (minX + maxX)) / 2;
  const oy = height / 2 - (s * (minY + maxY)) / 2;
  return circles.map((c) => ({ x: ox + c.x * s, y: oy + c.y * s, r: c.r * s }));
}

/** A part of a whole, for the donut and bubble charts. */
export type Part = { name: string; value: number; href?: string };

/**
 * Keeps the `max - 1` largest parts with a value above zero, largest first, and folds the rest
 * into one "Other" part, so a chart never needs more marks (or colours) than it can show.
 */
export function largestParts(parts: Part[], max: number): Part[] {
  const sorted = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= max) return sorted;
  const rest = sorted.slice(max - 1);
  return [...sorted.slice(0, max - 1), { name: `Other (${rest.length})`, value: rest.reduce((t, p) => t + p.value, 0) }];
}
