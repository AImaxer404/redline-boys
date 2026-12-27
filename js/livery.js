// Painted liveries for every bike except the stock one (that lives in bike.js). One sheet, 1024 x 1536, painted three times:
// mode 0 colour, 1 material (R clearcoat, G roughness, B metalness; R above .95 = pearl paint), 2 light (what glows).
// Top part: tank seen from above, 2560 px per metre, rider at the bottom. Bottom strip: fairing shoulders, x = along the bike, y = over the lip.
import { rng, clamp, lerp, smooth } from './util.js';
export const LW = 1024, LH = 1536;
const X = (x, s = 1) => (x * s + .2) * 2560, Z = z => (z + .3) * 2560;
const rgb = h => [h >> 16 & 255, h >> 8 & 255, h & 255];
export const mix = (a, b, t, k = 1) => { const p = rgb(a), q = rgb(b); return `rgb(${p.map((v, i) => clamp(lerp(v, q[i], t) * k, 0, 255) | 0).join()})`; };
const css = (h, k = 1) => mix(h, h, 0, k);
const FIN = { gloss: [.9, .40, .62], matte: [.10, .60, .12], chrome: [.9, .10, 1], pearl: [1, .32, .55] };
const K = (mode, col, [cc, ro, me], glow) => mode === 0 ? col : mode === 1 ? `rgb(${cc * 255 | 0},${ro * 255 | 0},${me * 255 | 0})` : glow || '#000';
const GLOSS = [.9, .42, .1], SATIN = [0, .7, 0];

