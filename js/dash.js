// Live TFT instrument + shift lights. Static art is pre-rendered per palette; a redraw is a handful of drawImage/fill calls,
// capped at 30 fps and skipped when nothing visible changed. About 130 px wide in play, so: few, bold elements.
import * as THREE from 'three';
import { clamp, lerp, damp } from './util.js';

const W = 768, H = 440, MAX = 14000, RED = 12800, X0 = 30, X1 = 690;
const FONT = '"Helvetica Neue","Arial",sans-serif', TAU = Math.PI * 2;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const PAL = {
  day: { bg: ['#e9eef1', '#c3ccd2'], ink: '#07090b', sub: '#3d4850', off: '#a3adb4', band: ['#0a3fae', '#0b62d6', '#0a86e6', '#0aa0ee'], gear: '#0650c8', red: '#e0120c', redOff: '#dc8f8a', thr: '#07993a', brk: '#e0120c', line: '#07090b' },
  dark: { bg: ['#0a1017', '#010203'], ink: '#f6fafc', sub: '#93a7b2', off: '#20282d', band: ['#0a4fc0', '#0f7fe0', '#1badea', '#4fdcf5'], gear: '#45d8f2', red: '#ff2a1c', redOff: '#7a1410', thr: '#25d366', brk: '#ff2a1c', line: '#f6fafc' },
};

// another bike: same layout, its own colours. Day tones are darkened and night tones lifted until they read against the panel
const hexOf = c => '#' + c.getHexString(), lum = c => .2126 * c.r + .7152 * c.g + .0722 * c.b;
const deep = (h, l) => { const c = new THREE.Color(h), y = lum(c); return y > l ? c.multiplyScalar(l / y) : c; }, lift = (h, l) => { const c = new THREE.Color(h), w = new THREE.Color(1, 1, 1); for (let i = 0; i < 12 && lum(c) < l; i++) c.lerp(w, .12); return c; };
function palettes(S) {
  if (S.pattern === 'stock') return PAL; const C = new THREE.Color(S.dash), hot = C.r > .8 && C.g < .3 && C.b < .3, red = hot ? '#ffffff' : null, k = (h, a) => hexOf(deep(h, a)), n = (h, a, m = 1) => hexOf(lift(h, a).multiplyScalar(m)), wash = (h, a) => hexOf(new THREE.Color(h).lerp(C, a));
  const p = {
    day: { ...PAL.day, bg: [wash('#e9eef1', .06), wash('#c3ccd2', .12)], band: [k(S.dash, .07), k(S.dash, .13), k(S.dash, .21), k(S.dash, .30)], gear: k(S.dash, .12) },
    dark: { ...PAL.dark, bg: [hexOf(C.clone().multiplyScalar(.022)), '#010203'], off: hexOf(new THREE.Color('#20282d').lerp(C, .035)), sub: wash('#93a7b2', .18), band: [n(S.dash, .02, .16), n(S.dash, .05, .38), n(S.dash, .15, .75), n(S.col.accent, .40)], gear: n(S.dash, .30), ...(red && { red, redOff: '#8d8d92', thr: '#ffb04a', brk: '#ff2a1c' }) },
  };
  p.day.gear2 = k(S.col.second, .19); p.dark.gear2 = n(S.col.second, .30);
  if (S.pattern === 'slash') Object.assign(p.day, { band: ['#8f3000', '#bb4000', '#e25300', '#ff6a00'], gear: '#d94c00', gear2: '#d94c00' });
  if (S.pattern === 'retro') { Object.assign(p.day, { bg: ['#1b1a17', '#1b1a17'], dial: ['#fbf3dc', '#e6d7b2'], ink: '#17130c', sub: '#5b4a2c', gear: '#0b4a2f', red: '#c22a12', hand: '#c22a12', hub: '#1c1a16' }); Object.assign(p.dark, { bg: ['#000000', '#000000'], dial: ['#1c1509', '#070502'], ink: '#ffdda0', sub: '#b78a48', gear: '#ffb347', red: '#ff4a22', hand: '#ff5a28', hub: '#3a2c14' }); }
  if (S.pattern === 'stealth') { p.dark.bg = ['#07060b', '#020203']; p.dark.off = '#25222f'; p.day = p.dark; } // black glass at any hour
  return p;
}

/* where the display sits and what shape it has in the special cockpits (bike.js builds the housing around it).
   spill: how much of its light falls on the cockpit; poly: outline in metres; two round clocks: cx, r; crop: the part of the canvas it shows; led: y, z, width of the shift lights */
export const FACE = {
  race: { pos: [0, 1.03, -.58], rot: -.75, spill: 1, led: [.0672, .0079, 1] },
  naked: { pos: [0, 1.064, -.548], rot: -.72, spill: .6, poly: [[-.086, -.034], [-.068, -.053], [.068, -.053], [.086, -.034], [.086, .036], [.062, .055], [-.062, .055], [-.086, .036]], crop: [44, 3, 724, 437], led: [.0592, .0070, .58] },
  retro: { pos: [0, 1.056, -.552], rot: -.80, spill: .16, cx: .0645, r: .0545, crop: [[192, 220, 191], [576, 220, 191]] },
  stealth: { pos: [0, 1.036, -.592], rot: -.84, spill: .5, poly: [[-.150, -.043], [.150, -.043], [.196, .012], [.180, .041], [-.180, .041], [-.196, .012]], crop: [0, 138, 768, 303] },
};
function faceGeo(f) {
  const pos = [], uv = [], idx = []; if (f.poly) { const [x0, y0, x1, y1] = f.crop, X = f.poly.map(p => p[0]), Y = f.poly.map(p => p[1]), l = Math.min(...X), r = Math.max(...X), b = Math.min(...Y), t = Math.max(...Y); for (const [x, y] of f.poly) { pos.push(x, y, 0); uv.push(lerp(x0, x1, (x - l) / (r - l)) / W, 1 - lerp(y1, y0, (y - b) / (t - b)) / H); } for (let i = 1; i < f.poly.length - 1; i++) idx.push(0, i, i + 1); }
  else f.crop.forEach(([cx, cy, cr], k) => { const o = pos.length / 3, X = (k ? 1 : -1) * f.cx; pos.push(X, 0, 0); uv.push(cx / W, 1 - cy / H); for (let i = 0; i <= 56; i++) { const a = i / 56 * TAU, c = Math.cos(a), q = Math.sin(a); pos.push(X + c * f.r, q * f.r, 0); uv.push((cx + c * cr) / W, 1 - (cy - q * cr) / H); if (i) idx.push(o, o + i, o + i + 1); } });
  const g = new THREE.BufferGeometry(), n = new Float32Array(pos.length); for (let i = 2; i < n.length; i += 3) n[i] = 1; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}

