const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export function videoId(input) {
  if (VIDEO_ID.test(input)) return input;
  try {
    const u = new URL(input);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    let id;
    if (u.hostname === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(u.hostname)) {
      id = u.searchParams.get('v') || (/^\/(?:embed|shorts|live)\/([^/]+)/.exec(u.pathname)?.[1]);
    }
    return VIDEO_ID.test(id || '') ? id : null;
  } catch { return null; }
}

export function validateChart(value) {
  if (!value || value.v !== 1 || !VIDEO_ID.test(value.id) || !['grid', 'record'].includes(value.mode)) throw new Error('Invalid chart');
  if (!(value.duration > 0 && value.duration <= 720)) throw new Error('Song length must be under 12 minutes');
  if (value.mode === 'grid') {
    if (!Number.isFinite(value.bpm) || value.bpm < 40 || value.bpm > 240 || !Number.isFinite(value.phase) || value.phase < 0 || value.phase > value.duration) throw new Error('Invalid beat grid');
  } else {
    if (value.auto !== undefined && typeof value.auto !== 'boolean') throw new Error('Invalid auto chart');
    if (value.bpm !== undefined && !(value.bpm >= 40 && value.bpm <= 240)) throw new Error('Invalid tempo');
    if (value.heard !== undefined && (!Number.isFinite(value.heard) || value.heard < 0 || value.heard > value.duration)) throw new Error('Invalid heard duration');
    if (!Array.isArray(value.notes) || value.notes.length > 10000) throw new Error('Invalid note count');
    if (value.power !== undefined && (!Array.isArray(value.power) || value.power.length !== value.notes.length || !value.power.every(p => Number.isInteger(p) && p >= 0 && p <= 99))) throw new Error('Invalid note strength');
    let last = -1;
    for (const n of value.notes) {
      if (!Array.isArray(n) || n.length !== 3 || !n.every(Number.isFinite) || n[0] < last || n[0] < 0 || n[0] > value.duration * 1000 || !Number.isInteger(n[1]) || n[1] < 0 || n[1] > 3 || n[2] < 0 || n[2] > 30000 || n[0] + n[2] > value.duration * 1000 + 1) throw new Error('Invalid note');
      last = n[0];
    }
  }
  return value;
}

export function encodeChart(chart) {
  const text = JSON.stringify(validateChart(chart));
  if (text.length > 180000) throw new Error('Chart too large to share');
  return '#chart=' + btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function decodeChart(hash) {
  if (!hash.startsWith('#chart=') || hash.length > 240000) throw new Error('Invalid chart link');
  try { return validateChart(JSON.parse(atob(hash.slice(7).replaceAll('-', '+').replaceAll('_', '/')))); }
  catch { throw new Error('Invalid chart link'); }
}

export function packNotes(notes) { return notes.map(n => [Math.round(n.time * 1000), n.lane, Math.round(n.duration * 1000)]); }
export function unpackNotes(notes) { return notes.map(n => ({ time: n[0] / 1000, lane: n[1], duration: n[2] / 1000 })); }
