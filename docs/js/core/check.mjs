import { median } from './tempo.mjs';
import { fitThreshold } from './pinch.mjs';

export const STUCK_AFTER = 12;
const HOLD = { show: .5, known: 1, open: 1.4 };

// The camera check, one hand at a time: show it, open it, then two touches per finger.
// It learns how far each finger really travels, so nobody has to close it all the way.
// plan: [{ side, fingers: [0..3], known }]. Time is in seconds.
export class ReachCheck {
  constructor(plan) { this.plan = plan.map(p => ({ ...p, fingers: p.fingers.slice() })); this.at = 0; this.fits = {}; this.begin('show'); }
  get hand() { return this.plan[this.at]; }
  get finger() { return this.step === 'touch' ? this.hand.fingers[this.index] : null; }
  begin(step) {
    this.step = step; this.since = null; this.progress = 0; this.stuck = false;
    if (step === 'open') this.rows = [];
    if (step === 'touch') { this.index = 0; this.startFinger(); }
  }
  startFinger() { this.count = 0; this.lows = []; this.low = Infinity; this.deepest = []; this.since = null; this.stuck = false; this.progress = 0; }
  feed(ratios, t) {
    if (this.step === 'done') return this;
    if (!ratios) {
      // A hand that leaves starts the timed steps again, but keeps the touches it made.
      if (this.step !== 'touch') { this.since = null; this.progress = 0; if (this.rows) this.rows = []; }
      this.low = Infinity; return this;
    }
    this.since ??= t;
    const elapsed = t - this.since;
    if (this.step === 'touch') this.touch(ratios[this.finger], elapsed);
    else {
      const need = this.step === 'open' ? HOLD.open : this.hand.known ? HOLD.known : HOLD.show;
      if (this.step === 'open') this.rows.push(ratios);
      this.progress = Math.min(1, elapsed / need);
      if (elapsed >= need && (this.step !== 'open' || this.rows.length >= 6)) {
        if (this.step === 'show') { if (this.hand.known) this.nextHand(); else this.begin('open'); }
        else { this.open = [0, 1, 2, 3].map(f => median(this.rows.map(row => row[f]))); this.fits[this.hand.side] = [null, null, null, null]; this.begin('touch'); }
      }
    }
    return this;
  }
  touch(ratio, elapsed) {
    const open = this.open[this.finger], needed = Math.max(.13, open * .16);
    this.deepest.push(ratio); this.low = Math.min(this.low, ratio);
    if (this.low < open - needed && ratio > this.low + (open - this.low) * .4) {
      this.lows.push(this.low); this.low = Infinity; this.count++; this.progress = this.count / 2;
      if (this.count >= 2) { this.accept(fitThreshold(open, Math.max(...this.lows))); return; }
    }
    this.stuck = elapsed > STUCK_AFTER;
  }
  // Fifth lowest: a distance the finger really held, not one noisy frame.
  get reachable() {
    if (this.step !== 'touch') return null;
    return fitThreshold(this.open[this.finger], this.deepest.slice().sort((a, b) => a - b)[Math.min(4, this.deepest.length - 1)]);
  }
  accept(fit) {
    this.fits[this.hand.side][this.finger] = fit;
    this.index++;
    if (this.index >= this.hand.fingers.length) this.nextHand(); else this.startFinger();
  }
  useReach() { const fit = this.reachable; if (fit) this.accept(fit); return Boolean(fit); }
  wait() { this.since = null; this.stuck = false; }
  skipFinger() {
    this.hand.fingers.splice(this.index, 1);
    if (this.index >= this.hand.fingers.length) this.nextHand(); else this.startFinger();
  }
  nextHand() { this.at++; if (this.at >= this.plan.length) { this.at = this.plan.length - 1; this.step = 'done'; this.progress = 1; } else this.begin('show'); }
}