/* rev band: thin and flat on the left, climbing and fattening to the right */
const ease = t => .62 * t * t * (3 - 2 * t) + .38 * t;
const bx = t => lerp(X0, X1, t), top = t => lerp(330, 78, ease(t)), thick = t => lerp(18, 92, Math.pow(t, .9));
function band(g, a = 0, b = 1) {
  g.beginPath();
  for (let i = 0; i <= 60; i++) { const t = lerp(a, b, i / 60); g.lineTo(bx(t), top(t)); }
  for (let i = 60; i >= 0; i--) { const t = lerp(a, b, i / 60); g.lineTo(bx(t), top(t) + thick(t)); }
  g.closePath();
}

/* our own numerals: centre lines on a 60 x 100 cell. Round bowls against flat, chiselled tops, so no digit can pass for a letter */
const GLYPH = [
  'M30 9C46 9 51 18 51 33V67C51 82 46 91 30 91C14 91 9 82 9 67V33C9 18 14 9 30 9Z', 'M11 27L35 10V100', 'M8 32C8 16 16 9 30 9C44 9 51 17 51 29C51 43 43 52 12 91H56',
  'M6 9H49L27 41C43 40 51 50 51 65C51 82 43 91 28 91C16 91 9 85 6 74', 'M40 100V9L8 69H58', 'M53 9H17L12 49C18 42 24 39 31 39C45 39 51 49 51 64C51 82 43 91 28 91C16 91 9 85 6 74',
  'M45 5L15 49C10 56 9 60 9 66C9 83 17 91 30 91C43 91 51 83 51 66C51 50 43 42 30 42C23 42 17 45 13 51', 'M4 9H51L22 100',
  'M30 9C43 9 49 16 49 27C49 39 42 46 30 46C18 46 11 39 11 27C11 16 17 9 30 9ZM30 46C44 46 51 54 51 68C51 83 44 91 30 91C16 91 9 83 9 68C9 54 16 46 30 46Z',
  'M15 95L45 51C50 44 51 40 51 34C51 17 43 9 30 9C17 9 9 17 9 34C9 50 17 58 30 58C37 58 43 55 47 49',
];
function digits(w, h, sw, color) { // atlas of 0-9
  const pad = 8, sl = .15, cw = Math.ceil(w + h * sl + pad * 2), ch = h + pad * 2, c = mk(cw * 10, ch), g = c.getContext('2d');
  g.strokeStyle = color; g.lineJoin = 'miter'; g.miterLimit = 3; g.lineCap = 'butt';
  for (let d = 0; d < 10; d++) {
    const p = new Path2D(); p.addPath(new Path2D(GLYPH[d]), new DOMMatrix([w / 60, 0, -sl * h / 100, h / 100, cw * d + pad + h * sl, pad]));
    g.save(); g.beginPath(); g.rect(cw * d, pad, cw, h); g.clip(); g.lineWidth = sw; g.stroke(p); g.restore();
  }
  return { c, cw, ch, pad };
}
const put = (g, a, d, x, y) => g.drawImage(a.c, a.cw * d, 0, a.cw, a.ch, x - a.pad, y - a.pad, a.cw, a.ch);
function wing(g, x, y, s) { // VANTA mark: a flat V with swept blades
  g.beginPath(); g.moveTo(x - 60 * s, y - 9 * s); g.lineTo(x - 12 * s, y - 5 * s); g.lineTo(x, y + 9 * s); g.lineTo(x + 12 * s, y - 5 * s); g.lineTo(x + 60 * s, y - 9 * s);
  g.lineTo(x + 15 * s, y + 2 * s); g.lineTo(x, y + 19 * s); g.lineTo(x - 15 * s, y + 2 * s); g.closePath(); g.fill();
}
const LX = 400, LY = 432, LR = 84, la = d => -Math.PI / 2 + clamp(d, -60, 60) * Math.PI / 180 * 1.25; // lean arc

function skin(P) { // everything static for one palette
  const bg = mk(W, H), g = bg.getContext('2d'), l = g.createLinearGradient(0, 0, 0, H); P.bg.forEach((c, i) => l.addColorStop(i, c)); g.fillStyle = l; g.fillRect(0, 0, W, H);
  band(g); g.fillStyle = P.off; g.fill(); band(g, RED / MAX, 1); g.fillStyle = P.redOff; g.fill();
  g.strokeStyle = P.line; g.lineWidth = 7; g.beginPath(); for (let i = 0; i <= 80; i++) g.lineTo(bx(i / 80), top(i / 80) - 7); g.stroke();
  g.textAlign = 'right'; g.font = `italic 900 42px ${FONT}`;
  for (let k = 2; k <= 14; k += 2) { const t = k / 14, x = bx(t), y = top(t); g.strokeStyle = g.fillStyle = k > 12 ? P.red : P.line; g.lineWidth = 7; g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x, y - 22); g.stroke(); if (k > 7 && k < 14) g.fillText(k, x - 6, y - 22); }
  g.fillStyle = P.sub; g.textAlign = 'left'; g.font = `italic 900 34px ${FONT}`; g.fillText('MPH', 342, 100);
  g.lineWidth = 11; g.strokeStyle = P.off; g.beginPath(); g.arc(LX, LY, LR, la(-60), la(60)); g.stroke();
  g.fillStyle = P.sub; for (const d of [-45, -30, 30, 45]) { const a = la(d); g.beginPath(); g.arc(LX + Math.cos(a) * (LR + 14), LY + Math.sin(a) * (LR + 14), 3.5, 0, TAU); g.fill(); }
  g.fillStyle = P.off; g.fillRect(710, 190, 18, 226); g.fillRect(738, 190, 18, 226);
  const fillOf = stops => { const c = mk(W, H), q = c.getContext('2d'), m = q.createLinearGradient(X0, 0, X1, 0); stops.forEach((s, i) => m.addColorStop(i / (stops.length - 1), s)); band(q); q.fillStyle = m; q.fill(); return c; };
  return { P, bg, fill: fillOf(P.band), fillRed: fillOf([P.red, P.red]), big: digits(92, 142, 25, P.ink), gear: digits(96, 152, 27, P.gear), gearR: digits(96, 152, 27, P.red) };
}

