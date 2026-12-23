import { DIFFICULTIES } from './chart.mjs';

export class Score {
  constructor(chart, difficulty = 'pulse', start = 0) {
    this.windows = DIFFICULTIES[difficulty];
    this.notes = chart.map((n, id) => ({ ...n, id, status: n.time < start ? 'skipped' : 'pending' }));
    this.combo = 0;
    this.bestCombo = 0;
    this.points = 0;
    this.events = [];
    this.held = new Map();
    this.cursor = 0;
  }
  get multiplier() { return Math.min(4, 1 + Math.floor(this.combo / 10)); }
  hit(lane, time) {
    const n = this.notes.find(n => n.lane === lane && n.status === 'pending' && Math.abs(time - n.time) <= this.windows.good);
    if (!n) return null;
    n.error = (time - n.time) * 1000;
    n.grade = Math.abs(time - n.time) <= this.windows.perfect + 1e-9 ? 'perfect' : 'good';
    if (n.duration > 0) {
      n.status = 'holding';
      this.held.set(lane, n);
      return { lane, time: n.time, kind: n.grade, error: n.error, holding: true };
    }
    return this.finish(n, n.grade);
  }
  finish(n, kind) {
    n.status = kind;
    this.held.delete(n.lane);
    if (kind === 'miss') this.combo = 0;
    else {
      this.points += (kind === 'perfect' ? 100 : 65) * this.multiplier;
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
    }
    const event = { lane: n.lane, time: n.time, kind, error: kind === 'miss' ? null : n.error, duration: n.duration };
    this.events.push(event);
    return event;
  }
  release(lane, time) {
    const n = this.held.get(lane);
    if (!n) return null;
    return this.finish(n, time >= n.time + n.duration - this.windows.good ? n.grade : 'miss');
  }
  update(time) {
    const events = [];
    for (const n of this.held.values()) if (time >= n.time + n.duration) events.push(this.finish(n, n.grade));
    while (this.cursor < this.notes.length && this.notes[this.cursor].time < time - this.windows.good) {
      const n = this.notes[this.cursor++];
      if (n.status === 'pending') events.push(this.finish(n, 'miss'));
    }
    return events;
  }
  summary() {
    const fingers = [0, 1, 2, 3].map(lane => {
      const events = this.events.filter(e => e.lane === lane);
      const hits = events.filter(e => e.kind !== 'miss');
      return {
        lane, total: events.length, hits: hits.length,
        perfect: events.filter(e => e.kind === 'perfect').length,
        accuracy: events.length ? hits.length / events.length * 100 : null,
        error: hits.length ? hits.reduce((s, e) => s + e.error, 0) / hits.length : null,
      };
    });
    const hits = this.events.filter(e => e.kind !== 'miss');
    return {
      points: this.points, combo: this.bestCombo, total: this.events.length,
      accuracy: this.events.length ? hits.length / this.events.length * 100 : 0,
      error: hits.length ? hits.reduce((s, e) => s + e.error, 0) / hits.length : null,
      fingers,
    };
  }
}
