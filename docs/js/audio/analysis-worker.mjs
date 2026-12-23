import { detectOnsets } from '../core/onset.mjs';
self.onmessage = ({ data: { samples, sampleRate } }) => {
  try {
    const onsets = detectOnsets(samples, sampleRate, progress => self.postMessage({ progress }));
    self.postMessage({ onsets });
  } catch (error) { self.postMessage({ error: error.message }); }
};