/* ---- the other bikes' layouts. art(g, P, k): static picture plus sprites kept in k. live(g, P, k, D): what moves. D: t rev 0..1, mph, gear, over, thr, brk, ln, slide() draws the gear drum ---- */
const num3 = (g, a, v, x, y, step) => { const h = v / 100 | 0, d = (v / 10 | 0) % 10; if (h) put(g, a, h, x, y); if (h || d) put(g, a, d, x + step, y); put(g, a, v % 10, x + step * 2, y); };
const num3c = (g, a, v, cx, y, step) => { const n = v > 99 ? 3 : v > 9 ? 2 : 1; let x = cx - step * n / 2; for (let i = n - 1; i >= 0; i--, x += step) put(g, a, (v / (i ? i > 1 ? 100 : 10 : 1) | 0) % 10, x, y); };
const layer = f => { const c = mk(W, H); f(c.getContext('2d')); return c; }, ramp = (g, x0, y0, x1, y1, stops) => { const m = g.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => m.addColorStop(i / (stops.length - 1), s)); return m; };
const quadr = (g, P) => { g.beginPath(); for (const [x, y] of P) g.lineTo(x, y); g.closePath(); }, RT = RED / MAX, text = (g, t, x, y, px, al = 'center', w = 'italic 900') => { g.textAlign = al; g.font = `${w} ${px}px ${FONT}`; g.fillText(t, x, y); };
const bars2 = (g, P, D, x, y, h, w = 20, gap = 12) => { g.fillStyle = P.thr; g.fillRect(x, y + h * (1 - D.thr), w, h * D.thr); g.fillStyle = P.brk; g.fillRect(x + w + gap, y + h * (1 - D.brk), w, h * D.brk); }, bars2bg = (g, P, x, y, h, w = 20, gap = 12) => { g.fillStyle = P.off; g.fillRect(x, y, w, h); g.fillRect(x + w + gap, y, w, h); };
const RG = { x: 330, y: 250, r: 158, a: t => (.74 + t * 1.52) * Math.PI }; // ember's ring
const COL = { x: i => 34 + i * 47, h: i => 34 + 300 * Math.pow(i / 14, 2.1), n: 15 }; // toxin's claws
const HX = i => [58 + i * 41, i & 1 ? 146 : 98]; // glacier's cells, 16 of them in two staggered rows
const FAN = { x: 384, y: 424, r0: 212, r1: 352, a: t => (1 + t) * Math.PI }; // aurum's sunburst
const SPL = i => 414 - i * 33; // kitsune's rungs, 11 a side
const SL = i => 78 + i * 45; // ronin's slashes, 13 of them
const CK = { r: 176, a: t => (.75 + t * 1.5) * Math.PI }; // monarch's clocks
const LAY = {
  ring: { gear: [112, 168, 30, 588, 226], header: 1,
    art(g, P, k) { const R = RG; g.lineWidth = 46; g.strokeStyle = P.off; g.beginPath(); g.arc(R.x, R.y, R.r, R.a(0), R.a(1)); g.stroke(); g.strokeStyle = P.redOff; g.beginPath(); g.arc(R.x, R.y, R.r, R.a(RT), R.a(1)); g.stroke(); g.strokeStyle = P.line; g.lineWidth = 6; g.beginPath(); g.arc(R.x, R.y, R.r + 30, R.a(0), R.a(1)); g.stroke();
      g.fillStyle = P.sub; text(g, 'MPH', R.x, 360, 38); bars2bg(g, P, 38, 196, 220, 24, 14); k.big = digits(76, 122, 22, P.ink); k.fill = ramp(g, R.x - 170, 0, R.x + 170, 0, P.band); },
    live(g, P, k, D) { const R = RG, e = R.a(D.t); g.lineWidth = 46; g.strokeStyle = D.over ? P.red : k.fill; g.beginPath(); g.arc(R.x, R.y, R.r, R.a(0), e); g.stroke(); g.strokeStyle = P.ink; g.lineWidth = 60; g.beginPath(); g.arc(R.x, R.y, R.r, e - .045, e); g.stroke(); num3c(g, k.big, D.mph, R.x - 4, 190, 82); bars2(g, P, D, 38, 196, 220, 24, 14); } },
  claws: { gear: [92, 140, 27, 366, 66], header: 1,
    art(g, P, k) { const claw = (c, i) => { const x = COL.x(i), h = COL.h(i), y = 418; quadr(c, [[x, y], [x + 34, y], [x + 34 + h * .10, y - h], [x + 22 + h * .10, y - h - 16], [x + h * .10, y - h + 10]]); c.fill(); }; for (let i = 0; i < COL.n; i++) { g.fillStyle = i > 12 ? P.redOff : P.off; claw(g, i); }
      k.on = layer(c => { c.fillStyle = ramp(c, 34, 0, 700, 0, P.band); for (let i = 0; i < COL.n; i++) claw(c, i); }); k.red = layer(c => { c.fillStyle = P.red; for (let i = 0; i < COL.n; i++) claw(c, i); }); k.big = digits(92, 142, 27, P.ink); g.fillStyle = P.sub; text(g, 'MPH', 38, 268, 38, 'left'); },
    live(g, P, k, D) { const n = Math.round(D.t * COL.n), src = D.over ? k.red : k.on; if (n) { g.save(); g.beginPath(); g.moveTo(0, 440); g.lineTo(COL.x(n) - 6, 440); g.lineTo(COL.x(n) - 6 + 40, 40); g.lineTo(0, 40); g.clip(); g.drawImage(src, 0, 0); g.restore(); } num3(g, k.big, D.mph, 18, 66, 104); } },
  split: { gear: [100, 132, 28, 334, 268], header: 0,
    art(g, P, k) { const rung = (c, i, s) => { const y = SPL(i), w = 84 + i * 7, x = 26; c.save(); if (s < 0) { c.translate(W, 0); c.scale(-1, 1); } quadr(c, [[x, y], [x + w, y - 14], [x + w - 12, y + 10], [x, y + 24]]); c.fill(); c.restore(); }, all = (c, a, b, f) => { for (let i = 0; i < 11; i++) { c.fillStyle = f || (i > 9 ? P.redOff : P.off); rung(c, i, 1); if (!f) c.fillStyle = i > 9 ? P.redOff : P.off; else c.fillStyle = b; rung(c, i, -1); } }; all(g);
      k.on = layer(c => all(c, 0, P.gear2, P.gear)); k.red = layer(c => all(c, 0, P.red, P.red)); k.big = digits(98, 160, 29, P.ink); g.fillStyle = P.sub; text(g, 'MPH', 384, 256, 34); },
    live(g, P, k, D) { const n = Math.round(D.t * 11), y = SPL(n) + 24; if (n) for (const x of [0, 560]) g.drawImage(D.over ? k.red : k.on, x, y, 208, H - y, x, y, 208, H - y); num3c(g, k.big, D.mph, 374, 62, 108); if (D.prog >= 0) { g.fillStyle = P.off; g.fillRect(200, 18, 368, 14); g.fillStyle = P.gear2; g.fillRect(200, 18, 368 * D.prog, 14); } else { g.fillStyle = P.gear2; text(g, D.name, 384, 42, 38); } } },
  hex: { gear: [84, 128, 26, 610, 262], header: 0,
    art(g, P, k) { const cell = (c, i, r) => { const [x, y] = HX(i); c.beginPath(); for (let j = 0; j < 6; j++) c.lineTo(x + Math.cos((j + .5) * TAU / 6) * r, y + Math.sin((j + .5) * TAU / 6) * r); c.closePath(); }; for (let i = 0; i < 17; i++) { cell(g, i, 40); g.fillStyle = i > 14 ? P.redOff : P.off; g.fill(); }
      const spr = f => { const c = mk(84, 84), q = c.getContext('2d'); q.fillStyle = f; q.beginPath(); for (let j = 0; j < 6; j++) q.lineTo(42 + Math.cos((j + .5) * TAU / 6) * 40, 42 + Math.sin((j + .5) * TAU / 6) * 40); q.closePath(); q.fill(); return c; }; k.on = P.band.map(spr); k.hot = spr(P.red);
      g.lineWidth = 12; g.strokeStyle = P.gear; g.beginPath(); for (let j = 0; j < 6; j++) g.lineTo(656 + Math.cos((j + .5) * TAU / 6) * 104, 326 + Math.sin((j + .5) * TAU / 6) * 104); g.closePath(); g.stroke(); k.big = digits(106, 168, 30, P.ink); g.fillStyle = P.sub; text(g, 'MPH', 392, 408, 42, 'left'); },
    live(g, P, k, D) { const n = Math.round(D.t * 17); for (let i = 0; i < n; i++) { const [x, y] = HX(i); g.drawImage(D.over || i > 14 ? k.hot : k.on[Math.min(3, i / 4 | 0)], x - 42, y - 42); } num3(g, k.big, D.mph, 20, 226, 120); g.fillStyle = P.off; if (D.prog >= 0) { g.fillRect(30, 18, 708, 14); g.fillStyle = P.gear; g.fillRect(30, 18, 708 * D.prog, 14); } else { g.fillStyle = P.gear; text(g, D.name, 738, 44, 36, 'right'); g.fillStyle = P.ink; text(g, D.clock, 30, 44, 36, 'left'); } } },
  fan: { gear: [62, 84, 21, 352, 228], header: 1,
    art(g, P, k) { const F = FAN, rays = (c, on) => { for (let i = 0; i < 21; i++) { const a = F.a(i / 21 + .006), b = F.a((i + 1) / 21 - .006); c.fillStyle = on || (i > 18 ? P.redOff : P.off); c.beginPath(); c.arc(F.x, F.y, F.r0 + (i & 1 ? 26 : 0), a, b); c.arc(F.x, F.y, F.r1, b, a, true); c.closePath(); c.fill(); } }; rays(g); k.on = layer(c => rays(c, ramp(c, 40, 0, 728, 0, P.band))); k.red = layer(c => rays(c, P.red)); k.big = digits(84, 104, 25, P.ink); },
    live(g, P, k, D) { const F = FAN, e = F.a(D.t); if (D.t > .02) { g.save(); g.beginPath(); g.moveTo(F.x, F.y); g.arc(F.x, F.y, 370, Math.PI, e); g.closePath(); g.clip(); g.drawImage(D.over ? k.red : k.on, 0, 0); g.restore(); } const c = Math.cos(e), q = Math.sin(e); g.strokeStyle = P.ink; g.lineWidth = 11; g.beginPath(); g.moveTo(F.x + c * (F.r0 - 10), F.y + q * (F.r0 - 10)); g.lineTo(F.x + c * (F.r1 + 6), F.y + q * (F.r1 + 6)); g.stroke(); num3c(g, k.big, D.mph, F.x - 6, 322, 92); } },
  slash: { gear: [138, 206, 38, 66, 76], header: 0,
    art(g, P, k) { const cut = (c, i) => { const x = SL(i), h = 74 + i * 3.4, y = 418; quadr(c, [[x, y], [x + 30, y], [x + 30 + h * .42, y - h], [x + h * .42, y - h]]); c.fill(); }; for (let i = 0; i < 13; i++) { g.fillStyle = i > 10 ? P.redOff : P.off; cut(g, i); } k.on = layer(c => { c.fillStyle = ramp(c, 60, 0, 700, 0, P.band); for (let i = 0; i < 13; i++) cut(c, i); }); k.red = layer(c => { c.fillStyle = P.red; for (let i = 0; i < 13; i++) cut(c, i); });
      k.big = digits(116, 176, 33, P.ink); g.fillStyle = P.sub; text(g, 'MPH', 664, 62, 40, 'right'); g.strokeStyle = P.gear; g.lineWidth = 9; g.beginPath(); g.moveTo(236, 292); g.lineTo(312, 72); g.stroke(); },
    live(g, P, k, D) { const n = Math.round(D.t * 13); if (n) { const x = SL(n) - 7; g.save(); g.beginPath(); g.moveTo(0, 440); g.lineTo(x - 9, 440); g.lineTo(x + 60, 276); g.lineTo(0, 276); g.clip(); g.drawImage(D.over ? k.red : k.on, 0, 0); g.restore(); } num3(g, k.big, D.mph, 292, 86, 130); if (D.prog >= 0) { g.fillStyle = P.off; g.fillRect(180, 30, 380, 14); g.fillStyle = P.gear; g.fillRect(180, 30, 380 * D.prog, 14); } } },
  clocks: { gear: [58, 84, 19, 548, 296], header: 0,
    art(g, P, k) { for (const x of [192, 576]) { const m = g.createRadialGradient(x, 200, 20, x, 220, 192); m.addColorStop(0, P.dial[0]); m.addColorStop(1, P.dial[1]); g.fillStyle = m; g.beginPath(); g.arc(x, 220, 192, 0, TAU); g.fill(); }
      const tick = (x, t, r0, w, c) => { const a = CK.a(t), q = Math.cos(a), z = Math.sin(a); g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x + q * r0, 220 + z * r0); g.lineTo(x + q * 180, 220 + z * 180); g.stroke(); };
      g.lineWidth = 22; g.strokeStyle = P.red; g.beginPath(); g.arc(192, 220, 169, CK.a(RT), CK.a(1)); g.stroke(); for (let i = 0; i <= 28; i++) if (i & 3) tick(192, i / 28, 164, 5, P.ink); for (let i = 0; i <= 14; i += 2) { tick(192, i / 14, 148, 11, i > 12 ? P.red : P.ink); const a = CK.a(i / 14); g.fillStyle = i > 12 ? P.red : P.ink; text(g, i, 192 + Math.cos(a) * 118, 220 + Math.sin(a) * 118 + 17, 48, 'center', '800'); }
      for (let i = 0; i <= 40; i++) tick(576, i / 40, i & 3 ? 166 : 150, i & 3 ? 4 : 9, P.ink); g.fillStyle = P.sub; text(g, 'x1000', 192, 352, 32, 'center', '700'); text(g, 'MPH', 576, 158, 34, 'center', '800'); k.big = digits(68, 112, 22, P.ink); },
    live(g, P, k, D) { num3c(g, k.big, D.mph, 570, 170, 80); const v = CK.a(clamp(D.mph / 200, 0, 1)); g.strokeStyle = P.red; g.lineWidth = 14; g.beginPath(); g.moveTo(576 + Math.cos(v) * 142, 220 + Math.sin(v) * 142); g.lineTo(576 + Math.cos(v) * 184, 220 + Math.sin(v) * 184); g.stroke();
      const a = CK.a(D.t); g.save(); g.translate(192, 220); g.rotate(a); g.fillStyle = P.hand; g.beginPath(); g.moveTo(-44, -9); g.lineTo(158, -4.5); g.lineTo(166, 0); g.lineTo(158, 4.5); g.lineTo(-44, 9); g.closePath(); g.fill(); g.restore(); g.fillStyle = P.hub; g.beginPath(); g.arc(192, 220, 24, 0, TAU); g.fill(); g.fillStyle = P.hand; g.beginPath(); g.arc(192, 220, 9, 0, TAU); g.fill(); } },
  blade: { gear: [84, 112, 25, 386, 172], header: 0,
    art(g, P, k) { g.fillStyle = P.off; g.fillRect(24, 146, 720, 12); g.fillStyle = P.redOff; g.fillRect(24 + 720 * RT, 146, 720 * (1 - RT), 12); k.big = digits(82, 112, 23, P.ink); g.fillStyle = P.sub; text(g, 'MPH', 296, 288, 30, 'left', '700'); text(g, 'LEAN', 690, 288, 26, 'right', '700'); k.fill = ramp(g, 24, 0, 744, 0, P.band); },
    live(g, P, k, D) { const x = 24 + 720 * D.t; g.fillStyle = D.over ? P.red : k.fill; g.fillRect(24, 146, x - 24, 12); g.fillStyle = P.ink; g.fillRect(x - 10, 142, 10, 20); num3(g, k.big, D.mph, 38, 172, 86);
      if (D.prog >= 0) { g.fillStyle = P.off; g.fillRect(474, 176, 216, 12); g.fillStyle = P.gear; g.fillRect(474, 176, 216 * D.prog, 12); } g.fillStyle = Math.abs(D.ln) > 42 ? P.red : P.ink; text(g, Math.abs(D.ln) + '°', 690, 262, 62, 'right', '800'); const m = 566; g.strokeStyle = P.off; g.lineWidth = 9; g.beginPath(); g.moveTo(m - 46, 236); g.lineTo(m + 46, 236); g.stroke(); const a = D.ln * Math.PI / 180, c = Math.cos(a) * 46, q = Math.sin(a) * 46; g.strokeStyle = P.gear; g.beginPath(); g.moveTo(m - c, 236 - q); g.lineTo(m + c, 236 + q); g.stroke(); } },
};
const LAYOF = { lava: 'ring', scales: 'claws', fox: 'split', hex: 'hex', royal: 'fan', slash: 'slash', retro: 'clocks', stealth: 'blade' };
function skin2(P, L) { // static picture and sprites of one of those layouts
  const bg = mk(W, H), g = bg.getContext('2d'), k = { P, L, bg }; g.fillStyle = ramp(g, 0, 0, 0, H, P.bg); g.fillRect(0, 0, W, H); L.art(g, P, k); const [w, h, sw] = L.gear; k.gear = digits(w, h, sw, P.gear); k.gearR = digits(w, h, sw, P.red); return k;
}