/* ---- molten cracks: warped cell borders, computed once per repaint at half size ---- */
function cracks() {
  const w = LW / 2, h = LH / 2, F = new Float32Array(w * h), R = rng(41), N = 24, P = new Float32Array(N * N * 2).map(() => R());
  const cell = (u, v) => { const a = Math.floor(u), b = Math.floor(v); let d1 = 9, d2 = 9; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const k = (((b + j) % N + N) % N * N + ((a + i) % N + N) % N) * 2, x = a + i + P[k] - u, y = b + j + P[k + 1] - v, d = x * x + y * y; if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; } return Math.sqrt(d2) - Math.sqrt(d1); };
  for (let y = 0, i = 0; y < h; y++) { const lip = y > 577, v = lip ? 700 + (y - 577) * 2.7 : y; for (let x = 0; x < w; x++, i++) {
    const wx = x + 7 * Math.sin(v * .061 + x * .02) + 3 * Math.sin(v * .19 + 1), wy = v + 7 * Math.sin(x * .053 + 2) + 3 * Math.sin(x * .17), side = lip ? 1 : clamp(Math.abs(x - w / 2) / 190, 0, 1);
    const big = cell(wx / 58, wy / 74), fine = cell(wx / 21 + 5, wy / 25 + 3), heat = lip ? .9 : lerp(.42, 1, side) * (.75 + .25 * Math.sin(v * .018 + x * .011));
    F[i] = heat * Math.max(smooth(.15, 0, big), .55 * smooth(.10, 0, fine) * smooth(.42, .05, big)); } }
  return F;
}
function lava(c, m, S, env) {
  const kept = env.lava ||= []; if (kept[m]) { c.drawImage(kept[m], 0, 0, LW, LH); return; } // slow to compute, so kept after the first time
  const F = env.cracks ||= cracks(), w = LW / 2, h = LH / 2, t = kept[m] = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = t.getContext('2d'), im = g.createImageData(w, h), d = im.data, a = rgb(S.col.accent), R = rng(7);
  for (let i = 0, k = 0; i < F.length; i++, k += 4) { const f = F[i], n = R(); d[k + 3] = 255;
    if (m === 0) { const v = 11 + n * 9 + (f > .06 && f < .4 ? 14 : 0), e = smooth(.3, .9, f); d[k] = v + e * 120; d[k + 1] = v * .96 + e * 30; d[k + 2] = v; }
    else if (m === 1) { d[k] = 22; d[k + 1] = 150 - 30 * smooth(.05, .4, f) + n * 24; d[k + 2] = 26; }
    else { const e = f * f, hot = smooth(.55, 1, f); d[k] = Math.min(255, a[0] * e * 1.25 + 6 * f); d[k + 1] = Math.min(255, a[1] * e * (1 + hot * 1.7)); d[k + 2] = Math.min(255, a[2] * e + 90 * hot * e); } }
  if (m === 2) env.cracks = null; g.putImageData(im, 0, 0); c.drawImage(t, 0, 0, LW, LH);
}
/* ---- dragon scales, tips toward the rider ---- */
function scales(c, m, S, w, h, lip) {
  const P = FIN.pearl, W = lip ? 74 : 62, row = W * .56, L = W * 1.12, R = rng(5), G = S.col;
  for (let y = Math.ceil(h / row) * row, n = Math.round(h / row); y > -L; y -= row, n--) for (let x = (n & 1) * W / 2 - W; x < w + W; x += W) {
    const q = lip ? .55 + .45 * Math.sin(x * .006 + y * .004) : clamp(Math.abs(x - w / 2) / 330, 0, 1), sw = .5 + .5 * Math.sin(y * .0085 - q * 3.2 + (lip ? 1 : 0)), f = clamp(smooth(.30, .72, lip ? q : sw * .75 + q * .35) + (R() - .5) * .28, 0, 1);
    const p = () => { c.beginPath(); c.moveTo(x - W * .5, y); c.bezierCurveTo(x - W * .54, y + L * .5, x - W * .18, y + L * .78, x, y + L); c.bezierCurveTo(x + W * .18, y + L * .78, x + W * .54, y + L * .5, x + W * .5, y); c.closePath(); };
    p(); if (m === 0) { const g = c.createLinearGradient(x, y + L * .1, x, y + L); g.addColorStop(0, mix(G.second, G.base, f, .16)); g.addColorStop(.55, mix(G.second, G.base, f, .72)); g.addColorStop(1, mix(G.second, G.base, f, 1.25)); c.fillStyle = g; } else c.fillStyle = K(m, '', P, '#000'); c.fill();
    c.lineWidth = 5; c.strokeStyle = K(m, 'rgba(4,2,10,.85)', [.5, .6, 0], '#000'); c.stroke();
    c.save(); p(); c.clip(); c.lineWidth = m === 2 ? 7 : 9; const e = 1 - f; c.strokeStyle = m === 0 ? mix(G.second, G.accent, .35 + .65 * f, .9) : m === 1 ? K(1, '', [1, .22, .8]) : css(G.glow, .06 + .94 * e * e); c.stroke(); c.restore();
    if (m === 0) { c.strokeStyle = `rgba(255,255,255,${.10 + .16 * f})`; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y + L * .55); c.lineTo(x, y + L * .9); c.stroke(); }
  }
}
/* ---- fox mask over street art ---- */
function fox(c, m, S, w, h, lip) {
  const G = S.col, P = FIN.pearl, R = rng(19), INK = K(m, '#0b0714', GLOSS);
  const gr = lip ? c.createLinearGradient(0, 0, w, h * .5) : c.createLinearGradient(w * .5, 0, w * .86, h * .72); [[0, 0], [.42, .08], [.62, .75], [1, 1]].forEach(([p, t]) => gr.addColorStop(p, mix(G.base, G.second, t)));
  if (m) c.fillStyle = K(m, '', P, '#000'); else c.fillStyle = gr;
  if (lip) c.fillRect(0, 0, w, h); else for (const s of [1, -1]) { c.save(); if (s < 0) { c.translate(w, 0); c.scale(-1, 1); } c.fillRect(w / 2 - 1, 0, w / 2 + 1, h); c.restore(); }
  for (let y = 0, n = 0; y < h; y += 17, n++) for (let x = (n & 1) * 8.5; x < w; x += 17) { const a = lip ? x / w : Math.abs(x - w / 2) / (w / 2), r = 7.4 * smooth(.35, .95, a + .22 * Math.sin(y * .012)); if (r < .8) continue; c.fillStyle = K(m, 'rgba(70,0,120,.62)', P); c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); } // halftone
  const splat = (x, y, r, col, gl) => { c.fillStyle = K(m, col, [.9, .28, 0], gl); c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); for (let i = 0; i < 16; i++) { const a = R() * 6.28, d = r * (1 + R() * 1.7), q = r * (.05 + R() * .20); c.beginPath(); c.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, q, 0, 7); c.fill(); if (i % 4 === 0) { c.beginPath(); c.moveTo(x + Math.cos(a - .14) * r * .8, y + Math.sin(a - .14) * r * .8); c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); c.lineTo(x + Math.cos(a + .14) * r * .8, y + Math.sin(a + .14) * r * .8); c.fill(); } } };
  const AC = css(G.accent), dimA = css(G.accent, .30);
  if (lip) { splat(150, 420, 74, AC, dimA); splat(610, 640, 56, '#fff'); c.lineWidth = 34; c.lineCap = 'round'; for (let i = 0; i < 4; i++) { c.strokeStyle = K(m, i & 1 ? AC : '#0b0714', GLOSS, i & 1 ? dimA : ''); c.beginPath(); c.moveTo(250 + i * 95, 880); c.quadraticCurveTo(330 + i * 95, 560, 470 + i * 95, 300); c.stroke(); } return; }
  splat(118, 214, 44, AC, dimA); splat(905, 700, 50, AC, dimA); splat(150, 880, 34, '#fff'); splat(860, 330, 26, '#fff');
  const both = (pts, f) => { for (const s of [1, -1]) { c.beginPath(); pts.forEach(([x, y, a, b], i) => { const p = 512 + x * s; i ? a !== undefined ? c.quadraticCurveTo(512 + a * s, b, p, y) : c.lineTo(p, y) : c.moveTo(p, y); }); f(); } };
  c.save(); c.translate(0, -186); // face sits between the clamp and the filler cap, where the rider sees it
  const head = [[0, 392], [96, 416, 60, 392], [205, 300], [262, 500, 262, 380], [300, 610], [232, 604], [246, 700], [160, 676], [90, 830], [0, 860]];
  c.lineJoin = 'round'; c.save(); c.shadowColor = m === 0 ? 'rgba(20,0,50,.8)' : 'transparent'; c.shadowBlur = 26; both(head, () => { c.lineWidth = 34; c.strokeStyle = INK; c.stroke(); c.fillStyle = INK; c.fill(); }); c.restore();
  if (m === 2) both(head, () => { c.lineWidth = 9; c.strokeStyle = css(G.glow, .9); c.stroke(); c.fillStyle = '#000'; c.fill(); });
  else both(head, () => { c.fillStyle = K(m, '#f7f2fb', [.9, .3, 0]); c.fill(); });
  const PINK = K(m, css(G.base), P), CY = K(m, css(G.second), P);
  both([[122, 420], [196, 336], [214, 480, 222, 400]], () => { c.fillStyle = PINK; c.fill(); });
  both([[0, 402], [40, 404], [14, 452], [0, 462]], () => { c.fillStyle = PINK; c.fill(); });
  both([[136, 470], [232, 520, 190, 476], [150, 500, 190, 504]], () => { c.fillStyle = INK; c.fill(); });
  both([[128, 596], [250, 540, 176, 536], [168, 618, 222, 604]], () => { c.fillStyle = K(m, '#1a0626', GLOSS, css(G.accent)); c.fill(); if (m === 0) { c.fillStyle = AC; c.beginPath(); } });
  if (m !== 2) both([[144, 592], [232, 550, 180, 548], [170, 607, 212, 596]], () => { c.fillStyle = K(m, AC, [.9, .3, 0]); c.fill(); });
  both([[186, 549], [202, 552], [186, 604], [174, 602]], () => { c.fillStyle = INK; c.fill(); });
  both([[176, 640], [284, 604], [186, 656]], () => { c.fillStyle = CY; c.fill(); }); both([[150, 672], [240, 672], [156, 690]], () => { c.fillStyle = PINK; c.fill(); }); c.restore();
}
/* ---- black and liquid gold, art-deco rays ---- */
function royal(c, m, S, w, h, lip, env) {
  const G = S.col, CH = FIN.chrome, BK = K(m, '#060607', [.9, .3, .2]), AU = K(m, css(G.base), CH), PALE = K(m, css(G.accent), CH);
  c.fillStyle = AU; c.fillRect(0, 0, w, h);
  const carbon = () => { if (m === 0) { const p = c.createPattern(env.twill, 'repeat'); p.setTransform(new DOMMatrix().scale(.4)); c.fillStyle = p; } else c.fillStyle = K(m, '', [.9, .38, .3]); };
  if (lip) { for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(-60, 1250); c.lineTo(180 + i * 150, -40); c.lineTo(240 + i * 150, -40); c.closePath(); c.fillStyle = BK; c.fill(); } carbon(); c.fillRect(0, h * .55, w, h); c.fillStyle = PALE; c.fillRect(0, h * .55 - 12, w, 12); return; }
  for (const s of [1, -1]) { c.save(); if (s < 0) { c.translate(w, 0); c.scale(-1, 1); }
    // rays fan out from under the filler cap across the gold flank
    c.save(); c.beginPath(); c.rect(512, 0, 512, h); c.clip(); for (let i = 0; i < 15; i++) { const a = -1.32 + i * .19, b = a + .062 + .002 * i; c.beginPath(); c.moveTo(512, 556); c.lineTo(512 + Math.cos(a) * 900, 556 + Math.sin(a) * 900); c.lineTo(512 + Math.cos(b) * 900, 556 + Math.sin(b) * 900); c.closePath(); c.fillStyle = BK; c.fill(); } c.restore();
    // carbon spine with a stepped gold edge, carbon hem on the flank
    const spine = d => { c.beginPath(); c.moveTo(512, 0); c.lineTo(700 + d, 0); c.lineTo(664 + d, 330); c.lineTo(708 + d, 420); c.lineTo(708 + d, 660); c.lineTo(668 + d, 760); c.lineTo(640 + d, h); c.lineTo(512, h); c.closePath(); };
    spine(30); c.fillStyle = BK; c.fill(); spine(20); c.fillStyle = PALE; c.fill(); spine(8); c.fillStyle = BK; c.fill(); spine(3); c.fillStyle = AU; c.fill(); spine(-2); carbon(); c.fill();
    c.beginPath(); c.moveTo(1024, 250); c.quadraticCurveTo(880, 640, 900, h); c.lineTo(1024, h); c.closePath(); carbon(); c.fill(); c.lineWidth = 9; c.strokeStyle = PALE; c.stroke(); c.restore(); }
  c.lineWidth = 8; c.lineJoin = 'miter'; for (let i = 0; i < 4; i++) { const y = 330 + i * 26; c.strokeStyle = i & 1 ? PALE : AU; c.beginPath(); c.moveTo(512 - 118 + i * 20, y - 34); c.lineTo(512, y + 8); c.lineTo(512 + 118 - i * 20, y - 34); c.stroke(); }
  for (const r of [128, 142]) { c.lineWidth = r < 130 ? 9 : 4; c.strokeStyle = PALE; c.beginPath(); c.arc(512, 552, r, 0, 7); c.stroke(); }
}
/* ---- ice-white pearl with chrome hex armour ---- */
function hex(c, m, S, w, h, lip) {
  const G = S.col, R = rng(63), r = lip ? 50 : 40, dx = r * 1.732, dy = r * 1.5, P = FIN.pearl, path = (x, y, q) => { c.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); };
  if (m === 0) { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f4fbff'); g.addColorStop(1, '#c9e2f1'); c.fillStyle = g; } else c.fillStyle = K(m, '', P, '#000'); c.fillRect(0, 0, w, h);
  for (let y = -r, n = 0; y < h + r; y += dy, n++) for (let x = (n & 1) * dx / 2 - dx; x < w + dx; x += dx) {
    const a = lip ? .35 + .65 * Math.abs(Math.sin(x * .0042 + y * .003)) : Math.abs(x - w / 2) / (w / 2), q = clamp(a * 1.45 - .34 + .20 * Math.sin(y * .011 + a * 4), 0, 1), k = R(), z = R();
    if (k < q * .92) { const deep = smooth(.3, 1, a) * .75 + z * .25; // armour plate
      path(x, y, r - 1); c.fillStyle = K(m, '#041a33', GLOSS, css(G.glow, k < q * .42 ? .95 : .08)); c.fill(); path(x, y, r - 5.5);
      if (m === 0) { const g = c.createLinearGradient(x - r * .6, y - r, x + r * .6, y + r); g.addColorStop(0, mix(G.accent, G.second, deep, 1.15)); g.addColorStop(.5, mix(G.second, 0x0a2c66, deep * .7)); g.addColorStop(1, mix(G.accent, G.second, deep, .95)); c.fillStyle = g; } else c.fillStyle = K(m, '', [.9, .14, .95], '#000'); c.fill();
      path(x, y, r * .52); c.lineWidth = 2.5; c.strokeStyle = K(m, 'rgba(220,245,255,.55)', [.9, .1, 1], '#000'); c.stroke();
    } else if (m !== 2) { path(x, y, r - 2.5); c.lineWidth = 2.4; c.strokeStyle = K(m, `rgba(90,140,175,${.20 + .45 * q})`, [1, .5, .3]); c.stroke(); if (z < .12) { path(x, y, r * .62); c.fillStyle = K(m, css(G.accent), P); c.fill(); } }
  }
}
const PAT = { scales, fox, royal, hex };

