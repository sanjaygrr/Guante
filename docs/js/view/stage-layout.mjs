// Where each part of the stage goes. No drawing here, so it can be tested without a screen.

// The song lasts one night in the desert: sunset, dusk, midnight, the hour before dawn, sunrise.
export const HOURS = [
  { bar: '#ff7a3d', top: '#33205f', low: '#f0703c', far: '#7b3f66', near: '#4a2550', edge: '#ffb45c', ground: '#5b2b3f', stars: .1 },
  { bar: '#d4589b', top: '#141245', low: '#7d3a83', far: '#46306f', near: '#2b2055', edge: '#ff7fb0', ground: '#33204d', stars: .55 },
  { bar: '#4a86ff', top: '#050a22', low: '#16336f', far: '#25407a', near: '#152554', edge: '#6fb4ff', ground: '#141c40', stars: 1 },
  { bar: '#2fb8b0', top: '#08183a', low: '#1f6a86', far: '#2b5f80', near: '#173e5e', edge: '#7af0dc', ground: '#17304c', stars: .7 },
  { bar: '#ffc83d', top: '#28559c', low: '#f6a765', far: '#93658a', near: '#5f3b64', edge: '#ffe28a', ground: '#7a4348', stars: .08 },
];
export const ROAD = { pitch: 1.6, length: 15, near: 1.35 };

// Each hour melts into the next: two neighbors and how far between them.
export function hourAt(time, duration) {
  const at = duration > 0 ? Math.max(0, Math.min(1, time / duration)) * (HOURS.length - 1) : 0, from = Math.min(HOURS.length - 2, Math.floor(at));
  return { from, to: from + 1, mix: at - from };
}
// Where the sun and the moon are, from 0 to 1 across the sky; `up` below zero is behind the mountains.
export function skyBody(progress) {
  if (progress < .14) return { name: 'sun', across: .13, up: .5 - progress * 5 };
  if (progress > .86) return { name: 'sun', across: .87, up: (progress - .9) * 6 };
  const at = (progress - .14) / .72; return { name: 'moon', across: .06 + at * .88, up: Math.sin(at * Math.PI) * 1.15 - .2 };
}
// Notes stay in sight as long as the original highway kept them: 30 units at the chosen speed.
export const roadSpeed = speed => speed * ROAD.length / 30;

// Pixels, origin at the top left. `top` is where the numbers on screen end.
export function stageLayout({ width, height, top = 0, hands = 1, blocked = false }) {
  if (width / height < 1.15) {
    let band = hands ? Math.min(330, Math.max(170, height * .33)) : height * .1;
    let count = hands;
    if (hands && height - top - band < 250) { count = 0; band = height * .1; }
    const size = Math.min(band * .335, width / (count === 2 ? 5.1 : 3));
    return {
      wide: false, band,
      road: { x: 0, y: top, w: width, h: height - top - band },
      hands: Array.from({ length: count }, (_, i) => ({ x: width * (count === 2 ? .27 + .46 * i : .5), y: height - band * .22, size })),
    };
  }
  const column = Math.min(width * .27, 400), band = height * .2;
  // A video in the lower left corner leaves only the right column for the hands.
  const size = Math.min(column / (blocked && hands === 2 ? 4.4 : 2.5), height * .21, (height - top) / 2.95);
  const right = width - column / 2, places = hands === 2 ? (blocked ? [right - column * .24, right + column * .24] : [column / 2, right]) : [right];
  return {
    wide: true, band,
    road: { x: column, y: height * .03, w: width - column * 2, h: height * .93 },
    hands: hands ? places.map(x => ({ x, y: height - size * .75, size })) : [],
  };
}
