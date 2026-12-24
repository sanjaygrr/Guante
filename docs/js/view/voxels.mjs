import * as THREE from 'three';

// Everything on the stage is made of little cubes. A model is a list of [x, y, z, color];
// only the faces that can be seen become geometry.
const SIDES = [
  [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]],
  [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
  [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]],
  [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]],
  [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
];
const noise = (x, y, z) => { const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return n - Math.floor(n); };

export function model(cells, { size = 1, center = [0, 0, 0], grain = .16 } = {}) {
  const [sx, sy, sz] = Array.isArray(size) ? size : [size, size, size];
  const filled = new Map(cells.map(cell => [`${cell[0]},${cell[1]},${cell[2]}`, cell]));
  const position = [], normal = [], tint = [], index = [], color = new THREE.Color();
  for (const [x, y, z, paint] of filled.values()) {
    const shade = 1 - grain * noise(x, y, z);
    color.set(paint);
    for (const [n, corners] of SIDES) {
      if (filled.has(`${x + n[0]},${y + n[1]},${z + n[2]}`)) continue;
      const first = position.length / 3;
      for (const c of corners) {
        position.push((x + c[0] - .5 - center[0]) * sx, (y + c[1] - .5 - center[1]) * sy, (z + c[2] - .5 - center[2]) * sz);
        normal.push(...n); tint.push(color.r * shade, color.g * shade, color.b * shade);
      }
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geometry.setIndex(index);
  return geometry;
}
// Every finger has its own shape as well as its color: circle, square, diamond and cross.
const SHAPE = [
  (x, z) => Math.hypot(x, z),
  (x, z) => Math.max(Math.abs(x), Math.abs(z)) * 1.1,
  (x, z) => (Math.abs(x) + Math.abs(z)) * .84,
  (x, z) => Math.max(Math.abs(x), Math.abs(z), Math.min(Math.abs(x), Math.abs(z)) * 2.2),
];
const plate = (finger, radius, y, paint, inner = -1) => {
  const cells = []; for (let x = -9; x <= 9; x++) for (let z = -9; z <= 9; z++) { const d = SHAPE[finger](x, z); if (d <= radius && d > inner) cells.push([x, y, z, paint]); } return cells;
};
const TOKEN = [.12, .13, .1];

// ---- Road ----
export const noteBody = finger => model([...plate(finger, 5.3, 0, '#ffffff'), ...plate(finger, 5.3, 1, '#ffffff'), ...plate(finger, 3.4, 2, '#ffffff')], { size: TOKEN, grain: .16 });
export const noteTrim = finger => model([...plate(finger, 6.3, -1, '#fff6e2'), ...plate(finger, 1.3, 3, '#fff6e2')], { size: TOKEN, grain: .06 });
export const goalRing = finger => model([...plate(finger, 6.4, 0, '#ffffff', 4.2), ...plate(finger, 6.4, 1, '#ffffff', 5)], { size: TOKEN, grain: .2 });
export const goalBase = finger => model(plate(finger, 7.4, -1, '#0f1330'), { size: TOKEN, grain: .1 });
// The edges are a woven band: steps of sand, clay and turquoise.
export function band(length) {
  const cells = [], paint = ['#fff1d6', '#e2593a', '#fff1d6', '#1fa79b', '#20204a'], steps = Math.round(length / .13);
  for (let z = 0; z < steps; z++) for (let x = 0; x < 3; x++) for (let y = 0; y < 2; y++) cells.push([x, y, z, paint[Math.floor((z + Math.abs(x - 1) * 2) / 3) % 5]]);
  return model(cells, { size: .13, center: [1, .5, 0], grain: .1 });
}
export function dottedLine(width) {
  const cells = [], n = Math.round(width / .15); for (let i = 0; i < n; i += 2) cells.push([i, 0, 0, '#ffffff']);
  return model(cells, { size: [.15, .04, .06], center: [n / 2 - .5, 0, 0], grain: 0 });
}

// ---- The desert ----
// Drawings by rows, given some thickness.
const PAINT = { h: '#c98a55', b: '#c07f4b', w: '#fbeedb', k: '#2a2030', f: '#6d5560', e: '#a56a3d', p: '#ff8fa8', d: '#e0566f', r: '#e8788f', o: '#e8743b', t: '#8f5733' };
const extrude = (rows, depth) => {
  const cells = [], wide = rows[0].length; rows.forEach((row, r) => [...row].forEach((c, x) => {
    if (c === '.') return; const y = rows.length - 1 - r, thin = c === 'e' || y < 3 ? 1 : depth;
    for (let z = 0; z < thin; z++) cells.push([x - Math.floor(wide / 2), y, z, PAINT[c]]);
  })); return model(cells, { center: [0, 0, 1], grain: .14 });
};
export const guanaco = () => extrude(['..e.e.........','..hhh.........','.fhkh.........','.ffhh.........','...hh.........','...hh.........','...hw.........','...hwbbbbbbb..','...hbbbbbbbbb.','...wbbbbbbbbbt','...wbbbbbbbww.','....wwwwwwww..','....b.b..b.b..','....b.b..b.b..','....k.k..k.k..'], 4);
export const flamingo = () => extrude(['..ppp......','.wpkpp.....','kk..pp.....','....pp.....','...pp......','..pp.......','..pp.......','..pppppp...','...pppppdd.','...ppppddd.','....ppp....','.....r.r...','.....r.r...','.....r.r...','....rr.rr..'], 3);
export const fox = () => extrude(['.o...o.......','.oo.oo.......','.ooooo.......','.okoko.......','.wwoww.......','..wkw....oo..','..ooo...oooo.','..owwoo.oooww','..owwoooooo..','..oowooooo...','..oo.oooo....','..kk.kkkk....'], 3);
export function cactus() {
  const cells = [], arm = (x0, y0, y1) => { for (let y = y0; y < y1; y++) for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) { if (Math.abs(x) + Math.abs(z) === 2 && y === y1 - 1) continue; cells.push([x0 + x, y, z, y === y1 - 1 && !x && !z ? '#ff7fb0' : (x + z) % 2 ? '#2f8a67' : '#3aa67a']); } };
  arm(0, 0, 25); arm(-6, 9, 19); arm(6, 12, 22); arm(-11, 13, 17);
  for (const [a, b, y] of [[-6, 0, 9], [0, 6, 12], [-11, -6, 13]]) for (let x = a; x <= b; x++) for (let u = 0; u < 2; u++) for (let z = -1; z <= 1; z++) cells.push([x, y + u, z, '#2f8a67']);
  return model(cells, { grain: .2 });
}
// A radio telescope, like the ones that listen to the sky from that desert.
export function dish() {
  const cells = [];
  for (let x = -10; x <= 10; x++) for (let y = -10; y <= 10; y++) { const d = Math.hypot(x, y); if (d <= 10.4) cells.push([x, y, Math.round(d * d / 26), d > 9.2 ? '#ffb45c' : (x + y + 40) % 5 ? '#eef1fb' : '#c9d0e8']); }
  for (let z = 1; z < 8; z++) cells.push([0, 0, z, '#59608a']); for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) cells.push([x, y, 8, '#e2593a']);
  return model(cells, { grain: .08 });
}
export function mast() {
  const cells = []; for (let y = 0; y < 14; y++) { const r = y < 3 ? 5 : y < 6 ? 3 : 2; for (let x = -r; x <= r; x++) for (let z = -2; z <= 1; z++) cells.push([x, y, z, y < 3 ? '#59608a' : '#aab2d2']); }
  return model(cells, { grain: .14 });
}
export function orb(moon) {
  const cells = []; for (let x = -6; x <= 6; x++) for (let y = -6; y <= 6; y++) if (Math.hypot(x, y) <= 6.3) { const pit = Math.hypot(x + 2, y - 2) < 1.6 || Math.hypot(x - 2.5, y + 2) < 1.3 || Math.hypot(x - 1.5, y - 3.8) < .9; cells.push([x, y, 0, moon ? pit ? '#b9c3e6' : '#f3f5ff' : y > 1 ? '#fff0a8' : y > -3 ? '#ffd45c' : '#ff9e4a']); }
  return model(cells, { grain: .03 });
}

