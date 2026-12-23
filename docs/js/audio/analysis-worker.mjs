import { detectOnsets, OnsetStream } from '../core/onset.mjs';
let stream, segment = -1, factor = 1;
const flush = () => { if (stream) self.postMessage({ segment, onsets: stream.finish() }); };
self.onmessage = ({ data }) => {
  try {
    const { samples, sampleRate } = data;
    if (data.type === 'start') {
      // Same working rate as local files (about 22 kHz), so thresholds mean the same.
      flush(); factor = Math.max(1, Math.round(sampleRate / 23000)); stream = new OnsetStream(sampleRate / factor); segment = data.segment;
    } else if (data.type === 'chunk') {
      const low = new Float32Array(samples.length / factor);
      for (let i = 0; i < low.length; i++) { let sum = 0; for (let j = 0; j < factor; j++) sum += samples[i * factor + j]; low[i] = sum / factor; }
      const onsets = stream.push(low); if (onsets.length) self.postMessage({ segment, onsets });
    } else if (data.type === 'finish') { flush(); self.postMessage({ done: true }); }
    else self.postMessage({ onsets: detectOnsets(samples, sampleRate, progress => self.postMessage({ progress })) });
  } catch (error) { self.postMessage({ error: error.message }); }
};
