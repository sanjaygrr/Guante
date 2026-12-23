// Channels 0..7, as a player facing the screen:
// left pinky, left ring, left middle, left index, right index, right middle, right ring, right pinky.
const FINGER_BY_CHANNEL = ['pinky', 'ring', 'middle', 'index', 'index', 'middle', 'ring', 'pinky'];

// Told apart with any common kind of color blindness, and all readable under black text.
export const FINGER_COLOR = { index: '#FF5A36', middle: '#FFC533', ring: '#35C48D', pinky: '#5AA9FF' };

export const DEFAULT_SETUP = {
  channels: [false, false, false, false, true, true, true, true],
  anyFinger: false,
  longNotes: true,
  reach: 0.28,
};

export const PRESETS = {
  oneFinger: [false, false, false, false, true, false, false, false],
  twoFingers: [false, false, false, false, true, true, false, false],
  oneHand: [false, false, false, false, true, true, true, true],
  twoHands: [true, true, true, true, true, true, true, true],
};

// Space is tap tempo, so one lane uses F.
export const LANE_KEYS = [
  [],
  ['KeyF'],
  ['KeyF', 'KeyJ'],
  ['KeyF', 'KeyJ', 'KeyK'],
  ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  ['KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'],
  ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'],
  ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
];

export const KEY_LABEL = {
  KeyA: 'A', KeyS: 'S', KeyD: 'D', KeyF: 'F', KeyJ: 'J', KeyK: 'K', KeyL: 'L', Semicolon: ';',
};

export function activeChannels(channels) {
  const ids = [];
  channels.forEach((on, id) => { if (on) ids.push(id); });
  return ids;
}

export function requiredHands(channels) {
  const left = channels.slice(0, 4).some(Boolean);
  const right = channels.slice(4).some(Boolean);
  return left && right ? 2 : 1;
}

export function channelInfo(id) {
  return { id, hand: id < 4 ? 'left' : 'right', finger: FINGER_BY_CHANNEL[id] };
}

// The label is the player's real hand: checked on photos of known hands, both as taken and
// flipped, with the raw camera frame this game sends. Only the picture on screen is mirrored.
export function assignHands(hands) {
  const sides = hands.map(hand => String(hand.label).toLowerCase() === 'left' ? 'left' : 'right');
  if (hands.length === 2 && sides[0] === sides[1]) {
    const firstIsLeft = hands[0].x >= hands[1].x;
    sides[0] = firstIsLeft ? 'left' : 'right';
    sides[1] = firstIsLeft ? 'right' : 'left';
  }
  return sides;
}

// Whether the palm faces the camera, from the turn wrist -> index -> pinky in the raw frame.
export function palmVisible(points, side) {
  const [wrist, index, pinky] = [points[0], points[5], points[17]];
  const turn = (index.x - wrist.x) * (pinky.y - wrist.y) - (index.y - wrist.y) * (pinky.x - wrist.x);
  return side === 'left' ? turn > 0 : turn < 0;
}

// One configured hand accepts whichever physical hand is in frame.
export function logicalSide(channels, detectedSide) {
  const left = channels.slice(0, 4).some(Boolean);
  const right = channels.slice(4).some(Boolean);
  if (left && right) return detectedSide === 'left' ? 'left' : 'right';
  return left ? 'left' : 'right';
}

export function fingerMask(channels, side) {
  return [0, 1, 2, 3].map(finger => Boolean(channels[side === 'left' ? 3 - finger : 4 + finger]));
}

export function laneForFinger(channels, side, finger) {
  const id = side === 'left' ? 3 - finger : 4 + finger;
  if (!channels[id]) return -1;
  let lane = 0;
  for (let i = 0; i < id; i++) if (channels[i]) lane++;
  return lane;
}

export function validateSetup(raw) {
  const setup = {
    channels: DEFAULT_SETUP.channels.slice(),
    anyFinger: false,
    longNotes: true,
    reach: 0.28,
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return setup;
  if (Array.isArray(raw.channels) && raw.channels.length === 8 && raw.channels.every(value => typeof value === 'boolean') && raw.channels.some(Boolean)) {
    setup.channels = raw.channels.slice();
  }
  if (typeof raw.anyFinger === 'boolean') setup.anyFinger = raw.anyFinger;
  if (typeof raw.longNotes === 'boolean') setup.longNotes = raw.longNotes;
  if (Number.isFinite(raw.reach)) setup.reach = Math.min(0.90, Math.max(0.18, raw.reach));
  return setup;
}