export function paintLivery(c, m, S, env) {
  const G = S.col, F = FIN[S.finish] || FIN.gloss, ink = S.pattern === 'hex' ? '#06223f' : '#050507', BLACK = K(m, ink, [.9, .40, .1]), WHITE = K(m, '#f2f5f7', [.9, .45, 0]), ACC = K(m, css(G.accent), S.finish === 'chrome' ? FIN.chrome : [.9, .35, .2], G.glow ? css(G.glow, .75) : '');
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.fillStyle = K(m, css(G.base), F, '#000'); c.fillRect(0, 0, LW, LH); if (m === 2) c.scale(.5, .5);
  if (S.pattern === 'lava') lava(c, m, S, env); else { const f = PAT[S.pattern] || PAT.royal;
    c.save(); c.beginPath(); c.rect(0, 0, LW, 1153); c.clip(); f(c, m, S, LW, 1153, false, env); c.restore();
    c.save(); c.beginPath(); c.rect(0, 1156, LW, 380); c.clip(); c.translate(0, 1156); c.scale(1, .36); f(c, m, S, LW, 1056, true, env); c.restore(); }
  // shoulder pinstripe on the tank crease
  if (S.pattern !== 'fox') for (const s of [-1, 1]) for (const [d, w, col] of [[0, 15, BLACK], [0, 6, ACC]]) { c.lineWidth = w; c.strokeStyle = col; c.beginPath(); for (const [x, z] of env.crease) c.lineTo(X(x + d, s), Z(z)); c.stroke(); }
  // tank pad: raised hex cells, rim in the bike's accent
  c.save(); c.beginPath(); const pad = [[0, -.028], [.040, -.020], [.062, .012], [.056, .075], [.034, .125], [0, .140]]; for (const s of [1, -1]) for (const [x, z] of (s > 0 ? pad : [...pad].reverse())) c.lineTo(X(x, s), Z(z)); c.closePath(); c.fillStyle = K(m, '#101113', [0, .95, 0]); c.fill(); c.lineWidth = 9; c.strokeStyle = K(m, css(G.anod, .9), [0, .45, .4], G.glow ? css(G.glow, .55) : ''); c.stroke(); c.clip();
  c.lineWidth = 3; c.strokeStyle = K(m, '#33353a', [0, .62, 0]); for (let y = Z(-.03), n = 0; y < Z(.15); y += 15, n++) for (let x = 300 + (n & 1) * 9; x < 724; x += 18) { c.beginPath(); for (let k = 0; k < 6; k++) c.lineTo(x + 7 * Math.cos(k * Math.PI / 3 + .52), y + 7 * Math.sin(k * Math.PI / 3 + .52)); c.closePath(); c.stroke(); } c.restore();
  // carbon cover toward the clamp
  const cov = [[0, -.2245], [.034, -.2305], [.060, -.2435], [.098, -.2465], [.21, -.232]]; c.beginPath(); c.moveTo(X(.21, -1), -20); for (const [x, z] of [...cov].reverse()) c.lineTo(X(x, -1), Z(z)); for (const [x, z] of cov) c.lineTo(X(x, 1), Z(z)); c.lineTo(X(.21, 1), -20); c.closePath();
  c.lineJoin = 'miter'; c.lineWidth = 17; c.strokeStyle = BLACK; c.stroke(); c.lineWidth = 9; c.strokeStyle = ACC; c.stroke();
  if (m === 0) { const p = c.createPattern(env.twill, 'repeat'); p.setTransform(new DOMMatrix().scale(.36)); c.fillStyle = p; } else c.fillStyle = K(m, '', [.9, .42, .35]); c.fill();
  // wordmark: last word in the accent colour, on a dark plate so any pattern leaves it readable
  const words = S.name.split(' '), last = words.pop(), first = words.join(' '); c.save(); c.translate(LW / 2, Z(-.1935)); c.transform(1, 0, -.2, 1, 0, 0); c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.letterSpacing = '7px'; let fs = 50; const F2 = () => { c.font = `italic 900 ${fs}px "Helvetica Neue",Arial,sans-serif`; return [c.measureText(first).width, c.measureText(last).width]; }; let [a, b] = F2(); while (a + b + 16 > 330) { fs -= 2; [a, b] = F2(); }
  const x0 = -(a + b + 16) / 2; c.fillStyle = BLACK; c.beginPath(); c.roundRect(x0 - 22, -fs * .74 - 13, a + b + 54, fs * .74 + 26, 9); c.fill(); c.lineWidth = 3; c.strokeStyle = ACC; c.stroke(); c.fillStyle = m === 2 ? '#000' : WHITE; c.fillText(first, x0, 0); c.fillStyle = K(m, css(G.accent), [.9, .4, .2], G.glow ? css(G.glow, .9) : ''); c.fillText(last, x0 + a + 16, 0); c.restore();
  // fairing shoulder: dark lip, number block toward the rider, closing edge
  const Sx = z => (z + .78) / .36 * LW, U = u => 1170 + u * 350; c.fillStyle = BLACK; c.fillRect(0, U(-.05), LW, U(.15) - U(-.05)); c.fillStyle = ACC; c.fillRect(0, U(.15), LW, 7);
  c.fillStyle = BLACK; c.beginPath(); c.moveTo(Sx(-.505), U(0)); c.lineTo(Sx(-.485), U(1)); c.lineTo(LW, U(1)); c.lineTo(LW, U(0)); c.closePath(); c.fill(); c.fillStyle = ACC; c.beginPath(); c.moveTo(Sx(-.516), U(0)); c.lineTo(Sx(-.496), U(1)); c.lineTo(Sx(-.491), U(1)); c.lineTo(Sx(-.511), U(0)); c.fill();
}
