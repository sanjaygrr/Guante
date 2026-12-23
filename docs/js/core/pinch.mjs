import { median } from './tempo.mjs';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

export function pinchDistances(points) {
  if (!points || points.length !== 21) return null;
  const size = (distance(points[0], points[9]) + distance(points[5], points[17])) / 2;
  if (size < .01) return null;
  return [8, 12, 16, 20].map(i => distance(points[4], points[i]) / size);
}

// Personal reach: closed + 35% of the open-to-closed gap, when the hand actually moves.
// Release sits inside that same gap, so a small movement can always let go.
export function fitThreshold(open, closed) {
  if (!Number.isFinite(open) || !Number.isFinite(closed)) return null;
  const span = open - closed;
  if (!(span > 0.12)) return null;
  const on = Math.max(0.18, closed + 0.35 * span);
  return { on, off: Math.max(on + 0.03, Math.min(on + 0.15, closed + 0.7 * span)) };
}

// rows: [{ t, ratios }] of one hand. The first two seconds are the open hand. Later, a frame
// only counts for the finger that closed the most, so a finger that just follows is not fitted.
export function measureReach(rows, mask = [true, true, true, true]) {
  const open = [0, 1, 2, 3].map(f => {
    const values = rows.filter(row => row.t < 2).map(row => row.ratios[f]);
    return values.length >= 5 ? median(values) : null;
  });
  const closed = [[], [], [], []];
  for (const { t, ratios } of rows) {
    if (t < 2) continue;
    let nearest = -1;
    for (let f = 0; f < 4; f++) {
      if (mask[f] && open[f] !== null && (nearest < 0 || ratios[f] / open[f] < ratios[nearest] / open[nearest])) nearest = f;
    }
    if (nearest >= 0) closed[nearest].push(ratios[nearest]);
  }
  // Fifth lowest: about a fifth of a second really spent there, not one noisy frame.
  return closed.map((values, f) => values.length >= 5 ? fitThreshold(open[f], values.sort((x, y) => x - y)[4]) : null);
}

export class Pinch {
  constructor(on = .28, off = on + .15) {
    if (on >= off) throw new Error('Pinch on threshold must be below off');
    this.limits = Array.from({ length: 4 }, () => ({ on, off }));
    this.active = -1;
  }
  update(distances, mask) {
    const events = [];
    const enabled = mask || [true, true, true, true];
    if (!distances) {
      if (this.active !== -1) events.push({ lane: this.active, down: false });
      this.active = -1;
      return events;
    }
    // A latched finger must release before another can fire. Inactive fingers never count.
    if (this.active !== -1 && (!enabled[this.active] || distances[this.active] >= this.limits[this.active].off)) {
      events.push({ lane: this.active, down: false });
      this.active = -1;
    }
    if (this.active === -1) {
      let closest = -1;
      let best = Infinity;
      for (let i = 0; i < distances.length; i++) {
        // Relative to each finger's own limit: a finger with a short reach must not lose to its neighbor.
        const depth = distances[i] / this.limits[i].on;
        if (!enabled[i] || !(depth < 1) || !(depth < best)) continue;
        closest = i;
        best = depth;
      }
      if (closest !== -1) {
        this.active = closest;
        events.push({ lane: closest, down: true });
      }
    }
    return events;
  }
}
