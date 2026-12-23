// Bounded interpolation: a stalled player can never run the chart indefinitely.
export class MediaClock {
  constructor() { this.reset(0, 0); }
  reset(time, now) {
    this.anchor = time; this.at = now; this.running = false; this.rate = 1;
  }
  read(now) { return this.anchor + (this.running ? Math.min(.5, Math.max(0, (now - this.at) / 1000)) * this.rate : 0); }
  sample(time, now, playing, rate = 1) {
    const predicted = this.read(now);
    const delta = time - predicted;
    const seek = Math.abs(delta) > 1.0;
    this.anchor = seek || !playing || !this.running ? time : predicted + delta * .25;
    this.at = now; this.running = playing; this.rate = rate;
    return { seek, delta, time: this.anchor };
  }
  freeze(now) { this.anchor = this.read(now); this.at = now; this.running = false; }
}
