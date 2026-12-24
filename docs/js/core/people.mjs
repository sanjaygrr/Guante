import { PREFIX } from './keep.mjs';

const KEY = `${PREFIX}people`;
const MAX_SESSIONS = 500;
export const STARS_PER_LEVEL = 10;

const clean = (value, most = 40) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, most);
const number = value => Math.max(0, Number(value) || 0);
const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const starsFor = (hit, total) => !hit || !total ? 0 : hit / total >= .85 ? 3 : hit / total >= .55 ? 2 : 1;

function validExercise(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Array.isArray(raw.channels) || raw.channels.length !== 8 || !raw.channels.some(Boolean)) return null;
  if (!['hand', 'touch', 'keyboard'].includes(raw.input) || !['calm', 'drift', 'pulse', 'surge'].includes(raw.difficulty) || !['builtin', 'youtube', 'local'].includes(raw.source)) return null;
  return { input: raw.input, difficulty: raw.difficulty, source: raw.source, channels: raw.channels.map(Boolean), song: clean(raw.song, 80), video: /^[\w-]{11}$/.test(raw.video) ? raw.video : '' };
}
function validSession(raw) {
  if (!raw || typeof raw !== 'object' || !Number.isFinite(Date.parse(raw.date))) return null;
  const total = number(raw.total), hit = Math.min(total, number(raw.hit));
  return {
    date: new Date(raw.date).toISOString(), seconds: Math.round(number(raw.seconds)), exercise: validExercise(raw.exercise), hit, total, stars: starsFor(hit, total),
    fingers: (Array.isArray(raw.fingers) ? raw.fingers : []).slice(0, 8).map(f => ({ channel: number(f?.channel), hits: number(f?.hits), total: number(f?.total), error: Number.isFinite(f?.error) ? Math.round(f.error) : null })),
  };
}
const validFit = fit => fit && fit.on > 0 && fit.off > fit.on && fit.off < 5 ? { on: fit.on, off: fit.off } : null;
// Version 1 was measured with left and right crossed: measure those again.
const validFits = raw => ({ v: 2, ...Object.fromEntries(['left', 'right'].map(side => [side, [0, 1, 2, 3].map(f => raw?.v === 2 ? validFit(raw[side]?.[f]) : null)])) });

export function validate(raw) {
  const people = raw?.v === 1 && Array.isArray(raw.people) ? raw.people : [];
  return { v: 1, people: people.filter(p => p && clean(p.name)).map(p => ({
    id: clean(p.id) || newId(), name: clean(p.name),
    sessions: (Array.isArray(p.sessions) ? p.sessions : []).map(validSession).filter(Boolean).slice(-MAX_SESSIONS),
    fits: validFits(p.fits), last: validExercise(p.last),
  })) };
}
export function load(storage = globalThis.localStorage) {
  let text = null;
  try {
    text = storage.getItem(KEY); if (!text) return validate(null);
    const raw = JSON.parse(text);
    if (raw?.v !== 1 || !Array.isArray(raw.people)) throw new Error('shape');
    return validate(raw);
  } catch { try { if (text) storage.setItem(`${KEY}:backup`, text); } catch { /* Storage is closed: play on without it. */ } return validate(null); }
}
export function save(data, storage = globalThis.localStorage) { try { storage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; } }

const change = (data, id, edit) => ({ v: 1, people: data.people.map(p => p.id === id ? { ...p, ...edit(p) } : p) });
export function add(data, name) {
  if (!clean(name)) throw new Error('name');
  return { v: 1, people: [...data.people, { id: newId(), name: clean(name), sessions: [], fits: validFits(null), last: null }] };
}
export const remove = (data, id) => ({ v: 1, people: data.people.filter(p => p.id !== id) });
export const setLast = (data, id, exercise) => change(data, id, p => ({ last: validExercise(exercise) || p.last }));
export const setFits = (data, id, fits) => change(data, id, () => ({ fits: validFits({ ...fits, v: 2 }) }));
export const addSession = (data, id, session) => change(data, id, p => { const valid = validSession(session); return { sessions: valid ? [...p.sessions, valid].slice(-MAX_SESSIONS) : p.sessions }; });

export function stats(person) {
  const sessions = person?.sessions || [], stars = sessions.reduce((s, x) => s + x.stars, 0);
  return { sessions: sessions.length, stars, level: 1 + Math.floor(stars / STARS_PER_LEVEL), toNext: STARS_PER_LEVEL - stars % STARS_PER_LEVEL, seconds: sessions.reduce((s, x) => s + x.seconds, 0) };
}
const sameKey = e => e && [e.input, e.difficulty, e.source, e.video, e.source === 'local' ? e.song : '', e.channels.map(Number).join('')].join('|');
export const previousLike = (person, exercise) => person?.sessions.findLast(s => sameKey(s.exercise) === sameKey(exercise)) || null;

// Semicolons and a BOM: what Excel in Spanish opens without asking.
export function csv(rows) {
  const cell = value => { let text = String(value ?? ''); if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; return `"${text.replaceAll('"', '""')}"`; };
  return '\uFEFF' + rows.map(row => row.map(cell).join(';')).join('\r\n');
}