// ---- Hand, in units of the palm: 1 is from the wrist to the middle knuckle ----
export const CUBE = .066;
const SKIN = ['#d79a78', '#cf8f6d', '#dea483'], CREASE = '#a9694c';
const skin = (x, y, z) => SKIN[Math.floor(noise(x, y, z) * 3)];
// One piece of a finger, from joint to joint along y. Its length is set again on every frame.
// The last piece is painted with the color of the finger.
export function bone(length, width, { tip = false, paint = null, size = CUBE } = {}) {
  const cells = [], tall = Math.max(2, Math.round(length / size)), r = width / 2, middle = (width - 1) / 2;
  for (let y = tip ? 0 : -1; y < tall + 1; y++) for (let x = 0; x < width; x++) for (let z = 0; z < width; z++) {
    const reach = Math.hypot(x - middle, z - middle);
    if (reach > r + .3 - (tip ? Math.max(0, y - tall + 2) * .55 : 0)) continue;
    // Paint does not end in a straight line.
    cells.push([x, y, z, paint && y >= (noise(x, 1, z) > .55 ? 1 : 0) ? paint : y === 0 ? CREASE : skin(x, y, z)]);
  }
  return model(cells, { size: [size, 1 / tall, size], center: [middle, -.5, middle], grain: .14 });
}
export function palm() {
  const cells = [];
  // Index side on the left, little finger on the right.
  for (let y = -1; y <= 15; y++) {
    const up = y / 15, left = -4.4 - Math.min(1, up * 2.2) * 1.4 - (y > 1 && y < 9 ? 1.2 : 0), right = 4 + up * 3.4;
    for (let x = -8; x <= 8; x++) for (let z = -2; z <= 1; z++) {
      if (x < left || x > right || (x > 3 && y > 15 - (x - 3) * .7) || (y > 14 && x < -4)) continue;
      const line = (y === Math.round(11 - Math.abs(x - 6) * .28) && x > -3) || (y === Math.round(8.4 + x * .3) && x < 4) || (x === Math.round(-1.2 - ((y - 4) ** 2) * .03) && y < 8);
      cells.push([x, y, z, (z === 1 || z === -2) && line ? CREASE : skin(x, y, z)]);
    }
  }
  return model(cells, { size: CUBE, center: [0, -.5, -.5], grain: .12 });
}
// The forearm, with a few woven bracelets.
export function forearm() {
  const cells = [], woven = { '-6': '#fff1d6', '-7': '#e2593a', '-8': '#e2593a', '-9': '#fff1d6', '-12': '#1fa79b', '-13': '#ffb45c', '-14': '#1fa79b' };
  for (let y = -36; y <= 0; y++) for (let x = -8; x <= 8; x++) for (let z = -5; z <= 5; z++) {
    const band = woven[y], wide = 4.6 + Math.min(1.6, -y * .05) + (band ? .9 : 0), d = Math.hypot(x / wide, z / (wide * .66)); if (d > 1 || (d <= .4 && y < 0)) continue;
    cells.push([x, y, z, band ? (y === -7 || y === -13) && (x + 16) % 3 === 0 ? '#20204a' : band : skin(x, y, z)]);
  }
  return model(cells, { size: CUBE, grain: .12 });
}
