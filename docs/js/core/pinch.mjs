const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

export function pinchDistances(points) {
  if (!points || points.length !== 21) return null;
  const size = (distance(points[0], points[9]) + distance(points[5], points[17])) / 2;
  if (size < .01) return null;
  return [8, 12, 16, 20].map(i => distance(points[4], points[i]) / size);
}

export class Pinch {
  constructor(on = .28, off = .43) {
    if (on >= off) throw new Error('Pinch on threshold must be below off');
    this.on = on;
    this.off = off;
    this.active = -1;
  }
  update(distances) {
    const events = [];
    if (!distances) {
      if (this.active !== -1) events.push({ lane: this.active, down: false });
      this.active = -1;
      return events;
    }
    // A latched finger must release before another can fire. No jitter retriggers.
    if (this.active !== -1 && distances[this.active] >= this.off) {
      events.push({ lane: this.active, down: false });
      this.active = -1;
    }
    if (this.active === -1) {
      const closest = distances.indexOf(Math.min(...distances));
      if (distances[closest] < this.on) {
        this.active = closest;
        events.push({ lane: closest, down: true });
      }
    }
    return events;
  }
}