export async function create(ctx) {
  const { bikeRoot } = ctx, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const skins = { day: skin(PAL.day), dark: skin(PAL.dark), pal: PAL }; let S = skins.day; const stockSkins = { ...skins }; let theme = '', spillK = 1;
  let name = 'VANTA RR'; const splash = mk(W, H), drawSplash = tone => { const g = splash.getContext('2d'); g.fillStyle = '#020304'; g.fillRect(0, 0, W, H); g.fillStyle = '#f6fafc'; wing(g, W / 2, 170, 3.4); g.textAlign = 'center'; g.font = `italic 900 84px ${FONT}`; g.fillText(name, W / 2, 330); if (tone) { g.fillStyle = tone; g.fillRect(W / 2 - 150, 362, 300, 8); } }; drawSplash();
  const cv = mk(W, H), g = cv.getContext('2d', { alpha: false }), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;

  /* ---- meshes ---- */
  // additive light that leaves the cockpit pass's coverage alpha alone (post composites it premultiplied)
  const ADD = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, depthWrite: false, fog: false };
  const root = new THREE.Group(); root.position.set(0, 1.03, -.58); root.rotation.x = -.75; bikeRoot.add(root);
  const plane = new THREE.PlaneGeometry(.205, .118), geos = { race: plane }, geo = plane, mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false });
  const screen = new THREE.Mesh(geo, mat); screen.position.z = .002; root.add(screen);
  // cover glass: black additive sheet showing only the environment. Sun, street and tunnel lamps are dropped so no hotspot can hide the numbers
  const glassM = new THREE.MeshStandardMaterial({ color: 0, roughness: .12, metalness: 0, envMapIntensity: .5, ...ADD });
  glassM.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular = vec3(0.); reflectedLight.indirectSpecular = min(reflectedLight.indirectSpecular, vec3(.12));'); };
  const glass = new THREE.Mesh(geo, glassM); glass.position.z = .0035; glass.renderOrder = 2; root.add(glass);
  // ghost of the display in the windscreen, upside down as in a real reflection
  const gg = new THREE.PlaneGeometry(.17, .075, 1, 4), uv = gg.attributes.uv, col = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) { const v = uv.getY(i), f = Math.sin(v * Math.PI) ** .7; uv.setY(i, 1 - v); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = f; }
  gg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ghostMat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, toneMapped: false, ...ADD });
  const ghost = new THREE.Mesh(gg, ghostMat); ghost.position.set(.055, 1.148, -.672); ghost.rotation.set(-.62, -.16, -.1); ghost.renderOrder = 6; bikeRoot.add(ghost);
  // shift lights: one strip, the shader cuts it into 12 lenses. uOn = lit count, uFlash = all blue
  const led = { uOn: { value: 0 }, uFlash: { value: 0 }, uGain: { value: 5 } };
  const leds = new THREE.Mesh(new THREE.PlaneGeometry(.180, .0066), new THREE.ShaderMaterial({ uniforms: led, toneMapped: false, fog: false,
    vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vU; uniform float uOn,uFlash,uGain; void main(){
      float x=vU.x*12., i=floor(x); vec2 q=vec2(fract(x)-.5,vU.y-.5)*vec2(1.,.44); vec2 e=abs(q)-vec2(.26,.08); float d=length(max(e,0.))+min(max(e.x,e.y),0.)-.10, w=fwidth(x)*.8+1e-4;
      float lens=1.-smoothstep(-w,w,d); vec3 c=i<5.?vec3(.04,1.,.16):i<8.?vec3(1.,.42,.02):vec3(1.,.03,.02); c=mix(c,vec3(.05,.22,1.),uFlash);
      float on=max(uFlash,step(i+.5,uOn)), hot=1.-smoothstep(-.2,.02,d);
      gl_FragColor=vec4(mix(vec3(.004),mix(c*.02+.012,c*uGain*(.55+.45*hot)+uGain*.10*hot,on),lens),1.); }` }));
  leds.position.set(0, .0672, .0079); root.add(leds);
  // display light spilling on the clamp, tank and gloves: one short-range, shadowless lamp
  const spill = new THREE.PointLight(0x9fdcff, 0, .75, 2); spill.position.set(0, 1.085, -.50); bikeRoot.add(spill);

  /* ---- live values ---- */
  const look = (dark, lvl, gh, gain, gl, env) => { S = dark ? skins.dark : skins.day; dirty = true; mat.color.setScalar(dark || S.P !== skins.dark.P ? lvl : 1.55); ghostMat.color.setScalar(gh); led.uGain.value = gain; glow = gl; glassM.envMapIntensity = env; };
  let day = true, inT = false, glow = 0, boot = -1, acc = 1, dirty = true, tT = 0, gearA = 1, gearOld = 1, gearDir = 1, lean = 0, maxL = 0, maxR = 0;
  let pPx = -1, pMph = -1, pGear = 0, pFlash = false, pMin = -1, pLean = 99, pThr = -1, pBrk = -1, pProg = -1, pMode = '', sClock = '', sLeft = '';
  const now = new Date(), COLD = new THREE.Color(0x9fdcff), HOT = new THREE.Color(0xff5a48);
  const D = { t: 0, mph: 0, over: false, thr: 0, brk: 0, ln: 0, prog: -1, name: '', clock: '' };
  function draw(px, mph, gear, over, splashA, thr, brk, ln, prog) {
    const P = S.P; g.globalAlpha = 1; g.drawImage(S.bg, 0, 0); if (S.L) return draw2(px, mph, gear, over, splashA, thr, brk, ln, prog);
    // race: distance bar with a rider marker; free ride: clock and name
    g.font = `italic 900 38px ${FONT}`;
    if (prog >= 0) {
      g.fillStyle = P.off; g.fillRect(30, 15, 540, 14); g.fillStyle = P.gear; g.fillRect(30, 15, 540 * prog, 14); g.fillStyle = P.ink; const m = 30 + 540 * prog; g.beginPath(); g.moveTo(m - 13, 6); g.lineTo(m + 13, 6); g.lineTo(m, 38); g.closePath(); g.fill();
      for (let i = 0; i < 8; i++) if ((i + (i >> 2)) & 1) g.fillRect(558 + (i & 3) * 6, 11 + (i >> 2) * 11, 6, 11);
      g.textAlign = 'right'; g.fillText(sLeft, 756, 36);
    } else { g.textAlign = 'left'; g.fillStyle = P.ink; g.fillText(sClock, 30, 38); g.textAlign = 'right'; g.fillStyle = P.gear; g.fillText(name, 752, 38); }
    if (px > X0 + 1) { g.drawImage(over ? S.fillRed : S.fill, 0, 0, px, H, 0, 0, px, H); const t = (px - X0) / (X1 - X0); g.fillStyle = P.ink; g.fillRect(px - 9, top(t) - 3, 9, thick(t) + 6); }
    const h = mph / 100 | 0, d = (mph / 10 | 0) % 10; if (h) put(g, S.big, h, 14, 62); if (h || d) put(g, S.big, d, 116, 62); put(g, S.big, mph % 10, 218, 62);
    // gear slides like a drum counter
    const e = 1 - (1 - gearA) ** 3; g.save(); g.beginPath(); g.rect(552, 246, 150, 172); g.clip();
    if (e < 1) { g.globalAlpha = 1 - e; put(g, S.gear, gearOld, 564, 256 - e * 150 * gearDir); g.globalAlpha = 1; }
    put(g, over ? S.gearR : S.gear, gear, 564, 256 + (1 - e) * 150 * gearDir); g.restore();
    // throttle and brake
    g.fillStyle = P.thr; g.fillRect(710, 416 - 226 * thr, 18, 226 * thr); g.fillStyle = P.brk; g.fillRect(738, 416 - 226 * brk, 18, 226 * brk);
    // lean: arc fills from upright toward the lean side, red hooks mark the biggest lean each way
    const a0 = -Math.PI / 2, a = la(ln); g.lineWidth = 15; g.strokeStyle = Math.abs(ln) > 42 ? P.red : P.gear; if (ln) { g.beginPath(); g.arc(LX, LY, LR, Math.min(a0, a), Math.max(a0, a)); g.stroke(); }
    g.strokeStyle = P.red; g.lineWidth = 6; for (const m of [-maxL, maxR]) if (m) { const b = la(m), c = Math.cos(b), q = Math.sin(b); g.beginPath(); g.moveTo(LX + c * (LR - 12), LY + q * (LR - 12)); g.lineTo(LX + c * (LR + 16), LY + q * (LR + 16)); g.stroke(); }
    g.save(); g.translate(LX, LY); g.rotate(a + Math.PI / 2); g.fillStyle = P.ink; g.beginPath(); g.moveTo(0, -LR - 11); g.lineTo(8, -LR + 16); g.lineTo(-8, -LR + 16); g.closePath(); g.fill(); g.restore();
    g.textAlign = 'center'; g.fillStyle = P.ink; g.font = `italic 900 56px ${FONT}`; g.fillText(Math.abs(ln) + '°', LX + 8, LY - 4);
    g.font = `italic 900 36px ${FONT}`; g.fillStyle = P.sub; g.textAlign = 'left'; g.fillText('L ' + maxL, 32, 390); g.fillText('R ' + maxR, 28, 427);
    if (splashA > 0) { g.globalAlpha = splashA; g.drawImage(splash, 0, 0); g.globalAlpha = 1; }
    tex.needsUpdate = true;
  }
  function draw2(px, mph, gear, over, splashA, thr, brk, ln, prog) {
    const P = S.P, L = S.L; D.t = clamp((px - X0) / (X1 - X0), 0, 1); D.mph = mph; D.over = over; D.thr = thr; D.brk = brk; D.ln = ln; D.prog = prog; D.name = name; D.clock = sClock;
    if (L.header) { g.font = `italic 900 38px ${FONT}`; if (prog >= 0) { g.fillStyle = P.off; g.fillRect(30, 15, 540, 14); g.fillStyle = P.gear; g.fillRect(30, 15, 540 * prog, 14); g.fillStyle = P.ink; g.textAlign = 'right'; g.fillText(sLeft, 756, 36); } else { g.textAlign = 'left'; g.fillStyle = P.ink; g.fillText(sClock, 30, 38); g.textAlign = 'right'; g.fillStyle = P.gear; g.fillText(name, 752, 38); } }
    L.live(g, P, S, D);
    const [w, h, , x, y] = L.gear, e = 1 - (1 - gearA) ** 3; g.save(); g.beginPath(); g.rect(x - 8, y - 4, w + h * .15 + 24, h + 8); g.clip();
    if (e < 1) { g.globalAlpha = 1 - e; put(g, S.gear, gearOld, x, y - e * h * gearDir); g.globalAlpha = 1; } put(g, over ? S.gearR : S.gear, gear, x, y + (1 - e) * h * gearDir); g.restore();
    if (splashA > 0) { g.globalAlpha = splashA; g.drawImage(splash, 0, 0); g.globalAlpha = 1; }
    tex.needsUpdate = true;
  }
  const made = new Map(); // the last few bikes' skins, so going back and forth costs nothing
  return {
    screen,
    update(dt, st) {
      if (day && inT !== st.inTunnel > .5) { inT = !inT; inT ? look(true, 1.2, .13, 3.5, .012, .3) : look(false, .95, .035, 7, 0, .35); } // auto night mode inside tunnels
      acc += dt; if (boot >= 0) boot += dt; if (gearA < 1) { gearA = Math.min(1, gearA + dt / .2); dirty = true; }
      let rpm = clamp(st.rpm, 0, MAX), mph = Math.min(299, Math.round(st.mph)), sp = 0;
      const over = rpm > RED && boot < 0;
      if (boot >= 0) { // logo, then needle sweep up and back, then live
        const q = clamp((boot - .55) / 1.15, 0, 1), sw = Math.sin(q * Math.PI); sp = clamp((.75 - boot) * 5, 0, 1); dirty = true;
        if (q < 1) { rpm = Math.max(sw * MAX, q > .5 ? rpm : 0); mph = Math.round(sw * 299); } else boot = -1;
      }
      // shift lights run every frame; the blue flash means a shift is due, so top gear just holds red
      const due = over && st.gear < 6, blink = due ? (calm ? 1 : (st.t * 11 | 0) % 2) : 0;
      led.uFlash.value = blink; led.uOn.value = due && !blink ? 0 : Math.ceil(clamp((rpm - 7600) / (RED - 7600), 0, 1) * 12);
      spill.color.copy(COLD).lerp(HOT, over ? .6 : 0); spill.intensity = glow * spillK * (over ? 1.5 : 1);
      lean = damp(lean, st.lean * 180 / Math.PI, 14, dt);
      if (acc < 1 / 31) return;
      tT -= acc; if (tT <= 0) { tT = 1; now.setTime(Date.now()); const m = now.getHours() * 60 + now.getMinutes(); if (m !== pMin) { pMin = m; sClock = `${m / 60 | 0}:${String(m % 60).padStart(2, '0')}`; dirty = true; } }
      const ln = Math.round(lean); if (st.phase === 'ride' && st.speed > 6 && Math.abs(ln) < 61) { if (-ln > maxL) maxL = -ln; if (ln > maxR) maxR = ln; }
      const race = st.mode === 'race', prog = race ? Math.round(clamp(st.dist / st.raceLen, 0, 1) * 200) / 200 : -1;
      if (st.mode !== pMode) { pMode = st.mode; dirty = true; }
      if (st.gear !== pGear) { if (pGear) { gearOld = pGear; gearDir = st.gear > pGear ? 1 : -1; gearA = calm ? 1 : 0; } pGear = st.gear; dirty = true; }
      const px = Math.round(lerp(X0, X1, rpm / MAX) / 3) * 3, thr = Math.round(st.throttle * 16) / 16, brk = Math.round(st.brake * 16) / 16;
      if (!dirty && px === pPx && mph === pMph && over === pFlash && ln === pLean && thr === pThr && brk === pBrk && prog === pProg) { acc = 0; return; }
      if (race) sLeft = `${(Math.max(0, st.raceLen - st.dist) / 1609.34).toFixed(1)} mi`;
      pPx = px; pMph = mph; pFlash = over; pLean = ln; pThr = thr; pBrk = brk; pProg = prog; dirty = false; acc = 0; draw(px, mph, st.gear, over, sp, thr, brk, ln, prog);
    },
    setBike(B) {
      const was = S === skins.dark, L = LAY[LAYOF[B.pattern]]; let q = made.get(B.id); if (!q) { const P = palettes(B); q = P === PAL ? stockSkins : L ? { day: skin2(P.day, L), dark: skin2(P.dark, L), pal: P } : { day: skin(P.day), dark: skin(P.dark), pal: P }; made.set(B.id, q); if (made.size > 2) made.delete(made.keys().next().value); } else { made.delete(B.id); made.set(B.id, q); }
      const P = q.pal; Object.assign(skins, q); S = was ? skins.dark : skins.day;
      const kind = FACE[B.cockpit] ? B.cockpit : 'race', f = FACE[kind]; screen.geometry = glass.geometry = geos[kind] ||= faceGeo(f); if (!B.screenAt) { root.position.set(...f.pos); root.rotation.x = f.rot; root.scale.setScalar(1); } // a model bike's own screen is placed by guest.js
      leds.visible = !!f.led; if (f.led) { leds.position.set(0, f.led[0], f.led[1]); leds.scale.x = f.led[2]; } spillK = f.spill; ghost.visible = kind === 'race'; if (theme) this.setTheme(theme);
      name = B.name; drawSplash(P === PAL ? '' : P.dark.gear); COLD.set(P === PAL ? 0x9fdcff : B.dash); if (P !== PAL) COLD.lerp(HOT.clone().setRGB(1, 1, 1), .25); dirty = true;
    },
    setTheme(t) {
      theme = t; day = t === 'day'; inT = false; // the panel dims with the light: white by day, dark at dusk, dark and low at night
      if (day) look(false, .95, .035, 7, 0, .35); else if (t === 'dusk') look(true, 1.7, .2, 5, .010, .5); else look(true, .95, .12, 2.6, .016, .3);
    },
    event(n) { if (n === 'start') { boot = 0; dirty = true; } },
    reset() { dirty = true; tT = 0; maxL = maxR = 0; gearA = 1; pGear = 0; },
  };
}
