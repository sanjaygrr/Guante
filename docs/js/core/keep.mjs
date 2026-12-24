export const PREFIX = 'yema:';
const OURS = /^(people|people:backup|setup|offsets|language|camera|chart:.+)$/;
const parse = text => { try { return JSON.parse(text); } catch { return null; } };

// The game had another name. What it saved then moves to the new keys, so nobody loses
// their progress. Other pages share the same storage: only data with our shape is touched.
export function adopt(storage) {
  try {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    const old = new Set(keys.map(key => key.split(':', 1)[0] + ':').filter(prefix => prefix !== PREFIX && (
      parse(storage.getItem(`${prefix}setup`))?.channels?.length === 8 || (parse(storage.getItem(`${prefix}people`))?.v === 1 && Array.isArray(parse(storage.getItem(`${prefix}people`)).people)))));
    for (const prefix of old) for (const key of keys) {
      if (!key.startsWith(prefix) || !OURS.test(key.slice(prefix.length))) continue;
      const next = PREFIX + key.slice(prefix.length);
      if (storage.getItem(next) === null) storage.setItem(next, storage.getItem(key));
      storage.removeItem(key);
    }
  } catch { /* No storage, or it is full: the old data stays where it was. */ }
}
