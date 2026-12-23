import { MediaClock } from '../core/clock.mjs';

let api;
function loadAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  return api ||= new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { api = null; reject(new Error('YT_NETWORK')); }, 20000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timeout); resolve(window.YT); };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => { clearTimeout(timeout); api = null; script.remove(); reject(new Error('YT_NETWORK')); };
    document.head.append(script);
  });
}

export class YouTubeTransport {
  constructor(id, notify) {
    this.id = id; this.notify = notify; this.clock = new MediaClock(); this.kind = 'youtube';
    this.playing = false; this.duration = 0; this.rate = 1; this.lastRaw = 0; this.lastAdvance = performance.now();
    this.manualGate = false; this.stable = 0; this.destroyed = false;
  }
  async mount(element) {
    const YT = await loadAPI();
    if (this.destroyed) return;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('YT_NETWORK')), 20000);
      this.player = new YT.Player(element, {
        width: '100%', height: '220', videoId: this.id,
        playerVars: { playsinline: 1, controls: 1, origin: location.origin, rel: 0 },
        events: {
          onReady: () => { clearTimeout(timer); this.player.getIframe().title = 'YouTube song player'; resolve(); },
          onStateChange: e => this.stateChange(e.data),
          onError: e => { clearTimeout(timer); const code = [101, 150].includes(e.data) ? 'YT_EMBED' : e.data === 100 ? 'YT_MISSING' : e.data === 153 ? 'YT_REFERER' : 'YT_ERROR'; this.pause(); this.notify('error', code); reject(new Error(code)); },
          onAutoplayBlocked: () => this.notify('blocked', 'YT_BLOCKED'),
          onPlaybackRateChange: () => this.sample(),
        },
      });
    });
    this.interval = setInterval(() => this.sample(), 150);
  }
  get time() { return this.clock.read(performance.now()); }
  stateChange(state) {
    this.state = state;
    if (state !== 1) { this.playing = false; this.clock.freeze(performance.now()); }
    if (state === 1) { this.lastAdvance = performance.now(); this.stable = 0; }
    this.notify('state', state);
    this.sample();
  }
  sample() {
    if (!this.player?.getCurrentTime || this.destroyed) return;
    const now = performance.now(), raw = this.player.getCurrentTime() || 0;
    const duration = this.player.getDuration() || 0;
    const id = this.player.getVideoData?.().video_id;
    if (duration > 0 && (!id || id === this.id)) this.duration = duration;
    const rate = this.rate = this.player.getPlaybackRate() || 1;
    const advanced = raw > this.lastRaw + .015;
    if (advanced) { this.lastAdvance = now; this.stable++; }
    const stalled = now - this.lastAdvance > 650;
    const wrongVideo = Boolean(id && id !== this.id);
    const active = this.state === 1 && !stalled && !wrongVideo && !this.manualGate && this.stable >= 2;
    const sample = this.clock.sample(raw, now, active, rate);
    if (sample.seek && !this.manualGate) {
      this.stable = 0; this.notify('seek', raw);
    }
    if (this.playing !== active) this.notify('gate', active ? 'ready' : 'waiting');
    this.playing = active;
    this.lastRaw = raw;
    if (this.duration > 720) { this.pause(); this.notify('error', 'SONG_LENGTH'); }
  }
  async play() { this.player?.playVideo(); }
  pause() { this.playing = false; this.clock.freeze(performance.now()); this.player?.pauseVideo?.(); }
  seek(time) {
    this.clock.reset(time, performance.now()); this.lastRaw = time; this.stable = 0;
    this.player?.seekTo(time, true);
  }
  // The official API has no reliable ad event. An explicit ad gate covers that gap.
  adGate(active) {
    this.manualGate = active; this.playing = false; this.clock.freeze(performance.now()); this.stable = 0;
    if (!active) { const time = this.player.getCurrentTime(); this.clock.reset(time, performance.now()); this.notify('seek', time); }
  }
  get level() { return (this.player?.getVolume?.() ?? 100) / 100; }
  unmute() { this.player?.unMute?.(); }
  volume(value) { this.player?.setVolume(value * 100); }
  destroy() { this.destroyed = true; clearInterval(this.interval); this.player?.destroy(); }
}
