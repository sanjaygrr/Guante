export const SONG = { title: 'Nerve / 01', artist: 'GUANTE ORIGINAL', bpm: 120, duration: 72 };
let rendered;
const hz = midi => 440 * 2 ** ((midi - 69) / 12);

// The track ships as a file: rendering it takes a computer 8 seconds, and a phone far longer.
// The code below is the score it came from, and the fallback if the file cannot be read.
export function synthesize() {
  return rendered ||= recorded().catch(render).catch(error => { rendered = null; throw error; });
}

const FIRST_SOUND = .0071;
async function recorded() {
  const response = await fetch(new URL('../../audio/nerve-01.m4a', import.meta.url));
  if (!response.ok) throw new Error('song');
  const ctx = new OfflineAudioContext(2, 44100, 44100), buffer = await ctx.decodeAudioData(await response.arrayBuffer());
  // Some browsers keep the silence that AAC adds at the start, which would shift every note.
  const extra = Math.round((buffer.getChannelData(0).findIndex(x => Math.abs(x) > .1) / buffer.sampleRate - FIRST_SOUND) * buffer.sampleRate);
  if (extra < buffer.sampleRate * .008) return buffer;
  const trimmed = ctx.createBuffer(2, buffer.length - extra, buffer.sampleRate);
  for (let c = 0; c < 2; c++) trimmed.copyToChannel(buffer.getChannelData(c).subarray(extra), c);
  return trimmed;
}

async function render() {
  const ctx = new OfflineAudioContext(2, 44100 * SONG.duration, 44100);
  const master = ctx.createGain(); master.gain.value = .62;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14; compressor.knee.value = 12; compressor.ratio.value = 4;
  master.connect(compressor).connect(ctx.destination);
  const delay = ctx.createDelay(1); delay.delayTime.value = .375;
  const echo = ctx.createGain(); echo.gain.value = .23;
  const feedback = ctx.createGain(); feedback.gain.value = .28;
  delay.connect(echo).connect(master); delay.connect(feedback).connect(delay);
  const noise = ctx.createBuffer(1, 44100, 44100);
  let seed = 2847;
  const ns = noise.getChannelData(0);
  for (let i = 0; i < ns.length; i++) { seed = (seed * 16807) % 2147483647; ns[i] = seed / 1073741824 - 1; }

  function tone(time, midi, length, volume, type = 'sine', cutoff = 1500, pan = 0, send = false) {
    const osc = ctx.createOscillator(), amp = ctx.createGain(), filter = ctx.createBiquadFilter(), stereo = ctx.createStereoPanner();
    osc.type = type; osc.frequency.value = hz(midi);
    filter.type = 'lowpass'; filter.frequency.setValueAtTime(cutoff, time); filter.frequency.exponentialRampToValueAtTime(Math.max(100, cutoff * .25), time + length);
    amp.gain.setValueAtTime(0, time); amp.gain.linearRampToValueAtTime(volume, time + .008); amp.gain.exponentialRampToValueAtTime(.0001, time + length);
    stereo.pan.value = pan; osc.connect(filter).connect(amp).connect(stereo).connect(master);
    if (send) stereo.connect(delay);
    osc.start(time); osc.stop(time + length + .01);
  }
  function percussion(time, length, volume, frequency, type) {
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), amp = ctx.createGain();
    src.buffer = noise; filter.type = type; filter.frequency.value = frequency; filter.Q.value = .7;
    amp.gain.setValueAtTime(volume, time); amp.gain.exponentialRampToValueAtTime(.0001, time + length);
    src.connect(filter).connect(amp).connect(master); src.start(time); src.stop(time + length);
  }
  function kick(time, volume) {
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.frequency.setValueAtTime(145, time); osc.frequency.exponentialRampToValueAtTime(43, time + .13);
    amp.gain.setValueAtTime(volume, time); amp.gain.exponentialRampToValueAtTime(.0001, time + .32);
    osc.connect(amp).connect(master); osc.start(time); osc.stop(time + .33);
  }
  const roots = [38, 34, 41, 36]; // Original D-minor progression, 36 bars.
  const arp = [12, 19, 24, 15, 22, 19, 15, 24];
  for (let bar = 0; bar < 36; bar++) {
    const start = bar * 2, root = roots[Math.floor(bar / 2) % 4];
    const breakdown = bar >= 16 && bar < 20;
    const outro = bar >= 34;
    const energy = outro ? .55 : 1;
    // Slow, wide chord bed, with restrained harmonics under a dry rhythm section.
    [0, 7, 12, 15].forEach((n, i) => tone(start, root + n + 12, 1.95, .035 * energy, 'triangle', 1900, (i - 1.5) * .45));
    for (let beat = 0; beat < 4; beat++) {
      const at = start + beat * .5;
      if (!breakdown && (bar > 1 || beat === 0)) kick(at, .67 * energy);
      if (!breakdown && bar > 1 && beat % 2 === 1) {
        percussion(at, .16, .23 * energy, 1500, 'highpass'); tone(at, 50, .13, .12, 'triangle');
      }
      if (bar > 1) {
        tone(at + (beat % 2 ? .25 : 0), root, .24, .22 * energy, 'sawtooth', breakdown ? 250 : 650);
        if (beat === 3 && bar % 4 === 3) tone(at + .375, root + 12, .12, .15, 'sawtooth', 900);
      }
      if (!breakdown) {
        percussion(at + .25, .06, .10 * energy, 6500, 'highpass');
        if (bar >= 8 && !outro) percussion(at, .035, .045, 8000, 'highpass');
      }
    }
    for (let step = 0; step < 8; step++) {
      if (bar < 2 && step % 2 || outro && step % 2) continue;
      const pitch = root + arp[(step + Math.floor(bar / 4) * 2) % 8];
      tone(start + step * .25, pitch, breakdown ? .7 : .20, .075 * energy, 'triangle', 3200, step % 2 ? .35 : -.35, true);
    }
    if (bar % 8 === 7 && !outro) for (let k = 0; k < 4; k++) percussion(start + 1.5 + k * .125, .06, .07 + k * .02, 2100, 'bandpass');
  }
  master.gain.setValueAtTime(.62, 69.5); master.gain.linearRampToValueAtTime(0, 72);
  return ctx.startRendering();
}
