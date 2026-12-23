import { channelInfo, FINGER_COLOR } from '../core/setup.mjs';
import { g } from './texts.mjs';
import { el } from './dom.mjs';

// The hand as its owner sees it in the camera mirror: a right hand has the thumb on the left.
const FINGERS = { index: [84, 112, 70, 34], middle: [108, 106, 106, 18], ring: [131, 110, 141, 30], pinky: [152, 122, 172, 62] };
const NS = 'http://www.w3.org/2000/svg';

export function handPicture(side, channels, onToggle) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 214'); svg.setAttribute('aria-hidden', 'true');
  const group = document.createElementNS(NS, 'g');
  if (side === 'left') group.setAttribute('transform', 'translate(200 0) scale(-1 1)');
  const shape = (name, attributes, parent = group) => { const node = document.createElementNS(NS, name); for (const key in attributes) node.setAttribute(key, attributes[key]); parent.append(node); return node; };
  shape('path', { class: 'hand-skin', d: 'M78 112 L156 118 Q166 122 162 146 L152 186 Q148 200 134 200 L98 200 Q84 200 78 188 L62 158 Z' });
  shape('line', { class: 'hand-thumb', x1: 74, y1: 164, x2: 28, y2: 118 });
  const ids = side === 'left' ? [0, 1, 2, 3] : [4, 5, 6, 7], buttons = el('div', { className: 'finger-buttons' });
  for (const id of ids) {
    const { finger } = channelInfo(id), [x1, y1, x2, y2] = FINGERS[finger];
    const line = shape('line', { class: `hand-finger${channels[id] ? ' on' : ''}`, x1, y1, x2, y2, style: `--finger:${FINGER_COLOR[finger]}` });
    line.addEventListener('click', () => onToggle(id));
    buttons.append(el('button', { type: 'button', className: 'finger-button', 'aria-pressed': String(channels[id]), 'aria-label': `${g(`${side}Hand`)}, ${g(finger)}`, style: { '--finger': FINGER_COLOR[finger] }, onclick: () => onToggle(id) }, g(finger)));
  }
  svg.append(group);
  return el('div', { className: 'hand-picture' }, svg, buttons);
}
