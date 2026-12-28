// First-person superbike cockpit. Everything is lofted, swept or lathed here at boot; all positions are bikeRoot metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, damp, lerp, smooth, rng, canvasTex } from './util.js';
import { paintLivery } from './livery.js';
import { FACE } from './dash.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const { sin, cos, abs, max, min, sqrt, exp, sign, PI, pow, hypot } = Math;
const smin = (a, b, k) => { const h = clamp(.5 + .5 * (b - a) / k, 0, 1); return lerp(b, a, h) - k * h * (1 - h); };
const smax = (a, b, k) => -smin(-a, -b, k);
// smooth keyed curve: keys [[t, v0, v1..], ...] -> value of column c at t
function key(K, t, c = 1) {
  const n = K.length; if (t <= K[0][0]) return K[0][c]; if (t >= K[n - 1][0]) return K[n - 1][c];
  let i = 0; while (t > K[i + 1][0]) i++;
  const a = K[i], b = K[i + 1], h = b[0] - a[0], u = (t - a[0]) / h, d = (b[c] - a[c]) / h;
  const p = i ? K[i - 1] : null, q = i < n - 2 ? K[i + 2] : null;
  const m0 = p ? (b[c] - p[c]) / (b[0] - p[0]) : d, m1 = q ? (q[c] - a[c]) / (q[0] - a[0]) : d;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a[c] + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * b[c] + (u3 - u2) * h * m1;
}

/* ---------- geometry kit ---------- */
// grid surface. fn(u,v,out) ; outward normal is dU x dV unless flip
function surf(nu, nv, fn, { wrap = false, flip = false, uv = null } = {}) {
  const cols = wrap ? nu : nu + 1, pos = new Float32Array(cols * (nv + 1) * 3), uvs = new Float32Array(cols * (nv + 1) * 2), idx = [], o = V(0, 0, 0);
  for (let j = 0, k = 0; j <= nv; j++) for (let i = 0; i < cols; i++, k++) { fn(i / nu, j / nv, o); pos[k * 3] = o.x; pos[k * 3 + 1] = o.y; pos[k * 3 + 2] = o.z; if (uv) { const q = uv(i / nu, j / nv, o); uvs[k * 2] = q[0]; uvs[k * 2 + 1] = q[1]; } }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * cols + i, b = j * cols + (i + 1) % cols, c = a + cols, d = b + cols; flip ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); g.userData.uv = !!uv; return g;
}
// lathe about +Y, profile [r,y] from bottom outside to top inside. Crisp where the profile turns > ~32deg. mod(theta,r,y)->r
function lathe(P, seg = 32, mod = null) {
  if (seg > 14 && !mod) seg = Math.round(seg * .7); else if (seg === 12) seg = 10;
  const parts = []; let run = [P[0]];
  for (let i = 1; i < P.length; i++) {
    run.push(P[i]);
    if (i < P.length - 1) { const a = P[i - 1], b = P[i], c = P[i + 1], x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1]; if ((x1 * x2 + y1 * y2) / (hypot(x1, y1) * hypot(x2, y2) + 1e-12) < .85) { parts.push(run); run = [P[i]]; } }
  }
  parts.push(run);
  return merge(parts.map(R => surf(seg, R.length - 1, (u, v, o) => { const q = R[Math.round(v * (R.length - 1))], t = u * 2 * PI, r = mod ? mod(t, q[0], q[1]) : q[0]; o.set(r * cos(t), q[1], -r * sin(t)); }, { wrap: true })));
}
const merge = L => { const g = mergeGeometries(L.map(g => { const u = g.userData.uv; const h = g.index ? g : idxd(g); for (const n in h.attributes) if (!['position', 'normal', 'uv', 'color'].includes(n)) h.deleteAttribute(n); if (!u) boxUV(h); return h; }), false); g.userData.uv = true; return g; };
const idxd = g => { const n = g.attributes.position.count, a = new Uint32Array(n); for (let i = 0; i < n; i++) a[i] = i; g.setIndex(new THREE.BufferAttribute(a, 1)); return g; };
function boxUV(g, s = 14) { // planar projection by dominant normal; 1 uv = 7 cm
  const p = g.attributes.position.array, n = g.attributes.normal.array, m = p.length / 3, uv = new Float32Array(m * 2);
  for (let i = 0; i < m; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], a = abs(n[i * 3]), b = abs(n[i * 3 + 1]), c = abs(n[i * 3 + 2]); if (b >= a && b >= c) { uv[i * 2] = x * s; uv[i * 2 + 1] = z * s; } else if (a > c) { uv[i * 2] = z * s; uv[i * 2 + 1] = y * s; } else { uv[i * 2] = x * s; uv[i * 2 + 1] = y * s; } }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.userData.uv = true;
}
const UP = V(0, 1, 0), qt = new THREE.Quaternion(), mt = new THREE.Matrix4();
const orient = (g, p, dir, roll = 0) => { qt.setFromUnitVectors(UP, dir.clone().normalize()); if (roll) qt.multiply(new THREE.Quaternion().setFromAxisAngle(UP, roll)); return g.applyMatrix4(mt.compose(p, qt, V(1, 1, 1))); };
// superellipse swept along points; size(t)->[halfSide, halfNormal, exponent]; rounded ends
function sweep(pts, size, { seg = 22, rad = 12, up = UP, round = .02, cap = true } = {}) {
  const C = pts.length > 2 ? new THREE.CatmullRomCurve3(pts, false, 'centripetal') : new THREE.LineCurve3(pts[0], pts[1]), L = C.getLength(), rc = min(.45, round / L), ts = [];
  if (cap) for (let i = 0; i < 4; i++) ts.push([rc * (1 - cos(i / 4 * PI / 2)), max(.02, sin(i / 4 * PI / 2))]);
  for (let i = 0; i <= seg; i++) ts.push([cap ? lerp(rc, 1 - rc, i / seg) : i / seg, 1]);
  if (cap) for (let i = 3; i >= 0; i--) ts.push([1 - rc * (1 - cos(i / 4 * PI / 2)), max(.02, sin(i / 4 * PI / 2))]);
  const p = V(), T = V(), S = V(), N = V(); let lj = -1, sz;
  return surf(rad, ts.length - 1, (u, v, o) => {
    const j = Math.round(v * (ts.length - 1)), [t, k] = ts[j];
    if (j !== lj) { lj = j; C.getPointAt(clamp(t, 0, 1), p); C.getTangentAt(clamp(t, 0, 1), T); S.crossVectors(T, up).normalize(); N.crossVectors(S, T); sz = size(t); }
    const a = u * 2 * PI, e = 2 / (sz[2] || 2), c = cos(a), s = sin(a);
    o.copy(p).addScaledVector(S, sign(c) * pow(abs(c), e) * sz[0] * k).addScaledVector(N, sign(s) * pow(abs(s), e) * sz[1] * k);
  }, { wrap: true, flip: true });
}
const tube = (pts, r, seg = 22, rad = 8) => { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), Math.ceil(seg * .75), r, min(rad, 7), false); return g; };
const rbox = (w, h, d, r = .003, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, r);
const tint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3), k = new THREE.Color(c); for (let i = 0; i < n; i++) { a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
// socket-head bolt, axis +Y, base at 0
const bolt = (r = .005, h = .004) => lathe([[r, 0], [r, h * .8], [r * .86, h], [r * .5, h], [r * .5, h * .35], [0.0001, h * .3]], 12);

/* ---------- baked ambient occlusion: voxelise the cockpit, march a few rays per vertex ---------- */
function bakeAO(list, near = []) { // near: [geometry, index count] that also cast shade but are finished themselves
  const S = .0075, ox = -.56, oy = .55, oz = -1.05, nx = 150, ny = 98, nz = 190, grid = new Uint8Array(nx * ny * nz);
  const put = (x, y, z) => { const i = (x - ox) / S | 0, j = (y - oy) / S | 0, k = (z - oz) / S | 0; if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) grid[(k * ny + j) * nx + i] = 1; };
  for (const [g, n] of [...list.map(g => [g, g.index.count]), ...near]) {
    const p = g.attributes.position.array, id = g.index.array;
    for (let t = 0; t < n; t += 3) {
      const a = id[t] * 3, b = id[t + 1] * 3, c = id[t + 2] * 3, e = max(abs(p[a] - p[b]) + abs(p[a + 1] - p[b + 1]) + abs(p[a + 2] - p[b + 2]), abs(p[a] - p[c]) + abs(p[a + 1] - p[c + 1]) + abs(p[a + 2] - p[c + 2]));
      const n = min(24, Math.ceil(e / S)); put(p[a], p[a + 1], p[a + 2]);
      for (let i = 0; i <= n && n > 1; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, w = 1 - u - v; put(p[a] * w + p[b] * u + p[c] * v, p[a + 1] * w + p[b + 1] * u + p[c + 1] * v, p[a + 2] * w + p[b + 2] * u + p[c + 2] * v); }
    }
  }
  const D = []; for (let i = 0; i < 20; i++) { const y = 1 - 2 * (i + .5) / 20, r = sqrt(1 - y * y), a = i * 2.39996; D.push([r * cos(a), y, r * sin(a)]); }
  const st = [2, 3.4, 5.4, 8.5, 13];
  for (const g of list) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, m = p.length / 3, had = g.attributes.color, col = had ? had.array : new Float32Array(m * 3).fill(1), A = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      const q = i * 3, X = (p[q] - ox) / S + n[q] * 1.7, Y = (p[q + 1] - oy) / S + n[q + 1] * 1.7, Z = (p[q + 2] - oz) / S + n[q + 2] * 1.7; let occ = 0, tot = 0;
      for (const d of D) { const w = d[0] * n[q] + d[1] * n[q + 1] + d[2] * n[q + 2]; if (w < .12) continue; const sky = w * (1 + .6 * d[1]); tot += sky; for (let s = 0; s < 5; s++) { const a = X + d[0] * st[s] | 0, b = Y + d[1] * st[s] | 0, c = Z + d[2] * st[s] | 0; if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) break; if (grid[(c * ny + b) * nx + a]) { occ += sky * (1 - s * .13); break; } } }
      A[i] = 1 - .84 * pow(occ / (tot || 1), 1.2);
    }
    // relax the binary voxel hits over the mesh
    const id = g.index.array, sum = new Float32Array(m), cnt = new Uint8Array(m);
    for (let it = 0; it < 3; it++) { sum.fill(0); cnt.fill(0); for (let t = 0; t < id.length; t += 3) { const a = id[t], b = id[t + 1], c = id[t + 2], s = A[a] + A[b] + A[c]; sum[a] += s; sum[b] += s; sum[c] += s; cnt[a] += 3; cnt[b] += 3; cnt[c] += 3; } for (let i = 0; i < m; i++) if (cnt[i]) A[i] = sum[i] / cnt[i]; }
    for (let i = 0; i < m; i++) { const ao = A[i]; col[i * 3] *= ao; col[i * 3 + 1] *= ao; col[i * 3 + 2] *= ao; }
    if (!had) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
}

/* vertex colours that change with the bike: remember where anodised red, gold trim, mesh and lever black sit, and their baked shade */
function tagTints(geos, leverGeos, classes, blk) {
  const k = new THREE.Color(), key3 = h => { k.set(h); return [k.r, k.g, k.b].map(Math.fround); }, C = Object.entries(classes).map(([n, h]) => [n, key3(h)]), B = ['lever', key3(blk)], L = [];
  for (const g of geos) { const a = g.attributes.color; if (!a) continue; const list = leverGeos.includes(g) ? [...C, B] : C, c = a.array, idx = [], cls = []; for (let i = 0; i < a.count; i++) for (const [n, v] of list) if (c[i * 3] === v[0] && c[i * 3 + 1] === v[1] && c[i * 3 + 2] === v[2]) { idx.push(i); cls.push(n); break; } if (idx.length) L.push({ g, idx, cls, src: idx.map(i => max(c[i * 3], c[i * 3 + 1], c[i * 3 + 2])) }); }
  return {
    ready() { for (const o of L) { const c = o.g.attributes.color.array; o.orig = o.idx.map(i => [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]]); o.ao = o.orig.map((v, j) => max(...v) / o.src[j]); } },
    apply(col) { const T = {}; if (col) for (const n in col) { k.set(col[n]); T[n] = [k.r, k.g, k.b]; } for (const o of L) { const at = o.g.attributes.color, c = at.array; o.idx.forEach((i, j) => { const v = col ? T[o.cls[j]] : o.orig[j], a = col ? o.ao[j] : 1; c[i * 3] = v[0] * a; c[i * 3 + 1] = v[1] * a; c[i * 3 + 2] = v[2] * a; }); at.needsUpdate = true; } },
  };
}

/* ---------- textures ---------- */
function textures() {
  const N = 256, R = rng(77), h = new Float32Array(N * N), t = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) h[i] = R();
  const blur = (a, b) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) s += a[((y + j) & 255) * N + ((x + i) & 255)]; b[y * N + x] = s / 9; } };
  blur(h, t); blur(t, h);
  const nrm = canvasTex(N, N, c => { const im = c.createImageData(N, N), d = im.data; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, dx = (h[y * N + ((x + 1) & 255)] - h[y * N + ((x - 1) & 255)]) * 5, dy = (h[((y + 1) & 255) * N + x] - h[((y - 1) & 255) * N + x]) * 5, l = 1 / hypot(dx, dy, 1); d[i * 4] = (.5 - dx * l * .5) * 255; d[i * 4 + 1] = (.5 + dy * l * .5) * 255; d[i * 4 + 2] = (.5 + l * .5) * 255; d[i * 4 + 3] = 255; } c.putImageData(im, 0, 0); }, { srgb: false, repeat: true });
  // wear: G = roughness multiplier. Smudges, wiped streaks, hairline scratches
  const wear = (seed, base) => canvasTex(512, 512, (c, w) => {
    const r = rng(seed); c.fillStyle = `rgb(0,${base},0)`; c.fillRect(0, 0, w, w);
    const wrap = f => { for (const a of [-w, 0, w]) for (const b of [-w, 0, w]) { c.save(); c.translate(a, b); f(); c.restore(); } };
    for (let i = 0; i < 26; i++) { const x = r() * w, y = r() * w, q = 20 + r() * 80, v = r() > .5 ? 255 : base * .6, al = .05 + r() * .13; wrap(() => { const g = c.createRadialGradient(x, y, 0, x, y, q); g.addColorStop(0, `rgba(0,${v | 0},0,${al})`); g.addColorStop(1, `rgba(0,${v | 0},0,0)`); c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2); }); }
    for (let i = 0; i < 70; i++) { const x = r() * w, y = r() * w, a = r() * 6.3, l = 10 + r() * 60, k = r(); wrap(() => { c.strokeStyle = `rgba(0,${k > .5 ? 255 : 60},0,${.08 + k * .16})`; c.lineWidth = .6 + r() * .001; c.beginPath(); c.moveTo(x, y); c.lineTo(x + cos(a) * l, y + sin(a) * l); c.stroke(); }); }
  }, { srgb: false, repeat: true });
  // albedo dust: mid grey base (materials compensate) with pale specks and scuffs
  const dust = canvasTex(512, 512, (c, w) => {
    const r = rng(5); c.fillStyle = '#a8a8a8'; c.fillRect(0, 0, w, w);
    for (let i = 0; i < 30; i++) { const x = 60 + r() * (w - 120), y = 60 + r() * (w - 120), q = 20 + r() * 60, g = c.createRadialGradient(x, y, 0, x, y, q), v = r() > .45 ? '216,208,196' : '120,120,122'; g.addColorStop(0, `rgba(${v},${.1 + r() * .16})`); g.addColorStop(1, `rgba(${v},0)`); c.fillStyle = g; c.fillRect(x - q, y - q, 2 * q, 2 * q); }
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(255,248,235,${.08 + r() * r() * .5})`; const q = .5 + r() * .9; c.fillRect(r() * w, r() * w, q, q); }
    for (let i = 0; i < 26; i++) { c.strokeStyle = `rgba(235,232,226,${.05 + r() * .14})`; c.lineWidth = .7; const x = r() * w, y = r() * w, a = r() * 6.3; c.beginPath(); c.moveTo(x, y); c.lineTo(x + cos(a) * 26, y + sin(a) * 26); c.stroke(); }
  }, { repeat: true });
  return { nrm, wearA: wear(3, 205), wearB: wear(9, 190), dust };
}

const normalInto = (dst, src, k) => { const n = normalFrom(src, k); dst.image.getContext('2d').drawImage(n.image, 0, 0); dst.needsUpdate = true; };
const normalFrom = (src, k) => { // tangent normal map from a greyscale height canvas
  const w = src.width, h = src.height, a = src.getContext('2d').getImageData(0, 0, w, h).data, at = (x, y) => a[(min(h - 1, max(0, y)) * w + min(w - 1, max(0, x))) * 4] / 255 * k;
  return canvasTex(w, h, c => { const im = c.createImageData(w, h), d = im.data; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const dx = at(x + 1, y) - at(x - 1, y), dy = at(x, y + 1) - at(x, y - 1), l = .5 / sqrt(dx * dx + dy * dy + 1); d[i] = (.5 - dx * l) * 255; d[i + 1] = (.5 + dy * l) * 255; d[i + 2] = (.5 + l) * 255; d[i + 3] = 255; } c.putImageData(im, 0, 0); }, { srgb: false });
};
// 2/2 twill carbon: colour and tow normals
function twill() {
  const N = 128, C4 = 32, cell = f => { for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) f(i, j, ((i - j) & 3) < 2); };
  const col = canvasTex(N, N, c => cell((i, j, warp) => { const x = i * C4, y = j * C4, g = warp ? c.createLinearGradient(x, 0, x + C4, 0) : c.createLinearGradient(0, y, 0, y + C4), a = warp ? ['#1c1e20', '#3f4247', '#1c1e20'] : ['#0e0f10', '#212326', '#0e0f10']; a.forEach((k, n) => g.addColorStop(n / 2, k)); c.fillStyle = g; c.fillRect(x, y, C4, C4); }), { repeat: true });
  const nrm = canvasTex(N, N, c => { const im = c.createImageData(N, N); cell((i, j, warp) => { for (let y = 0; y < C4; y++) for (let x = 0; x < C4; x++) { const k = (((j * C4 + y) * N) + i * C4 + x) * 4, a = ((warp ? x : y) / C4 - .5) * 1.3, l = 1 / hypot(a, 1); im.data[k] = (.5 + (warp ? a * l * .5 : 0)) * 255; im.data[k + 1] = (.5 - (warp ? 0 : a * l * .5)) * 255; im.data[k + 2] = (.5 + l * .5) * 255; im.data[k + 3] = 255; } }); c.putImageData(im, 0, 0); }, { srgb: false, repeat: true });
  return { col, nrm };
}
/* livery sheet, 1024 x 1536. Top: tank seen from above, 2560 px per metre, x -.2...2, z -.3...15. Bottom strip: fairing shoulders (x = along the bike, y = over the lip).
   ORM sheet: R clearcoat, G roughness, B metalness */
const LW = 1024, LH = 1536, tankUV = o => [(o.x + .2) / .4, 1 - min(1148, (o.z + .3) * 2560) / LH], lipUV = (u, z) => [clamp((z + .78) / .36, 0, 1), 1 - (1170 + u * 350) / LH];
function livery(tw) {
  const crease = [], o = V(0, 0, 0); for (let i = 0; i <= 60; i++) { tankP(.5 + CU / 2, lerp(.06, .97, i / 60), o); crease.push([o.x, o.z, i / 60]); }
  const X = (x, s) => (x * s + .2) * 2560, Z = z => (z + .3) * 2560;
  const paint = (c, orm) => {
    const K = (col, cc, ro, me) => orm ? `rgb(${cc * 255 | 0},${ro * 255 | 0},${me * 255 | 0})` : col, RED = K('#bb050d', 1, .40, .62), DEEP = K('#6d0308', 1, .40, .62), WHITE = K('#e9ecee', 1, .5, 0), BLACK = K('#08090a', 1, .42, .1), GOLD = K('#d9a441', 1, .3, .9);
    c.fillStyle = RED; c.fillRect(0, 0, LW, LH);
    // band between two offsets from the shoulder crease (negative = inboard); offsets run front -> rear
    const band = (a0, a1, b0, b1, f) => { c.fillStyle = f; for (const s of [-1, 1]) { c.beginPath(); for (const [x, z, t] of crease) c.lineTo(X(x + lerp(a0, a1, t), s), Z(z)); for (const [x, z, t] of [...crease].reverse()) c.lineTo(X(x + lerp(b0, b1, t), s), Z(z)); c.fill(); } };
    band(.030, .012, .20, .20, DEEP);                    // flanks fall to a darker candy
    band(-.0015, -.0015, -.0165, -.030, WHITE);          // swept race stripe
    band(-.0165, -.030, -.0225, -.041, BLACK);
    band(-.0265, -.047, -.0282, -.0492, WHITE);          // pinstripe
    band(-.0015, -.0015, .0030, .0040, BLACK); band(.0085, .010, .0100, .0115, GOLD);
    // tank pad: raised hex cells
    c.save(); c.beginPath(); const pad = [[0, -.028], [.040, -.020], [.062, .012], [.056, .075], [.034, .125], [0, .140]]; for (const s of [1, -1]) for (const [x, z] of (s > 0 ? pad : [...pad].reverse())) c.lineTo(X(x, s), Z(z)); c.closePath(); c.fillStyle = K('#101113', 0, .95, 0); c.fill(); c.lineWidth = 6; c.strokeStyle = K('#26282b', 0, .7, 0); c.stroke(); c.clip();
    c.lineWidth = 3; c.strokeStyle = K('#2b2d31', 0, .62, 0); for (let y = Z(-.03), n = 0; y < Z(.15); y += 15, n++) for (let x = 300 + (n & 1) * 9; x < 724; x += 18) { c.beginPath(); for (let k = 0; k < 6; k++) c.lineTo(x + 7 * cos(k * PI / 3 + .52), y + 7 * sin(k * PI / 3 + .52)); c.closePath(); c.stroke(); } c.restore();
    // exposed carbon cover toward the clamp, notched to a point, white keyline
    const cov = [[0, -.2245], [.034, -.2305], [.060, -.2435], [.098, -.2465], [.21, -.232]], path = () => { c.beginPath(); c.moveTo(X(.21, -1), -20); for (const [x, z] of [...cov].reverse()) c.lineTo(X(x, -1), Z(z)); for (const [x, z] of cov) c.lineTo(X(x, 1), Z(z)); c.lineTo(X(.21, 1), -20); c.closePath(); };
    path(); c.lineJoin = 'miter'; c.lineWidth = 17; c.strokeStyle = BLACK; c.stroke(); c.lineWidth = 9; c.strokeStyle = WHITE; c.stroke();
    if (orm) c.fillStyle = K('', 1, .42, .35); else { const p = c.createPattern(tw.col.image, 'repeat'); p.setTransform(new DOMMatrix().scale(.36)); c.fillStyle = p; } c.fill();
    // wordmark, read from the saddle
    c.save(); c.translate(LW / 2, Z(-.1935)); c.transform(1, 0, -.2, 1, 0, 0); c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.font = 'italic 900 50px "Helvetica Neue",Arial,sans-serif'; c.letterSpacing = '7px'; c.fillStyle = WHITE; c.fillText('VANTA', -52, 0); c.fillStyle = K('#ffb52e', 1, .5, 0); c.fillText('RR', 118, 0); c.restore();
    c.fillStyle = RED; c.fillRect(0, 1156, LW, LH - 1156);
    // fairing shoulder strip: stripes continue off the tank, running along the lip
    const S = z => (z + .78) / .36 * LW, U = u => 1170 + u * 350, sw = (z0, z1, a0, a1, b0, b1, f) => { c.fillStyle = f; c.beginPath(); c.moveTo(S(z0), U(a0)); c.lineTo(S(z1), U(a1)); c.lineTo(S(z1), U(b1)); c.lineTo(S(z0), U(b0)); c.fill(); };
    c.fillStyle = BLACK; c.fillRect(0, U(-.03), LW, U(.17) - U(-.03));
    sw(-.70, -.42, .30, .30, .30, .43, WHITE); sw(-.70, -.42, .30, .43, .30, .48, BLACK); sw(-.76, -.42, .52, .535, .535, .55, WHITE);
    c.save(); c.beginPath(); c.moveTo(S(-.505), U(0)); c.lineTo(S(-.485), U(1)); c.lineTo(LW, U(1)); c.lineTo(LW, U(0)); c.closePath(); c.fillStyle = BLACK; c.fill(); c.fillStyle = WHITE; c.beginPath(); c.moveTo(S(-.516), U(0)); c.lineTo(S(-.496), U(1)); c.lineTo(S(-.491), U(1)); c.lineTo(S(-.511), U(0)); c.fill(); c.restore();
  };
  const L = { map: canvasTex(LW, LH, () => { }), orm: canvasTex(LW, LH, () => { }, { srgb: false }), glow: canvasTex(LW / 2, LH / 2, c => { c.fillStyle = '#000'; c.fillRect(0, 0, LW, LH); }) }; let shown = '';
  const env = { crease, twill: tw.col.image };
  L.repaint = S => { // same canvases every time, so textures and programs never change
    if (shown === S.id) return; shown = S.id;
    [L.map, L.orm, L.glow].forEach((x, m) => { const c = x.image.getContext('2d'); c.reset(); if (S.pattern !== 'stock') paintLivery(c, m, S, env); else if (m < 2) paint(c, m === 1); else { c.fillStyle = '#000'; c.fillRect(0, 0, LW, LH); } x.needsUpdate = true; });
  };
  return L;
}

/* ---------- shared shape functions ---------- */
// fairing opening edge: z -> half width, height
const EDGE = [[-.97, .02, .915], [-.92, .085, .945], [-.84, .155, .975], [-.75, .215, 1.0], [-.68, .252, 1.012], [-.62, .272, 1.0], [-.54, .288, .955], [-.44, .302, .90], [-.32, .315, .825], [-.18, .322, .74], [0, .318, .66], [.15, .30, .60]];
const TUBY = [[-.97, .915], [-.84, .978], [-.74, .995], [-.66, .985], [-.58, .90], [-.5, .80], [-.4, .73], [-.2, .70], [.15, .60]];
// tank centreline: v -> z, y, half width, drop
const TANK = [[0, -.270, .86, .132, .05], [.05, -.286, .912, .146, .065], [.1, -.289, .943, .154, .08], [.15, -.279, .9605, .160, .10], [.22, -.255, .970, .167, .125], [.34, -.2, .981, .178, .16], [.48, -.13, .990, .186, .19], [.62, -.04, .988, .178, .21], [.76, .07, .962, .138, .2], [.9, .19, .902, .098, .16], [1, .27, .848, .085, .12]];
const TE = .74, creaseK = v => lerp(.46, .66, smooth(.12, .5, v)), CU = .30; // |2u-1| = CU lies exactly on the shoulder crease
function tankP(u, v, o) {
  const z = key(TANK, v, 1), y = key(TANK, v, 2), w = key(TANK, v, 3), H = key(TANK, v, 4), t = u * 2 - 1, q = abs(t), ar = Math.asin(pow(creaseK(v), 1 / TE));
  const a = q < CU ? ar * (1 - pow(1 - q / CU, 1.35)) : ar + (1.82 - ar) * pow((q - CU) / (1 - CU), 1.3), s = sin(a), c = cos(a), ax = abs(s);
  let x = pow(ax, TE) * w, yy = y - H * (1 - sign(c) * pow(abs(c), .62)) * (c > 0 ? 1 : .92); const body = smooth(.05, .17, v) * smooth(1, .8, v), top = smooth(.0, .5, c);
  const xr = w * creaseK(v), d = x - xr;
  yy += top * body * (.0125 * exp(-abs(d) / .012) - .0085 * exp(-((d - .021) ** 2) / .00026) + .0030 * exp(-x / .010) - .0050 * exp(-((x - xr * .52) ** 2) / .0008));
  if (c < .55) x -= .024 * smooth(.45, .62, v) * smooth(.55, 0, c) + .014 * smooth(.55, -.1, c) * smooth(.1, .3, v); // knee recess
  o.set(sign(t) * x, yy, z + .052 * pow(ax, 2.2) * (1 - smooth(.08, .42, v)));
}
// windscreen: rim arch and base
const rimP = (u, o) => { const f = u * PI / 2, c = max(0, cos(f)); return o.set(.252 * sign(u) * pow(abs(sin(f)), .93), 1.028 + .212 * pow(c, .92), -.622 - .098 * pow(c, .8)); };
const baseP = (u, o) => { const f = u * PI / 2; const c = max(0, cos(f)); return o.set(.236 * sin(f), 1.0 - .034 * pow(c, .8), -.665 - .245 * pow(c, .85)); };

export async function create(ctx) {
  const { bikeRoot, steerRoot } = ctx;
  const bars = new THREE.Group(); bars.name = 'barsRoot'; steerRoot.add(bars); ctx.barsRoot = bars; // identity at rest, so children use bikeRoot metres
  const T = textures(), TW = twill(), LV = livery(TW); for (const t of [TW.col, TW.nrm]) t.repeat.set(5, 5); const flake = T.nrm.clone(); flake.repeat.set(9, 13);
  const std = (o, k = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, normalMap: T.nrm, roughnessMap: T.wearA, ...o, normalScale: new THREE.Vector2(k.n ?? .3, k.n ?? .3) });
  const M = {
    paint: new THREE.MeshPhysicalMaterial({ map: LV.map, metalnessMap: LV.orm, metalness: 1, roughnessMap: LV.orm, roughness: 1, vertexColors: true, clearcoat: 1, clearcoatMap: LV.orm, clearcoatRoughness: .045, normalMap: flake, normalScale: new THREE.Vector2(.30, .30), envMapIntensity: 1.7, emissive: 0xffffff, emissiveMap: LV.glow, emissiveIntensity: 0 }),
    carbon: new THREE.MeshPhysicalMaterial({ map: TW.col, normalMap: TW.nrm, normalScale: new THREE.Vector2(.3, .3), metalness: .3, roughness: .5, vertexColors: true, clearcoat: .9, clearcoatRoughness: .12, envMapIntensity: 1.35 }),
    alloy: std({ color: 0x4a4d53, metalness: .5, roughness: .55, map: T.dust }, { n: .1 }),
    plastic: std({ color: 0x35373a, metalness: 0, roughness: .64, map: T.dust }, { n: .1 }),
    rubber: std({ color: 0x232325, metalness: 0, roughness: .95, map: T.dust }, { n: .32 }),
    metal: std({ color: 0xffffff, metalness: 1, roughness: .34 }, { n: .04 }),
    parts: std({ color: 0xffffff, metalness: 0, roughness: .5 }, { n: .12 }),
    amber: new THREE.MeshPhysicalMaterial({ color: 0x481a05, roughness: .28, metalness: 0, clearcoat: .25, clearcoatRoughness: .12, transparent: true, opacity: .82, vertexColors: true, emissive: 0x3a1002, emissiveIntensity: .25 }),
  };
  // pearl: paint marked in the clearcoat map turns toward a second colour as the surface tips away from the eye
  const pearl = { value: new THREE.Vector4(0, 0, 0, 0) };
  M.paint.onBeforeCompile = sh => { sh.uniforms.uPearl = pearl; sh.fragmentShader = 'uniform vec4 uPearl;\n' + sh.fragmentShader.replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
    { float pk = step( .95, texture2D( clearcoatMap, vClearcoatMapUv ).x ) * uPearl.w, pf = 1. - abs( dot( nonPerturbedNormal, normalize( vViewPosition ) ) ); pf = smoothstep( .16, .74, pf ); diffuseColor.rgb = mix( diffuseColor.rgb, uPearl.rgb * ( .35 + dot( diffuseColor.rgb, vec3( .6 ) ) ), pf * pk ); }`); };
  /* The city slides over paint, carbon and glass: reflected rays are traced against a simple moving street
     (building fronts on both sides, lamps overhead, tunnel lights) in front of the static sky probe. */
  const ride = { uRS: { value: new THREE.Vector4() }, uRH: { value: new THREE.Vector4(1, 0, 0, 0) }, uRL: { value: new THREE.Color(0, 0, 0) } };
  const RIDE = /* glsl */`
uniform vec4 uRS, uRH; uniform vec3 uRL; // uRS: metres into the building cell, cell number, metres past a lamp, metres past a tunnel light. uRH: cos, sin of heading, tunnel, night
float rh(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 street(vec3 sky, vec3 w, float rough){
  vec3 d=vec3(w.x*uRH.x+w.z*uRH.y, w.y, w.x*uRH.y-w.z*uRH.x); // right, up, ahead
  float soft=.6+rough*14., t=19./max(abs(d.x),.02), al=uRS.x+d.z*t, y=1.2+d.y*t, c=floor(al/26.), f=al-c*26., id=mod(uRS.y+c+640.,64.), sd=d.x>0.?1.:0.;
  float h=rh(vec2(id,sd*7.+3.)); h=h<.28?3.:10.+h*46.; float wall=smoothstep(h+soft,h-soft,y)*smoothstep(0.,soft,f)*smoothstep(26.,26.-soft,f)*smoothstep(900.,250.,t)*step(-.2,d.y);
  float lit=smoothstep(.25,.4,abs(fract(y/3.4)-.5))*smoothstep(.12,.25,abs(fract(f/4.3)-.5)), tone=.30+.35*rh(vec2(id,sd+11.));
  vec3 face=mix(sky*tone*mix(1.,.55,lit), vec3(1.,.72,.42)*.16*(1.-lit)*step(.5,rh(vec2(floor(y/3.4)+id*3.,floor(f/4.3)+sd*5.))), uRH.w);
  vec3 o=mix(sky,face,wall*(1.-uRH.z)*(1.-rough*.6));
  float up=max(d.y,.05), a=d.z/up, x=d.x/up; // hits on a ceiling plane
  float lz=mod(uRS.z+a*11.6+26.667,53.333)-26.667, lx=x*11.6+7.; o+=uRL*exp(-(lz*lz*.30+lx*lx*.22)/(1.+rough*8.))*step(.05,d.y)*(1.-uRH.z);
  float tz=mod(uRS.w+a*5.2+4.5,9.)-4.5, tx=abs(x*5.2)-3.1; o=mix(o,o*.45+vec3(1.,.93,.80)*1.5*exp(-(tz*tz*.55+tx*tx*2.6)/(1.+rough*6.))*step(.05,d.y),uRH.z);
  return o; }
`;
  const moving = m => { const prev = m.onBeforeCompile, key = m.customProgramCacheKey.call(m); m.onBeforeCompile = (sh, r) => { prev?.call(m, sh, r); Object.assign(sh.uniforms, ride);
    const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment, k = chunk.lastIndexOf('return envMapColor.rgb * envMapIntensity;', chunk.indexOf('getIBLAnisotropyRadiance') > 0 ? chunk.indexOf('getIBLAnisotropyRadiance') : undefined);
    if (k < 0) return; sh.fragmentShader = sh.fragmentShader.replace('#include <envmap_physical_pars_fragment>', () => RIDE + chunk.slice(0, k) + 'return street( envMapColor.rgb, reflectVec, roughness ) * envMapIntensity;' + chunk.slice(k + 41)); }; m.customProgramCacheKey = () => key + 'ride'; return m; };
  moving(M.paint); moving(M.carbon); moving(M.metal);
  const SILVER = 0xc9cdd2, STEEL = 0x8d9298, ANOD = 0xd00a16, DKM = 0x2a2c30, GOLD = 0xe09a22, BLK = 0x1d1f22;
  const tintBy = (g, f) => { tint(g, 0); const p = g.attributes.position.array, c = g.attributes.color.array, k = new THREE.Color(); for (let i = 0; i < c.length; i += 3) { k.set(f(p[i], p[i + 1], p[i + 2])); c[i] = k.r; c[i + 1] = k.g; c[i + 2] = k.b; } return g; };
  const uvBy = (g, k, l) => { const u = g.attributes.uv.array; for (let i = 0; i < u.length; i += 2) { u[i] *= k; u[i + 1] *= l; } g.userData.uv = true; return g; };
  // Who keeps a part: 0 every bike, 1 and 2 some of the special cockpits, 9 only the race cockpit. Merged meshes are sorted by it, so a special cockpit just draws a shorter range.
  let own = 9; const Bk = {}, St = {}; const add = (o, m, ...g) => { for (const x of g) x.userData.own = own; (o[m] ||= []).push(...g); };

  /* ===== tank, seat, frame ===== */
  add(Bk, 'paint', surf(88, 56, tankP, { flip: true, uv: (u, v, o) => tankUV(o) }));
  const onTank = (x, vz, lift = 0) => { let lo = .5, hi = .75; const o = V(); for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; tankP(m, vz, o); if (o.x < abs(x)) lo = m; else hi = m; } o.x = x; o.y += lift; return o; };
  { // front mounting tab: seam line, grommet, bolt
    const p = onTank(0, .165, 0), n = V(0, .93, -.36);
    add(Bk, 'rubber', orient(lathe([[.0105, -.003], [.0105, .0012], [.009, .0026], [.0068, .0026], [.0068, .0008], [.0001, .0008]], 24), p, n));
    add(Bk, 'metal', tint(orient(bolt(.0062, .0046), p, n), SILVER));
    for (const x of [-.082, .082]) { const b = onTank(x, .13, -.0004); add(Bk, 'metal', tint(orient(bolt(.0046, .0030), b, V(x * 2, .93, -.3)), GOLD)); }
    // quick-release filler: machined flange, knurled collar, flip lever with a red latch
    const c = onTank(0, .55, -.0015), up = V(0, 1, .03), Q = g => orient(g, c, up);
    add(Bk, 'metal', tint(Q(lathe([[.0445, -.004], [.0445, .0030], [.0430, .0046], [.0345, .0046], [.0338, .0030]], 60)), BLK), tint(Q(lathe([[.0447, .0026], [.0436, .0048], [.0424, .0050]], 60)), SILVER));
    add(Bk, 'metal', tint(Q(lathe([[.0325, .002], [.0325, .0078], [.0315, .0090], [.0292, .0092]], 84, (t, r) => r > .031 ? r - .0011 * smooth(-.1, .5, cos(t * 28)) : r)), 0x3a3d42), tint(Q(lathe([[.0292, .0092], [.0282, .0104], [.0262, .0104], [.0252, .0088]], 56)), SILVER), tint(Q(lathe([[.0252, .0088], [.0130, .0088], [.0118, .0098], [.0001, .0098]], 48)), BLK));
    add(Bk, 'metal', tint(Q(rbox(.0150, .0052, .044, .0022, 3).translate(0, .0118, .002)), SILVER), tint(Q(rbox(.0156, .0050, .0125, .0020, 3).translate(0, .0124, .0245)), ANOD), tint(Q(lathe([[.0052, .012], [.0052, .0152], [.0040, .0160], [.0001, .0160]], 20).translate(0, 0, -.016)), GOLD));
    for (let i = 0; i < 6; i++) { const a = (i + .5) / 6 * 2 * PI; add(Bk, 'metal', tint(orient(bolt(.0032, .0024), c.clone().add(V(.0390 * cos(a), .0044, .0390 * sin(a))), up), GOLD)); }
  }
  own = 0; add(Bk, 'plastic', surf(16, 8, (u, v, o) => { const z = lerp(.16, .62, v), w = lerp(.075, .15, smooth(0, .5, v)), a = (u * 2 - 1) * 1.75; o.set(w * sign(sin(a)) * pow(abs(sin(a)), .7), lerp(.845, .87, v) - .02 * sin(v * PI) - .09 * (1 - sign(cos(a)) * pow(abs(cos(a)), .6)), z); }, { flip: true })); // seat
  // twin-spar frame, headstock, steering damper-ish cross piece
  for (const s of [-1, 1]) {
    own = 1; add(Bk, 'alloy', sweep([V(s * .03, .865, -.405), V(s * .088, .855, -.385), V(s * .152, .835, -.31), V(s * .19, .80, -.19), V(s * .2, .74, -.03), V(s * .17, .67, .14)], t => [lerp(.034, .024, t), lerp(.045, .05, t), 5], { seg: 22, rad: 18, round: .02 })); own = 9;
    // satin side cover between frame and fairing, with a sculpted groove
    const A = [[0, .205, .955, -.50], [.3, .262, .885, -.38], [.62, .296, .795, -.23], [1, .30, .67, .04]], B = [[0, .152, .915, -.455], [.3, .160, .890, -.335], [.62, .196, .86, -.2], [1, .21, .77, .06]];
    add(Bk, 'carbon', surf(22, 24, (u, v, o) => { const k = u, b = .02 * sin(PI * pow(k, .8)), g = .006 * exp(-(((k - .36 - .1 * v) / .035) ** 2)) * smooth(.05, .2, v) * smooth(1, .9, v), d = u > .9 ? (u - .9) * .6 : 0, d2 = u < .08 ? (.08 - u) * .7 : 0; o.set(s * (key(B, v, 1) + (key(A, v, 1) - key(B, v, 1)) * k), key(B, v, 2) + (key(A, v, 2) - key(B, v, 2)) * k + b - g - d - d2, key(B, v, 3) + (key(A, v, 3) - key(B, v, 3)) * k); }, { flip: s > 0, uv: (u, v) => [u * 1.35, v * 7.4] }));
    { const L = []; for (let i = 0; i <= 20; i++) { const v = .03 + i / 20 * .94, k = .83; L.push(V(s * lerp(key(B, v, 1), key(A, v, 1), k), lerp(key(B, v, 2), key(A, v, 2), k) + .0108, lerp(key(B, v, 3), key(A, v, 3), k))); } add(Bk, 'metal', tint(sweep(L, t => [.0019 * smooth(0, .1, t), .0012, 3], { seg: 30, rad: 6 }), ANOD)); }
    for (const [v, k] of [[.16, .72], [.72, .7]]) { const p = V(s * lerp(key(B, v, 1), key(A, v, 1), k - .12), lerp(key(B, v, 2), key(A, v, 2), k - .12) + .0155, lerp(key(B, v, 3), key(A, v, 3), k)); add(Bk, 'metal', tint(orient(bolt(.0055, .0035), p, V(s * .45, .85, 0)), SILVER)); }
  }
  // satin cover between headstock and tank lip
  own = 0; add(Bk, 'plastic', surf(24, 12, (u, v, o) => { const x = (u * 2 - 1), z = lerp(-.352, -.255, v) + .05 * x * x; o.set(x * lerp(.095, .135, v), .918 + .018 * v - .05 * pow(abs(x), 3) - .02 * pow(1 - v, 3) - .003 * exp(-(((v - .45) / .06) ** 2)), z); }, { flip: true }));
  add(Bk, 'alloy', orient(lathe([[.040, -.12], [.040, -.012], [.0385, -.008], [.034, -.008]], 32), V(0, .945, -.392), V(0, .978, .21)));

  own = 1; { // rotary-valve steering damper tucked behind the stem
    const p = V(.004, .9545, -.3265), d = V(1, 0, 0), D = (P, n, c, m) => add(Bk, 'metal', tint(orient(lathe(P, n, m), p, d), c));
    D([[.0001, -.062], [.0088, -.062], [.0104, -.060], [.0104, -.050], [.0096, -.049]], 24, GOLD); D([[.0096, -.049], [.0096, .036]], 24, 0x1a1b1e); D([[.0098, -.012], [.0098, .010]], 24, ANOD); D([[.0096, .036], [.0106, .037], [.0106, .046], [.0090, .048], [.0045, .048]], 24, GOLD); D([[.0040, .046], [.0040, .080]], 14, 0xe4e7ea); D([[.0001, .078], [.0072, .078], [.0072, .088], [.0001, .088]], 14, BLK);
    D([[.0102, -.070], [.0112, -.069], [.0112, -.0635], [.0100, -.0625]], 40, SILVER, (t, r) => r > .0105 ? r - .0007 * smooth(0, .4, cos(t * 18)) : r);
  }

  /* ===== inner tub: closes everything under the bars ===== */
  own = 9; add(Bk, 'carbon', surf(28, 28, (u, v, o) => { const z = lerp(-.965, .15, v), x = u * 2 - 1, w = key(EDGE, z, 1) - .004, ye = key(EDGE, z, 2) - .006, yb = key(TUBY, z, 1); o.set(x * w, yb + (ye - yb) * pow(abs(x), lerp(3, 4.5, smooth(-.7, -.45, z))), z); }, { flip: true }));

  /* ===== red fairing shoulders and flanks ===== */
  const PROF = [[0, -.013, -.012], [.1, -.009, -.002], [.2, 0, .0025], [.32, .010, 0], [.45, .019, -.012], [.6, .027, -.045], [.8, .032, -.14], [1, .0, -.34]];
  for (const s of [-1, 1]) for (const [m, za, zb, seg] of [['plastic', -.968, -.758, 10], ['paint', -.7565, -.455, 34], ['plastic', -.4535, .15, 20]]) add(Bk, m, surf(18, seg, (u, v, o) => { const z = lerp(za, zb, v) + .03 * (u - .3) * (zb < 0 ? v : 1 - v), w = key(EDGE, z, 1), y = key(EDGE, z, 2), sh = 1 + 1.5 * exp(-(((z + .69) / .07) ** 2)); o.set(s * max(0, w + key(PROF, u, 1) * (u > .2 ? sh : 1)), y + key(PROF, u, 2), z); }, { flip: s > 0, uv: m === 'paint' ? (u, v, o) => lipUV(u, o.z) : null }));
  // brackets tying shoulders to the dash, with fasteners
  for (const s of [-1, 1]) {
    add(Bk, 'carbon', sweep([V(s * .262, 1.0, -.645), V(s * .205, 1.008, -.64), V(s * .15, .998, -.615), V(s * .112, .975, -.585)], t => [.026 - .006 * sin(t * PI), .007, 3.4], { seg: 12, rad: 12, round: .008 }));
    for (const [x, z] of [[.232, -.632], [.192, -.622]]) add(Bk, 'metal', tint(orient(bolt(.0058, .005), V(s * x, 1.0125, z), V(0, .93, .36)), x > .2 ? SILVER : STEEL));
  }

  // ram-air duct each side: honeycomb mesh in a red-edged carbon mouth
  for (const s of [-1, 1]) {
    const q = [V(.148, .950, -.572), V(.258, .966, -.590), V(.272, .905, -.482), V(.176, .884, -.470)], at2 = (a, b, h = 0) => { const p = q[0].clone().multiplyScalar((1 - a) * (1 - b)).addScaledVector(q[1], a * (1 - b)).addScaledVector(q[2], a * b).addScaledVector(q[3], (1 - a) * b); p.y += h - .012 * sin(PI * a) * sin(PI * b); p.x *= s; return p; };
    add(Bk, 'rubber', surf(8, 8, (u, v, o) => o.copy(at2(u, v, -.010)), { flip: s > 0 }));
    const wire = (a, b, c, d) => { const g = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(at2(a, b), at2((a + c) / 2, (b + d) / 2), at2(c, d)), 3, .0011, 4); add(Bk, 'metal', tint(g, 0x9a9ea4)); };
    for (let c = -.9; c < .95; c += .15) { wire(max(0, c), max(0, -c), min(1, 1 + c), min(1, 1 - c)); const e = c + 1; wire(max(0, e - 1), min(1, e), min(1, e), max(0, e - 1)); }
    const loop = (h, e) => { const L = []; for (const [a, b, c, d] of [[0, 0, 1, 0], [1, 0, 1, 1], [1, 1, 0, 1], [0, 1, 0, 0]]) for (let i = 1; i < 8; i++) { const t = i / 8, x = lerp(a, c, t), y = lerp(b, d, t); L.push(at2(.5 + (x - .5) * e, .5 + (y - .5) * e, h)); } L.push(L[0].clone()); return L; };
    add(Bk, 'carbon', sweep(loop(-.001, 1.09), () => [.0072, .0055, 3], { seg: 44, rad: 9, cap: false })); add(Bk, 'metal', tint(sweep(loop(.0035, .985), () => [.0016, .0016, 2], { seg: 44, rad: 5, cap: false }), ANOD));
    for (const [a, b] of [[-.035, -.03], [1.035, -.03], [1.035, 1.03], [-.035, 1.03]]) add(Bk, 'metal', tint(orient(bolt(.0042, .003), at2(a, b, .0035), V(0, .85, .5)), GOLD));
  }

  /* ===== dash housing (local frame: +z faces the rider) ===== */
  {
    const m = new THREE.Matrix4().compose(V(0, 1.03, -.58), new THREE.Quaternion().setFromEuler(new THREE.Euler(-.75, 0, 0)), V(1, 1, 1));
    const poly = (P, r) => { const s = new THREE.Shape(), n = P.length; for (let i = 0; i < n; i++) { const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n], l1 = hypot(a[0] - b[0], a[1] - b[1]), l2 = hypot(c[0] - b[0], c[1] - b[1]), q = min(r, l1 * .45, l2 * .45), x1 = b[0] + (a[0] - b[0]) * q / l1, y1 = b[1] + (a[1] - b[1]) * q / l1, x2 = b[0] + (c[0] - b[0]) * q / l2, y2 = b[1] + (c[1] - b[1]) * q / l2; i ? s.lineTo(x1, y1) : s.moveTo(x1, y1); s.quadraticCurveTo(b[0], b[1], x2, y2); } s.closePath(); return s; };
    const out = [[-.128, -.026], [-.104, -.070], [.104, -.070], [.128, -.026], [.128, .050], [.106, .079], [-.106, .079], [-.128, .050]];
    // smooth ring lofts instead of an extrude: outline -> bevel -> lip -> inner recess, plus a tapering back
    const O = poly(out, .016).getSpacedPoints(96), I = poly([[-.1035, -.060], [.1035, -.060], [.1035, .060], [-.1035, .060]], .007).getSpacedPoints(480);
    const near = O.map(p => { let b = I[0], d = 9; for (const q of I) { const e = (q.x * 1.0 - p.x * .86) ** 2 + (q.y - p.y * .88) ** 2; if (e < d) { d = e; b = q; } } return b; });
    const rows = [[1, -.075, .80], [1, -.03, .97], [1, -.006, 1], [1, .002, 1], [.97, .0052, 1], [.9, .0066, 1], [.25, .0056, 1], [.08, .0046, 1], [0, .002, 1], [0, -.006, 1]];
    add(Bk, 'plastic', surf(96, rows.length - 1, (u, v, o) => { const i = Math.round(u * 96) % 96, r = rows[Math.round(v * (rows.length - 1))], p = O[i], q = near[i]; o.set(lerp(q.x, p.x, r[0]) * r[2], lerp(q.y, p.y, r[0]) * r[2], r[1]); }, { wrap: true }).applyMatrix4(m));
    add(Bk, 'plastic', new THREE.PlaneGeometry(.21, .124).translate(0, 0, -.005).applyMatrix4(m));
    // LED channel for the shift lights (lit by dash.js), then the carbon brow
    add(Bk, 'rubber', rbox(.186, .0078, .004, .0016).translate(0, .0672, .0056).applyMatrix4(m));
    add(Bk, 'carbon', surf(28, 12, (u, v, o) => { const x = u * 2 - 1, k = pow(1 - pow(abs(x), 3.2), .6), a = v * PI * .95; const h = smooth(1, .62, abs(x)); o.set(x * lerp(.098, .118, v), .071 + .036 * h * sin(min(a, PI / 2)) - .05 * smooth(.45, 1, v), .009 - v * .10 + .004 * sin(a)); }).applyMatrix4(m));
  }

  /* ===== windscreen + clear side deflectors ===== */
  const screen = new THREE.Group(); bikeRoot.add(screen);
  const r0 = V(), b0 = V();
  const paintGlass = (g, f) => { const uv = g.attributes.uv.array, n = uv.length / 2, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const c = f(uv[i * 2], uv[i * 2 + 1]); a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const bubble = surf(72, 40, (u, v, o) => {
    const x = u * 2 - 1; rimP(x, r0); baseP(x, b0); const k = sin(PI * v), c = max(0, cos(x * PI / 2));
    o.lerpVectors(b0, r0, v); o.y += k * (.036 * c + .012 * exp(-((x / .3) ** 2))) + .010 * smooth(.8, 1, v) * c; o.z -= k * (.045 * c + .012 * exp(-((x / .3) ** 2))); o.x += sign(x) * k * .02 * smooth(.3, 1, abs(x));
  }, { flip: true, uv: (u, v) => [u, v] });
  const FO = [[0, .2465, 1.075, -.645], [.12, .262, 1.043, -.632], [.3, .306, 1.004, -.608], [.55, .374, .962, -.573], [.78, .428, .922, -.533], [.92, .458, .888, -.498], [1, .440, .868, -.482]];
  const FI = [[0, .246, 1.066, -.648], [.12, .254, 1.015, -.650], [.3, .280, .975, -.632], [.55, .318, .936, -.590], [.78, .356, .902, -.540], [.92, .388, .876, -.498], [1, .412, .864, -.482]];
  const glassG = [paintGlass(bubble, (u, v) => { const e = pow(smooth(.9, 1, v), 2), s = pow(abs(u * 2 - 1), 8); return [.42 + 1.05 * smooth(.75, .05, v) + e * .9 + s * .5, exp(-(((v - .955) / .018) ** 2)), 1]; })];
  const line = (K, s, n = 30) => Array.from({ length: n + 1 }, (_, i) => V(s * key(K, i / n, 1), key(K, i / n, 2), key(K, i / n, 3)));
  for (const s of [-1, 1]) {
    glassG.push(paintGlass(surf(10, 30, (u, v, o) => { const b = .010 * sin(PI * u) * sin(PI * min(1, v * 1.1)); o.set(s * lerp(key(FI, v, 1), key(FO, v, 1), u), lerp(key(FI, v, 2), key(FO, v, 2), u) + b, lerp(key(FI, v, 3), key(FO, v, 3), u)); }, { flip: s > 0, uv: (u, v) => [u, v] }), (u, v) => [.55 + .5 * pow(abs(u * 2 - 1), 6) + .9 * smooth(.8, 1, v), 1.1 * exp(-(((u - .9) / .06) ** 2)) + .7 * exp(-(((u - .06) / .05) ** 2)) + .6 * smooth(.9, .97, v) + .22 * exp(-(((u - .55 + .3 * v) / .12) ** 2)), 0]));
  }
  // moulded rim: thick dark edge on the arch that thins along the deflectors
  const rimPts = []; for (let i = 0; i <= 64; i++) { const u = lerp(-1, 1, i / 64); rimP(u, r0); rimPts.push(r0.clone().add(V(0, .010 * max(0, cos(u * PI / 2)), 0))); }
  const edge = [];
  edge.push(sweep(rimPts, t => { const k = sin(PI * t); return [lerp(.0017, .0030, k * k), lerp(.0013, .0020, k), 2.6]; }, { seg: 80, rad: 7, cap: false, up: V(0, .6, .8) }));
  for (const s of [-1, 1]) { const P = [...line(FO, s), ...line(FI, s).reverse().slice(1)]; edge.push(sweep(P, t => [t < .5 ? lerp(.0026, .0017, smooth(0, .3, t)) : .0011, t < .5 ? .0018 : .001, 2], { seg: 56, rad: 5, cap: false })); }
  const refl = canvasTex(192, 192, (c, w) => { // curved sky highlights hugging the bubble (uv: x across, y down from the rim)
    c.fillStyle = '#000'; c.fillRect(0, 0, w, w);
    const im = c.getImageData(0, 0, w, w), d = im.data, bump = (x, a, b, e) => smooth(a, a + e, x) * smooth(b, b - e, x);
    for (let y = 0, i = 0; y < w; y++) for (let x = 0; x < w; x++, i += 4) { const u = x / w, v = 1 - y / w, L = bump(u, .085 + .05 * (1 - v), .155 + .07 * (1 - v), .022) * smooth(.22, .5, v) * smooth(.97, .75, v), l = bump(u, .175 + .075 * (1 - v), .186 + .08 * (1 - v), .006) * smooth(.3, .5, v) * smooth(.93, .8, v), R = bump(u, .84 - .09 * (1 - v), .925 - .04 * (1 - v), .035) * smooth(.3, .7, v) * smooth(.97, .85, v), A = exp(-(((v - .86 - .06 * cos((u - .5) * 3)) / .035) ** 2)) * bump(u, .28, .70, .18); const k = L * .34 + l * .34 + R * .16 + A * .16; d[i] = k * 235; d[i + 1] = k * 245; d[i + 2] = k * 255; }
    c.putImageData(im, 0, 0);
  });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1c1d1e, roughness: .06, metalness: 0, transparent: true, opacity: .4, vertexColors: true, side: THREE.DoubleSide, depthWrite: false, premultipliedAlpha: true, emissive: 0xffffff, emissiveMap: refl, emissiveIntensity: .28 });
  glass.forceSinglePass = true;
  const glint = { value: .06 };
  glass.onBeforeCompile = sh => { sh.uniforms.uGlint = glint; // specular is added at full strength over a thin tint; more opaque at grazing angles and at the moulded edge
    sh.fragmentShader = 'uniform float uGlint;\n' + sh.fragmentShader.replace('#include <color_fragment>', '').replace('#include <opaque_fragment>', `
      float gf = pow(1. - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0., 1.), 3.);
      float ga = clamp(opacity * vColor.r + gf * .34 + vColor.g * .1, 0., .92);
      vec3 gs = reflectedLight.directSpecular * .6 + reflectedLight.indirectSpecular * (1.9 + 1.6 * vColor.g + gf) + emissive * vColor.g * uGlint;
      gl_FragColor = vec4((reflectedLight.directDiffuse * .5 + reflectedLight.indirectDiffuse) * ga + gs + totalEmissiveRadiance * vColor.b + reflectedLight.indirectDiffuse * vColor.g * 9., ga);`).replace('#include <premultiplied_alpha_fragment>', '');
  };
  moving(glass); const glassMesh = new THREE.Mesh(mergeGeometries(glassG), glass); glassMesh.renderOrder = 5; screen.add(glassMesh);
  // screen base strip and its bolts
  const baseLine = []; for (let i = 0; i <= 30; i++) { baseP(lerp(-1, 1, i / 30), b0); baseLine.push(b0.clone().add(V(0, -.002, 0))); }
  add(Bk, 'plastic', sweep(baseLine, () => [.012, .005, 3], { seg: 36, rad: 6 }));
  for (const u of [-.93, -.78, .78, .93]) { baseP(u, b0); rimP(u, r0); b0.lerp(r0, .2); add(Bk, 'metal', tint(orient(bolt(.0055, .004), b0, V(u * .8, .6, .3)), DKM)); }

  /* ===== mirror stalks: slim winglets ===== */
  for (const s of [-1, 1]) {
    add(Bk, 'plastic', sweep([V(s * .234, 1.022, -.674), V(s * .262, 1.040, -.670), V(s * .292, 1.050, -.667), V(s * .312, 1.0535, -.667)], t => [lerp(.027, .0155, t), lerp(.011, .0056, t), 2.8], { seg: 14, rad: 14, round: .008 }));
    add(Bk, 'carbon', sweep([V(s * .280, 1.0515, -.668), V(s * .35, 1.0585, -.674), V(s * .43, 1.066, -.674), V(s * .495, 1.0735, -.664), V(s * .528, 1.0835, -.655)], t => [lerp(.0195, .0065, pow(t, 1.5)), lerp(.0042, .0017, t), 2.1], { seg: 30, rad: 12, round: .010 }));
    add(Bk, 'metal', tint(sweep([V(s * .3, 1.0545, -.6865), V(s * .36, 1.0605, -.690), V(s * .43, 1.0675, -.6865), V(s * .49, 1.074, -.675)], t => [.0014, .0010, 2], { seg: 16, rad: 5 }), ANOD));
    add(Bk, 'metal', tint(orient(bolt(.0042, .003), V(s * .283, 1.0565, -.662), V(0, 1, .2)), GOLD));
  }

  /* ===== triple clamp (local plane frame: h along the clamp normal, origin at the stem) ===== */
  const TILT = .2, cm = new THREE.Matrix4().compose(V(0, .976, -.385), new THREE.Quaternion().setFromEuler(new THREE.Euler(TILT, 0, 0)), V(1, 1, 1)), CN = V(0, cos(TILT), sin(TILT));
  const C = (g) => g.applyMatrix4(cm), at = (g, x, h, z) => C(g.translate(x, h, z));
  const FX = .105, FZ = -.037, BR = .0425;
  const circ = (ax, r) => { const d = ax - FX; return d * d < r * r ? sqrt(r * r - d * d) : 0; };
  const cFront = x => { const a = abs(x), c = circ(a, BR); const plat = lerp(-.139, -.062, smooth(.040, .078, a)) + .010 * smooth(.02, .05, a) * smooth(.06, .045, a); return a > FX ? FZ - c : smin(FZ - c, plat, .012); };
  const cRear = x => { const a = abs(x), c = circ(a, BR); const web = a < .036 ? sqrt(max(0, .0385 ** 2 - a * a * .55)) : 0, ln = lerp(.036, -.022, smooth(.012, .075, a)); return a > FX ? FZ + c : smax(FZ + c - (a < .07 ? .03 : 0), max(ln, web * .98), .008); };
  const ridge = a => -.047 + max(0, a - .024) * .82;
  const cTop = (x, z) => {
    const a = abs(x), d = z - ridge(a);
    let h = -.0062 * smooth(-.0042, .0042, d) * smooth(.092, .070, a) + .0012 * exp(-((d + .007) ** 2) / .00003) * smooth(.095, .07, a);
    const rf = hypot(a - FX, z - FZ); h += .0022 * smooth(BR + .003, BR - .002, rf); h -= .0035 * smooth(.046, .062, rf) * smooth(-.05, -.07, z) * smooth(.03, .06, a);
    h += .003 * smooth(.036, .031, hypot(x + .04, z + .098)); return h;
  };
  const CW = 1024, CH = 640, cpx = x => (x + .155) / .31 * CW, cpz = z => (z + .148) / .19375 * CH, clampUV = o => [cpx(o.x) / CW, 1 - cpz(o.z) / CH];
  let SPEC = ctx.bikes.BIKES[0]; const STOCK = { body: '#3b3e43', cut: '#e8ecf0', plate: '#9c0a12', of: '#e2a23a' }; let SKIN = STOCK;
  // the other cockpits' clamps on the same sheet: a brushed base, pockets, edge lines, engraving
  const CLAMP = {
    naked(c, T) { T.base('#8f959b', '.34'); c.fillStyle = T.K('#26282c', 'rgb(0,150,120)', '#5c5c5c'); for (const sx of [-1, 1]) { T.pocket([[.030, -.060], [.050, -.066], [.066, -.046], [.058, -.030]], sx, '#26282c'); T.pocket([[.036, -.014], [.052, -.022], [.066, -.010], [.048, .004]], sx, '#26282c'); }
      T.lines([[-.070, -.026], [-.028, .030], [.028, .030], [.070, -.026]], T.K(T.hex(SPEC.col.anod), 'rgb(0,80,230)', '#707070'), 1.5, false); T.ring(.0300, .9); T.ring(.0325, .4);
      c.fillStyle = T.K('#2b2d31', 'rgb(0,120,150)', '#808080'); c.fillRect(0, 526, 340, 114); c.textAlign = 'center'; c.textBaseline = 'middle'; c.letterSpacing = '4px'; c.font = 'italic 900 66px "Helvetica Neue",Arial,sans-serif'; c.fillStyle = T.K('#f2f4f6', 'rgb(0,90,120)', '#5a5a5a'); const [a, b] = SPEC.name.split(' '), w = c.measureText(a + ' ').width, z = c.measureText(b).width; c.textAlign = 'left'; const k = min(1, 290 / (w + z)); c.save(); c.translate(170 - (w + z) / 2 * k, 584); c.scale(k, 1); c.fillText(a, 0, 0); c.fillStyle = T.K(T.hex(SPEC.col.accent), 'rgb(0,90,160)', '#5a5a5a'); c.fillText(b, w, 0); c.restore(); c.letterSpacing = '0px'; },
    retro(c, T) { T.base('#c4c7ca', '.30', 2600); for (const sx of [-1, 1]) { c.fillStyle = T.K('#17191b', 'rgb(0,170,60)', '#4a4a4a'); c.beginPath(); c.arc(cpx(sx * .056), cpz(-.030), 34, 0, 7); c.fill(); c.lineWidth = 6; c.strokeStyle = T.K('#c9964a', 'rgb(0,70,250)', '#9a9a9a'); c.stroke(); }
      T.ring(.0345, 1.1, T.K('#c9964a', 'rgb(0,70,250)', '#8c8c8c')); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = T.K('#1c1a16', 'rgb(0,170,60)', '#4c4c4c'); c.font = 'italic 700 34px Georgia,"Times New Roman",serif'; c.letterSpacing = '3px'; c.fillText(SPEC.name.split(' ')[0].replace(/(.)(.*)/, (q, a, b) => a + b.toLowerCase()), cpx(0), cpz(-.0545)); c.letterSpacing = '0px'; },
    stealth(c, T) { T.base('#1b1d22', '.62', 500, 120); const V1 = T.K(T.hex(SPEC.col.accent), 'rgb(0,80,120)', '#808080'), D = '#101216'; for (const sx of [-1, 1]) { T.pocket([[.036, -.086], [.060, -.066], [.058, -.040], [.040, -.052]], sx, D, '#3a3d46'); T.pocket([[.036, -.014], [.066, -.022], [.052, .000]], sx, D, '#3a3d46'); T.lines([[sx * .144, -.040], [sx * .120, -.0755], [sx * .063, -.0685], [sx * .034, -.092], [0, -.1035]], V1, .55, false); }
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = T.K('#8f93a3', 'rgb(0,110,120)', '#6a6a6a'); c.font = '700 26px "Helvetica Neue",Arial,sans-serif'; c.letterSpacing = '9px'; c.fillText(SPEC.name, cpx(.002), cpz(-.0545)); c.letterSpacing = '0px'; T.ring(.0275, .5, V1); },
  };
  const clampPaint = (c, md) => { // md 0 colour, 1 ORM, 2 height
    if (CLAMP[SPEC.cockpit]) { const K = (a, b, h) => [a, b, h][md], MM = CW / 310, path = (P, sx = 1, close = true) => { c.beginPath(); for (const [x, z] of P) c.lineTo(cpx(x * sx), cpz(z)); if (close) c.closePath(); }, hex = h => '#' + h.toString(16).padStart(6, '0'); c.lineJoin = 'round';
      const cut = K('#eef1f3', 'rgb(0,60,255)', '#808080');
      CLAMP[SPEC.cockpit](c, { K, hex, base(col, ro, n = 1500, me = 255) { c.fillStyle = K(col, `rgb(0,${ro * 255 | 0},${me})`, '#808080'); c.fillRect(0, 0, CW, CH); if (md < 2) { const R = rng(31); c.lineWidth = .8; for (let i = 0; i < n; i++) { c.strokeStyle = md ? `rgba(0,${40 + R() * 140 | 0},${me},.25)` : `rgba(${R() > .5 ? '255,255,255' : '0,0,0'},.07)`; const x = R() * CW, y = R() * CH; c.beginPath(); c.moveTo(x - 60, y); c.lineTo(x + 60 + R() * 60, y); c.stroke(); } } },
        pocket(P, sx, col, edge = cut) { path(P, sx); c.fillStyle = K(col, 'rgb(0,165,90)', '#3c3c3c'); c.fill(); c.lineWidth = 1.1 * MM; c.strokeStyle = K(edge, 'rgb(0,72,255)', '#707070'); c.stroke(); }, lines(P, col, w, close) { path(P, 1, close); c.lineWidth = w * MM; c.strokeStyle = col; c.stroke(); }, ring(r, w, col = cut) { c.beginPath(); c.arc(cpx(0), cpz(0), r * 1000 * MM, 0, 7); c.lineWidth = w * MM; c.strokeStyle = col; c.stroke(); } }); return; }
    const K = (a, b, h) => [a, b, h][md], MM = CW / 310, BODY = K(SKIN.body, 'rgb(0,132,150)', '#808080'), CUT = K(SKIN.cut, 'rgb(0,72,255)', '#808080'), DARK = K('#15161a', 'rgb(0,165,90)', '#3c3c3c'), INK = K('#f2f4f6', 'rgb(0,110,120)', '#5a5a5a');
    c.fillStyle = BODY; c.fillRect(0, 0, CW, CH); c.lineJoin = c.lineCap = 'round';
    if (md < 2) { const R = rng(31); for (let i = 0; i < 1500; i++) { c.strokeStyle = md ? `rgba(0,${60 + R() * 140 | 0},150,.25)` : `rgba(${R() > .5 ? '255,255,255' : '0,0,0'},.05)`; c.lineWidth = .8; const x = R() * CW, y = R() * CH, l = 20 + R() * 90; c.beginPath(); c.moveTo(x, y); c.lineTo(x + l, y); c.stroke(); } } // linear grain
    const out = new Path2D(), xe = FX + BR - .0006, N = 260, xs = i => { const k = i / N * 2 - 1; return xe * sin(k * PI / 2); };
    for (let i = 0; i <= N; i++) { const x = xs(i); out.lineTo(cpx(x), cpz(cFront(x))); } for (let i = N; i >= 0; i--) { const x = xs(i); out.lineTo(cpx(x), cpz(cRear(x))); } out.closePath();
    const poly = (P, sx = 1) => { const p = new Path2D(), n = P.length, q = P.map(a => [cpx(a[0] * sx), cpz(a[1])]); p.moveTo((q[0][0] + q[n - 1][0]) / 2, (q[0][1] + q[n - 1][1]) / 2); for (let i = 0; i < n; i++) { const b = q[i], d = q[(i + 1) % n]; p.arcTo(b[0], b[1], (b[0] + d[0]) / 2, (b[1] + d[1]) / 2, 3.2 * MM); } p.closePath(); return p; };
    const pocket = p => { if (md === 2) { for (let i = 0; i < 6; i++) { c.save(); c.clip(p); c.fillStyle = 'rgb(60,60,60)'; if (!i) c.fill(p); c.strokeStyle = `rgb(${70 + i * 10},${70 + i * 10},${70 + i * 10})`; c.lineWidth = (6 - i) * 1.5; c.stroke(p); c.restore(); } return; } c.fillStyle = DARK; c.fill(p); c.save(); c.clip(p); c.lineWidth = .9; c.strokeStyle = K('rgba(150,155,165,.28)', 'rgba(0,70,200,.5)'); for (let y = 0; y < CH; y += 4) { c.beginPath(); c.moveTo(0, y); c.lineTo(CW, y - 90); c.stroke(); } c.restore(); c.strokeStyle = CUT; c.lineWidth = 1.15 * MM; c.stroke(p); };
    for (const sx of [-1, 1]) { pocket(poly([[.0345, -.0585], [.0505, -.0665], [.0600, -.0520], [.0575, -.0275], [.0400, -.0415]], sx)); pocket(poly([[.0425, -.0080], [.0555, .0005], [.0640, -.0060], [.0560, -.0125], [.0480, -.0170]], sx)); }
    if (md < 2) {
      c.strokeStyle = CUT; c.lineWidth = .95 * MM; c.beginPath(); for (let i = -40; i <= 40; i++) { const a = abs(i) / 40 * .066; c.lineTo(cpx(sign(i) * a), cpz(ridge(a) + .0044)); } c.stroke(); // ridge break
      for (const [r, w] of [[.0268, .8], [.0292, .35]]) { c.lineWidth = w * MM; c.beginPath(); c.arc(cpx(0), cpz(0), r * 1000 * MM, 0, 7); c.stroke(); }
      c.save(); c.clip(out); c.strokeStyle = CUT; c.lineWidth = 5.2 * MM; c.stroke(out); c.strokeStyle = BODY; c.lineWidth = 2.2 * MM; c.stroke(out); c.restore();
    }
    // engraving: wordmark across the bridge, limited-run plate beside the ignition
    const F = '"Helvetica Neue",Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = SKIN.ink ? K(SKIN.ink, 'rgb(0,120,60)') : INK; c.font = `italic 900 ${11 * MM}px ${F}`; c.letterSpacing = '3px'; if (SPEC.name.length > 8) c.font = `italic 900 ${9 * MM}px ${F}`; c.fillText(SPEC.name, cpx(.0005), cpz(-.0575)); c.letterSpacing = '0px';
    const x0 = cpx(-.0045), y0 = cpz(-.1265), w = 43 * MM, h = 45 * MM;
    c.fillStyle = K(SKIN.plate, 'rgb(0,95,235)', '#a0a0a0'); c.beginPath(); c.roundRect(x0, y0, w, h, 3 * MM); c.fill(); c.fillStyle = K('#0d0e10', 'rgb(0,120,90)', '#909090'); c.beginPath(); c.roundRect(x0 + 1.1 * MM, y0 + 1.1 * MM, w - 2.2 * MM, h - 2.2 * MM, 2.2 * MM); c.fill();
    c.fillStyle = INK; c.font = `italic 900 ${23 * MM}px ${F}`; c.fillText(SPEC.num, x0 + w / 2 - 3, y0 + 17 * MM); c.fillStyle = K(SKIN.of, 'rgb(0,90,230)', '#6a6a6a'); c.font = `800 ${9.6 * MM}px ${F}`; c.fillText('OF 300', x0 + w / 2, y0 + 35 * MM);
  };
  const hc = document.createElement('canvas'); { hc.width = CW; hc.height = CH; clampPaint(hc.getContext('2d', { willReadFrequently: true }), 2);
    M.clamp = new THREE.MeshStandardMaterial({ map: canvasTex(CW, CH, c => clampPaint(c, 0)), roughnessMap: canvasTex(CW, CH, c => clampPaint(c, 1), { srgb: false }), roughness: 1, metalness: 1, normalMap: normalFrom(hc, 5), normalScale: new THREE.Vector2(.8, .8), vertexColors: true, envMapIntensity: 1.2 }); M.clamp.metalnessMap = M.clamp.roughnessMap; }
  {
    const M1 = 44, prof = []; // section parameters: [across -1..1, which face]
    for (let i = 0; i <= M1; i++) prof.push([lerp(-1, 1, i / M1), 0]);
    for (let i = 1; i <= 5; i++) prof.push([1, i / 5]); prof.push([1, 1.5], [.9, 2], [0, 2], [-.9, 2], [-1, 1.5]); for (let i = 5; i >= 1; i--) prof.push([-1, i / 5]);
    const n = prof.length, X = FX + BR - .0004;
    add(St, 'clamp', C(surf(n, 92, (u, v, o) => {
      const q = prof[Math.round(u * n) % n], k = v * 2 - 1, x = X * (abs(k) < .78 ? k * .955 : sign(k) * lerp(.7449, 1, sin((abs(k) - .78) / .22 * PI / 2))), f = cFront(x), r = cRear(x), half = max(.0004, (r - f) / 2), mid = (r + f) / 2, b = min(.0042, half);
      let z, h; const s = q[0], e = q[1];
      if (e === 0) { const t = (s + 1) / 2, wd = 2 * (half - b), rg = clamp((ridge(abs(x)) - f - b) / (wd + 1e-6), .15, .88); z = f + b + wd * (t < .5 ? t * 2 * rg : rg + (t - .5) * 2 * (1 - rg)); h = cTop(x, z); } else if (e <= 1) { const a = e * PI / 2; z = mid + sign(s) * (half - b + b * sin(a)); h = cTop(x, mid + sign(s) * (half - b)) - b * (1 - cos(a)); } else if (e === 1.5) { z = mid + sign(s) * half; h = -.024; } else { z = mid + s * (half - .003); h = -.028; }
      o.set(x, h, z);
    }, { wrap: true, uv: (u, v, o) => clampUV(o) })));
  }
  for (const s of [-1, 1]) {
    // pinch lugs behind each fork
    add(St, 'alloy', C(sweep([V(s * .112, -.012, -.010), V(s * .1335, -.012, .0075)], () => [.0105, .011, 3], { seg: 6, rad: 18, round: .0105 })));
    add(St, 'metal', at(tint(lathe([[.0068, 0], [.0068, .0032], [.0058, .0042], [.0034, .0042], [.0034, .001], [.0001, .001]], 18), SILVER), s * .1325, -.0015, .0062));
    // fork cap: spun aluminium with wrench flats, grooves, dark centre
    const flats = (t, r) => { if (r < .0280) return r; const a = ((t + PI / 6) % (PI / 3)) - PI / 6; return min(r, (.0296 + (r - .0296) * .35) / cos(a)); };
    own = 1; const cap = (g, c) => add(St, 'metal', at(typeof c === 'function' ? tintBy(g, c) : tint(g, c), s * FX, .0025, FZ));
    cap(lathe([[.0318, -.004], [.0318, .0052], [.0302, .0074], [.0290, .0080], [.0246, .0080], [.0240, .0072]], 72, flats), GOLD);
    const tick = (n, a, b) => (x, y, z) => { const t = (Math.atan2(z, x) + PI) / (2 * PI) * n; return abs(t - Math.round(t)) < .17 ? a : b; };
    cap(surf(144, 1, (u, v, o) => { const r = lerp(.0240, .0188, v), t = u * 2 * PI; o.set(r * cos(t), .0072 - .0008 * v, -r * sin(t)); }, { wrap: true }), tick(24, 0xf4f5f6, 0x101114)); // click marks
    cap(lathe([[.0186, .004], [.0186, .0112], [.0176, .0124], [.0116, .0124], [.0108, .0112]], 72, (t, r) => r > .0180 ? r - .0011 * smooth(-.1, .6, cos(t * 18)) : r), s > 0 ? 0x24262a : 0x24262a);
    cap(lathe([[.0106, .009], [.0106, .0146], [.0096, .0158], [.0001, .0158]], 6), GOLD);
    cap(rbox(.0022, .0014, .0060, .0004, 1).translate(0, .0127, -.0146).applyMatrix4(new THREE.Matrix4().makeRotationY(s * .7)), s > 0 ? ANOD : 0xf0f2f4);
    cap(lathe([[.0030, .0156], [.0030, .0166], [.0022, .0168], [.0001, .0160]], 14), 0x33363b);
    own = 9; if (s < 0) { add(St, 'plastic', C(sweep([V(-FX + .014, .0125, FZ - .012), V(-FX + .021, .0125, FZ - .024), V(-FX + .024, .009, FZ - .032)], () => [.0048, .0036, 3], { seg: 8, rad: 10, round: .003 }))); } // damping lead plug
    // fork leg and clip-on clamp below
    const ax = V(0, cos(.41), sin(.41)), top = V(s * FX, .985, -.42);
    own = 0; add(St, 'metal', tint(orient(lathe([[.0275, -.42], [.0275, -.02]], 32), top, ax), 0x6f7378)); own = 9;
    add(St, 'alloy', orient(lathe([[.0285, -.079], [.0355, -.077], [.0365, -.075], [.0365, -.043], [.0355, -.041], [.0285, -.040]], 40), top, ax));
  }
  // stem nut: red anodised castellated ring, bright bore, hollow
  own = 1; {
    const notch = (t, r) => r > .0205 ? r - .0026 * smooth(.45, .70, cos(t * 8)) : r;
    add(St, 'metal', at(tint(lathe([[.0232, 0], [.0232, .0068], [.0218, .0086], [.0200, .0094], [.0152, .0094], [.0143, .0080]], 96, notch), ANOD), 0, -.0062, 0));
    for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * 2 * PI; add(St, 'metal', at(tint(lathe([[.0021, 0], [.0014, .0008], [.0001, .0010]], 8), 0x3a0408), .0178 * cos(a), .0028, .0178 * sin(a))); }
    add(St, 'metal', at(tint(lathe([[.0146, .003], [.0146, .0098], [.0138, .0108], [.0098, .0108], [.0088, .0098], [.0086, -.004]], 48), 0xdfe3e6), 0, -.0062, 0));
    add(St, 'rubber', at(lathe([[.0087, .004], [.0087, -.05], [.0001, -.05]].map(p => [p[0], p[1]]), 24).scale(1, 1, 1), 0, -.0062, 0));
    add(St, 'metal', at(tint(lathe([[.0372, 0], [.0372, .0035], [.0355, .0045], [.030, .0045]], 48), SILVER), 0, -.0375, .002));
    add(St, 'alloy', at(lathe([[.0355, -.05], [.0362, -.0375]], 40), 0, 0, .002));
  }
  // ignition barrel + key
  own = 9; {
    const x = -.040, z = -.098;
    add(St, 'plastic', at(lathe([[.0300, -.012], [.0300, .0035], [.0290, .0050], [.0262, .0052], [.0255, .0040], [.0246, .0040], [.0240, .0085], [.0228, .0105], [.0165, .0105], [.0152, .0085], [.0148, .0060]], 56), x, .001, z));
    add(St, 'metal', at(tint(lathe([[.0150, .0055], [.0148, .0076], [.0140, .0082], [.0001, .0082]], 36), 0xb9bdc2), x, .001, z));
    const K = new THREE.Matrix4().compose(V(x, .008, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(-.12, .42, .06)), V(1, 1, 1)), k = g => C(g.applyMatrix4(K));
    add(St, 'metal', k(tint(rbox(.0085, .012, .0028, .0008, 2).translate(0, .005, 0), SILVER)), k(tint(rbox(.0125, .009, .0062, .0012, 2).translate(0, .0135, 0), 0xd9dce0)));
    add(St, 'plastic', k(rbox(.0205, .0165, .0088, .0038, 3).translate(0, .0232, 0)));
  }

  /* ===== brake reservoir ===== */
  own = 2; {
    const p = V(.137, 1.004, -.474), ax = V(.03, .985, .15);
    add(St, 'amber', orient(lathe([[.0001, 0], [.020, 0], [.0235, .002], [.0262, .008], [.0285, .036], [.0288, .040]], 48), p, ax));
    add(St, 'parts', tint(orient(lathe([[.0001, .002], [.021, .002], [.0238, .008], [.0252, .026], [.0001, .026]], 32), p, ax), 0x1c0a03)); // fluid
    const rib = (t, r) => r > .0312 ? r - .0016 * smooth(-.2, .7, cos(t * 16)) : r;
    add(St, 'rubber', orient(lathe([[.0290, .0335], [.0325, .0345], [.0340, .0365], [.0340, .0475], [.0330, .0505], [.0305, .0522], [.0262, .0526], [.0254, .0510], [.0236, .0510], [.0228, .0526], [.0095, .0530], [.0088, .0520], [.0001, .0520]], 80, rib), p, ax));
    for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * PI; add(St, 'rubber', orient(rbox(.0032, .0010, .0085, .0004, 1).translate(0, .0530, .0168).rotateY(a), p, ax)); }
    add(St, 'metal', tint(orient(rbox(.0085, .030, .0022, .0009, 2).translate(-.0105, .0385, .0336), p, ax), SILVER), tint(orient(rbox(.0085, .0022, .012, .0009, 2).translate(-.0105, .0535, .0285), p, ax), SILVER));
    add(St, 'metal', tint(orient(bolt(.0042, .004), p.clone().add(V(-.0100, .012, .038)), V(-.15, .2, 1)), STEEL));
    add(St, 'alloy', sweep([V(.137, .998, -.476), V(.150, .990, -.468), V(.168, .980, -.455), V(.176, .972, -.440)], () => [.0095, .0045, 3], { seg: 14, rad: 12, round: .006 }));
  }

  /* ===== clip-ons, grips, switchgear ===== */
  const levers = [], icons = [], ICO = ['off', 'start', 'mode', 'beam', 'turn', 'horn', 'pm', 'solid'];
  const quad = (w, h, m, cell, c) => { const g = new THREE.PlaneGeometry(w, h).applyMatrix4(m), u = g.attributes.uv.array; for (let i = 0; i < 8; i += 2) { u[i] = (cell % 4 + lerp(.04, .96, u[i])) / 4; u[i + 1] = 1 - ((cell >> 2) + 1 - lerp(.04, .96, u[i + 1])) / 2; } g.userData.uv = true; icons.push(tint(g, c)); };
  for (const s of [-1, 1]) {
    const G0 = V(s * .29, .945, -.385), AX = V(s * .14, -.03, .05).normalize(), on = d => G0.clone().addScaledVector(AX, d), Z = V(0, 0, 1).addScaledVector(AX, -AX.z).normalize(), Y = V().crossVectors(Z, AX).multiplyScalar(s).normalize(); // Y ~ up, Z ~ toward the rider
    const B = new THREE.Matrix4().makeBasis(V().crossVectors(Y, Z), Y, Z), frame = d => B.clone().setPosition(on(d)), P = (d, y, z) => on(d).addScaledVector(Y, y).addScaledVector(Z, z);
    const L = (prof, seg, d = 0, mod) => orient(lathe(prof, seg, mod), on(d), AX);
    own = 9; add(St, 'alloy', L([[.0112, -.178], [.0112, .15]], 24));
    // boss where the bar meets the fork clamp
    add(St, 'alloy', sweep([P(-.170, -.016, .004), P(-.150, -.004, 0), P(-.125, 0, 0)], t => [lerp(.017, .0145, t), lerp(.017, .0145, t), 2.6], { seg: 6, rad: 16, round: .004 }));
    add(St, 'metal', tint(orient(bolt(.0052, .005), P(-.150, .0165, .004), Y), STEEL));
    // rubber grip: ring ridges, flange, end
    own = 0;
    const gp = [[.0215, .002], [.0225, .0035], [.0225, .0065], [.0178, .0085]]; for (let d = .011; d < .139; d += .0072) gp.push([.0165, d], [.0174, d + .0014], [.0174, d + .0046], [.0165, d + .0060]); gp.push([.0176, .1425], [.0165, .1455], [.012, .1465]);
    add(St, 'rubber', L(gp, 16));
    // bar-end weight
    add(St, 'alloy', L([[.0125, .146], [.0162, .1475], [.0170, .150], [.0170, .158], [.0152, .1595], [.0152, .1625], [.0168, .164], [.0160, .180], [.0135, .184], [.0052, .184], [.0052, .180], [.0001, .180]], 32));
    add(St, 'metal', tint(L([[.0050, .179], [.0050, .1835], [.0001, .1835]], 14), STEEL));
    // switch pod: two shells with a seam, buttons facing the rider
    const pod = (d, w, r, n = 3) => sweep([on(d - w / 2), on(d + w / 2)], t => [r * (1 - .10 * abs(t - .5)), r * 1.06 * (1 - .10 * abs(t - .5)), n], { seg: 4, rad: 22, up: Y, round: .006 });
    add(St, 'plastic', pod(-.019, .036, .0222), pod(-.052, .027, .0205)); add(St, 'rubber', L([[.0232, -.0372], [.0232, -.0362]], 24));
    const btn = (d, y, z, w, h, t, c, mat = 'parts') => { const g = rbox(w, h, t, min(w, h, t) * .32, 1).applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.atan2(y, z))); add(St, mat, tint(g.applyMatrix4(new THREE.Matrix4().makeTranslation(0, y, z)).applyMatrix4(frame(d)), c)); };
    const ico = (d, y, z, t, w, h, cell, c) => quad(w, h, frame(d).multiply(new THREE.Matrix4().makeTranslation(0, y, z)).multiply(new THREE.Matrix4().makeRotationX(-Math.atan2(y, z))).multiply(new THREE.Matrix4().makeTranslation(0, 0, t / 2 + .0007)), cell, c);
    add(St, 'metal', tint(L([[.0232, -.0008], [.0238, .0002], [.0238, .0022], [.0230, .0032]], 40), ANOD));
    if (s > 0) {
      btn(-.019, .0170, .0178, .015, .014, .009, 0xb00d14); ico(-.019, .0170, .0178, .009, .0125, .0125, 0, 0xffffff); ico(-.020, .0045, .0228, .006, .0105, .0105, 1, 0xffffff); ico(-.052, .0165, .0150, .007, .0088, .0088, 2, 0x8fe4ff); ico(-.052, .0035, .0215, .006, .0088, .0088, 6, 0x8fe4ff); btn(-.020, .0045, .0228, .013, .009, .006, 0x2c2d30); btn(-.021, .0245, .0050, .016, .009, .006, 0x26272a); btn(-.052, .0165, .0150, .0095, .008, .007, 0x3b3d41); btn(-.052, .0035, .0215, .010, .008, .006, 0x2a2b2e);
    } else {
      btn(-.017, .0180, .0168, .011, .010, .009, 0xb00d14); btn(-.030, .0165, .0178, .008, .009, .008, 0x4a4c50); btn(-.018, .0060, .0230, .014, .008, .008, 0x2c2d31); btn(-.031, .0045, .0230, .007, .008, .008, 0x54565b); btn(-.024, -.007, .0225, .020, .007, .007, 0x242528); btn(-.050, .0165, .0150, .012, .008, .008, 0x35373a); btn(-.050, .0035, .0218, .012, .011, .007, 0x1c1d20); ico(-.017, .0180, .0168, .009, .0105, .0105, 4, 0xffffff); ico(-.030, .0165, .0178, .008, .0085, .0085, 3, 0x86b8ff); ico(-.018, .0060, .0230, .008, .0105, .0105, 4, 0x9dffb0); ico(-.050, .0165, .0150, .008, .0095, .0095, 2, 0x8fe4ff); ico(-.050, .0035, .0218, .007, .0100, .0100, 6, 0x8fe4ff); ico(-.024, -.007, .0225, .007, .0085, .0085, 5, 0xffffff); btn(-.018, .0245, .003, .018, .008, .007, 0x222326);
      add(St, 'rubber', orient(lathe([[.0110, -.0055], [.0122, -.004], [.0122, .004], [.0110, .0055]], 60, (t, r) => r - .0009 * smooth(0, .5, cos(t * 20))), P(-.0385, .003, .0185), AX)); // menu wheel
    }
    // lever perch / radial master cylinder
    const pd = -.082;
    add(St, 'alloy', sweep([on(pd - .012), on(pd + .012)], () => [.0205, .0205, 2.4], { seg: 2, rad: 20, round: .004 }), sweep([P(pd, .004, -.012), P(pd + .012, .006, -.036), P(pd + .026, .004, -.056)], t => [lerp(.015, .011, t), lerp(.013, .010, t), 3], { seg: 7, rad: 12, up: Y, round: .006 }));
    for (const z of [-.0085, .0085]) add(St, 'metal', tint(orient(bolt(.0036, .004), P(pd + z * .9, .0195, .006), Y), STEEL));
    if (s > 0) { add(St, 'alloy', orient(lathe([[.0001, -.034], [.0085, -.034], [.0108, -.031], [.0112, .016], [.0098, .020], [.0001, .020]], 24), P(pd - .010, .010, -.026), V().copy(Z).addScaledVector(AX, -.35))); add(St, 'metal', tint(orient(lathe([[.0068, 0], [.0068, .006], [.0052, .008], [.0001, .008]], 6), P(pd - .004, .010, -.062), V().copy(Z).multiplyScalar(-1)), ANOD)); }
    else add(St, 'metal', tint(orient(lathe([[.0062, -.012], [.0072, -.010], [.0072, .004], [.0050, .010], [.0001, .010]], 20, (t, r) => r - .0005 * smooth(0, .4, cos(t * 14))), P(pd - .004, .006, -.052), V().copy(AX).multiplyScalar(-1)), STEEL)); // clutch adjuster
    // lever: forged blade, pivot, ball end. Own group so it can be squeezed
    const pv = P(pd + .026, .004, -.056), lv = [P(pd + .020, .004, -.058), P(-.030, .005, -.068), P(.020, .003, -.071), P(.075, .001, -.064), P(.118, 0, -.056), P(.146, .001, -.056)];
    const J = P(-.012, .005, -.0695), lvM = [
      tint(sweep([lv[0], lv[1], J.clone().addScaledVector(AX, -.006)], t => [lerp(.0105, .0074, t), lerp(.0068, .0060, t), 3.4], { seg: 14, rad: 14, up: Y, round: .004 }), BLK),
      tint(sweep([J.clone().addScaledVector(AX, .002), lv[2], lv[3], lv[4], lv[5]], t => [t > .93 ? .0074 : lerp(.0078, .0060, smooth(0, .6, t)), t > .93 ? .0066 : lerp(.0058, .0046, t), 3], { seg: 24, rad: 12, up: Y, round: .006 }), BLK),
      tint(orient(lathe([[.0088, -.0076], [.0092, -.0070], [.0092, .0070], [.0086, .0078], [.0040, .0078], [.0036, .0062], [.0001, .0062]], 24), J, Y), ANOD), // folding joint
      tint(orient(lathe([[.0096, 0], [.0096, .0030], [.0082, .0044], [.0040, .0044], [.0036, .0016], [.0001, .0016]], 24), pv.clone().addScaledVector(Y, .0075), Y), SILVER),
      tint(orient(lathe([[.0001, -.007], [.0082, -.007], [.0090, -.006], [.0090, .006], [.0080, .0074], [.0001, .0074]], 40, (t, r) => r > .0085 ? r - .0010 * smooth(-.2, .5, cos(t * 12)) : r), P(pd + .032, .0045, -.0735), Z), ANOD), // reach adjuster
      ...[.045, .052, .059].map(d => tint(sweep([P(d - .001, .0052, -.0745), P(d + .001, .0052, -.0605)], () => [.0011, .0007, 2], { seg: 2, rad: 6, round: .001, up: Y }), SILVER))];
    const grp = new THREE.Group(), off = pv; for (const g of lvM) g.translate(-off.x, -off.y, -off.z);
    levers.push({ grp, pv, axis: Y.clone(), s, metal: merge(lvM) });
  }

  /* ===== hoses and cables ===== */
  const cable = [];
  cable.push(tube([V(.137, 1.004, -.476), V(.152, .985, -.490), V(.176, .970, -.488), V(.212, .976, -.448)], .0048, 22, 9)); // reservoir -> master
  cable.push(tube([V(.214, .977, -.462), V(.206, .980, -.492), V(.176, .985, -.528), V(.120, .955, -.545), V(.070, .90, -.50), V(.058, .82, -.46)], .0042, 30, 8)); // brake line
  cable.push(tube([V(-.209, .967, -.460), V(-.172, .990, -.500), V(-.120, .970, -.538), V(-.066, .91, -.50), V(-.050, .82, -.45)], .0040, 30, 8)); // clutch cable
  cable.push(tube([V(.232, .950, -.402), V(.190, .938, -.398), V(.160, .930, -.41), V(.140, .90, -.44), V(.09, .85, -.45)], .0036, 24, 7), tube([V(-.232, .950, -.402), V(-.190, .934, -.396), V(-.160, .925, -.41), V(-.140, .90, -.44), V(-.09, .85, -.45)], .0044, 24, 7));
  cable.push(tube([V(-.086, .998, -.452), V(-.090, 1.006, -.478), V(-.074, 1.002, -.502), V(-.062, .985, -.51), V(-.055, .95, -.50)], .0022, 24, 7)); // damping lead
  const braid = [cable[0], cable[1], cable[2]]; for (const g of cable) { const b = braid.includes(g); uvBy(g, b ? 9 : 3, b ? .75 : .3); tint(g, 0xffffff); const c = g.attributes.color.array, k = b ? 3.6 : .55; for (let i = 0; i < c.length; i++) c[i] *= k; }
  const union = (p, d, c) => { const g = lathe([[.0052, -.009], [.0066, -.008], [.0066, .003], [.0054, .005], [.0054, .012], [.0046, .013]], 6); add(St, 'metal', tint(orient(g, p, d), c)); };
  own = 0; union(V(.209, .978, -.470), V(-.35, .25, -1), ANOD); union(V(-.206, .969, -.466), V(.45, .3, -1), ANOD); own = 2; union(V(.152, .985, -.490), V(.9, -.4, 0), 0x2456c8); own = 0; union(V(.118, .953, -.545), V(-1, -.8, .4), GOLD); union(V(-.118, .968, -.538), V(1, -.8, .4), GOLD);
  const loom = [tube([V(.048, .955, -.375), V(.055, .93, -.352), V(.058, .915, -.33), V(.072, .89, -.31)], .0036, 16, 8), tube([V(.060, .958, -.385), V(.068, .93, -.355), V(.078, .905, -.335), V(.10, .88, -.31)], .0024, 16, 7), tube([V(-.05, .95, -.38), V(-.062, .925, -.35), V(-.085, .90, -.33), V(-.12, .87, -.31)], .0032, 16, 8), tube([V(-.2, .84, -.46), V(-.12, .86, -.50), V(0, .85, -.52), V(.12, .86, -.50), V(.2, .84, -.46)], .009, 30, 10)];
  add(Bk, 'rubber', ...loom.slice(0, 3)); own = 9; add(Bk, 'rubber', loom[3]); own = 0; add(Bk, 'metal', tint(orient(lathe([[.0052, 0], [.0052, .014], [.0042, .016], [.0036, .016]], 14), V(.0565, .922, -.341), V(-.1, .75, -.6)), SILVER));

  /* ===== merge, bake, build meshes ===== */
  const meshes = [], jobs = [];
  const sorted = L => { L = [...L].sort((a, b) => a.userData.own - b.userData.own); const cut = [0, 0, 0]; for (const g of L) for (let k = g.userData.own; k < 3; k++) cut[k] += g.index ? g.index.count : g.attributes.position.count; const q = merge(L); q.userData.cut = cut; return q; };
  const queue = (parent, set) => { for (const m in set) jobs.push([parent, m, sorted(set[m])]); };
  cable.forEach((g, i) => { g.userData.own = i === 0 ? 2 : i === 5 ? 9 : 0; });
  queue(bikeRoot, Bk); queue(bars, St); const cab = sorted(cable), rimG = merge(edge); jobs.push([bars, 'carbon', cab], [screen, 'plastic', rimG]);
  for (const l of levers) for (const g of [l.metal]) g.translate(l.pv.x, l.pv.y, l.pv.z);
  const tinted = tagTints([...jobs.map(j => j[2]).filter(g => g !== cab), ...levers.map(l => l.metal)], levers.map(l => l.metal), { anod: ANOD, trim: GOLD, mesh: 0x9a9ea4, dim: 0x3a0408 }, BLK);
  bakeAO([...jobs.map(j => j[2]), ...levers.map(l => l.metal)]); tinted.ready();
  const mk = (parent, m, g) => { const o = new THREE.Mesh(g, M[m]); o.castShadow = m !== 'amber'; o.receiveShadow = true; o.frustumCulled = false; parent.add(o); meshes.push(o); return o; };
  let cabM; const shared = []; for (const [p, m, g] of jobs) { const o = mk(p, m, g); if (g.userData.cut) shared.push(o); if (g === cab) cabM = o; if (m === 'amber') o.renderOrder = 2; }
  for (const l of levers) { for (const g of [l.metal]) g.translate(-l.pv.x, -l.pv.y, -l.pv.z); l.grp.position.copy(l.pv); bars.add(l.grp); mk(l.grp, 'metal', l.metal); }
  glassMesh.frustumCulled = false; let haloN = 0;
  { const g = new THREE.RingGeometry(.0254, .0266, 40); g.rotateX(-PI / 2).translate(-.040, .0066, -.098); C(g); const u = g.attributes.uv.array; for (let i = 0; i < u.length; i += 2) { u[i] = .875; u[i + 1] = .25; } g.userData.uv = true; icons.push(tint(g, 0xff2010)); haloN = g.attributes.position.count; } // halo around the ignition
  const icoTex = canvasTex(512, 256, c => {
    c.fillStyle = '#000'; c.fillRect(0, 0, 512, 256); c.strokeStyle = c.fillStyle = '#fff'; c.lineWidth = 11; c.lineCap = c.lineJoin = 'round'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const D = { off() { c.beginPath(); c.arc(0, 0, 34, 0, 7); c.stroke(); c.beginPath(); c.moveTo(-23, 23); c.lineTo(23, -23); c.stroke(); }, start() { c.beginPath(); c.arc(0, 2, 32, -1.0, 4.15); c.stroke(); c.beginPath(); c.moveTo(0, -38); c.lineTo(0, -4); c.stroke(); }, mode() { c.font = 'italic 900 78px Arial'; c.fillText('M', -3, 5); }, beam() { c.beginPath(); c.moveTo(6, -30); c.quadraticCurveTo(46, 0, 6, 30); c.closePath(); c.fill(); for (let i = -1; i < 2; i++) { c.beginPath(); c.moveTo(-10, i * 20); c.lineTo(-42, i * 20); c.stroke(); } }, turn() { for (const q of [-1, 1]) { c.beginPath(); c.moveTo(q * 48, 0); c.lineTo(q * 14, -27); c.lineTo(q * 14, 27); c.closePath(); c.fill(); } }, horn() { c.beginPath(); c.moveTo(-34, -10); c.lineTo(-10, -10); c.lineTo(26, -32); c.lineTo(26, 32); c.lineTo(-10, 10); c.lineTo(-34, 10); c.closePath(); c.fill(); }, pm() { c.beginPath(); c.moveTo(0, -44); c.lineTo(26, -14); c.lineTo(-26, -14); c.closePath(); c.moveTo(0, 44); c.lineTo(26, 14); c.lineTo(-26, 14); c.closePath(); c.fill(); }, solid() { c.fillRect(-64, -64, 128, 128); } };
    ICO.forEach((n, i) => { c.save(); c.translate(64 + (i % 4) * 128, 64 + (i >> 2) * 128); D[n](); c.restore(); });
  });
  const icoMat = new THREE.MeshBasicMaterial({ map: icoTex, vertexColors: true, toneMapped: false, fog: false, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const icoMesh = new THREE.Mesh(mergeGeometries(icons.map(g => { for (const n in g.attributes) if (!['position', 'normal', 'uv', 'color'].includes(n)) g.deleteAttribute(n); return g; })), icoMat); icoMesh.renderOrder = 3; icoMesh.frustumCulled = false; bars.add(icoMesh); meshes.push(icoMesh);

  /* ===== extras other bikes wear: neon edges, fins, a second pair of wings, light under the belly ===== */
  const neonU = { uA: { value: new THREE.Color(0) }, uB: { value: new THREE.Color(0) }, uT: { value: 0 }, uGain: { value: 0 } };
  const neonMat = new THREE.ShaderMaterial({ uniforms: neonU, toneMapped: false, fog: false, vertexShader: 'varying vec2 vU;varying float vF; void main(){ vU=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vF=abs(dot(normalize(normalMatrix*normal),normalize(mv.xyz))); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'varying vec2 vU;varying float vF;uniform vec3 uA,uB;uniform float uT,uGain; void main(){ float p=fract(vU.x*1.5-uT); float run=smoothstep(.0,.35,p)*smoothstep(.5,.36,p); vec3 c=mix(uA,uB,smoothstep(.1,.9,vU.x)); gl_FragColor=vec4((c*(.55+.45*vF)+vec3(.35)*vF*vF*dot(c,vec3(.33)))*uGain*(1.+run*1.3),1.); }' });
  const neonG = [], along = g => { const u = g.attributes.uv.array; g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); return g; }; // TubeGeometry: uv.x runs along the tube
  for (const s of [-1, 1]) { const P = []; for (let i = 0; i <= 22; i++) { const z = lerp(-.915, -.462, i / 22); P.push(V(s * (key(EDGE, z, 1) + .0015), key(EDGE, z, 2) + .0052, z)); } neonG.push(along(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P), 40, .0026, 6))); }
  const neonBody = new THREE.Mesh(mergeGeometries(neonG), neonMat), neonRim = new THREE.Mesh(along(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts.map(p => p.clone().add(V(0, .0034, .0022)))), 80, .0016, 6)), neonMat);
  neonBody.frustumCulled = neonRim.frustumCulled = false; bikeRoot.add(neonBody); screen.add(neonRim); const neonN = [neonBody, neonRim].map(o => [o, o.geometry.index.count]);
  const white = g => { if (!g.userData.uv) boxUV(g); tint(g, 0xffffff); return g; }, fins = new THREE.Group(), wings = new THREE.Group(); bikeRoot.add(fins, wings);
  const blade = (g, m, parent) => { const o = new THREE.Mesh(white(merge(g)), M[m]); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; parent.add(o); return o; };
  { const F = []; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const z = -.735 + i * .066, h = [.030, .040, .036, .026][i], b = V(s * (key(EDGE, z, 1) + .012), key(EDGE, z, 2) - .004, z); // dorsal fins, swept back
      F.push(surf(12, 10, (u, v, o) => { const a = u * 2 * PI, k = pow(1 - v, .8), lx = .0034 * k + .0003, lz = .030 * k + .0006; o.set(b.x + s * (.010 * v) + cos(a) * lx, b.y + h * v, b.z + sin(a) * lz + .034 * v * v); }, { wrap: true, flip: true })); }
    fins.add(blade(F, 'carbon', fins)); }
  let wingM; { const W = []; for (const s of [-1, 1]) { W.push(sweep([V(s * .262, 1.018, -.682), V(s * .33, 1.020, -.690), V(s * .41, 1.030, -.690), V(s * .468, 1.052, -.680)], t => [lerp(.017, .010, t), lerp(.0036, .0018, t), 2.2], { seg: 22, rad: 12, round: .010 }));
      W.push(sweep([V(s * .472, 1.050, -.679), V(s * .479, 1.066, -.673), V(s * .476, 1.078, -.668)], () => [.0135, .0016, 2.4], { seg: 6, rad: 10, round: .008, up: V(0, 0, 1) })); W.push(sweep([V(s * .37, 1.026, -.690), V(s * .372, 1.060, -.676)], () => [.0065, .0012, 2.2], { seg: 3, rad: 8, round: .003, up: V(0, 0, 1) })); }
    wingM = blade(W, 'metal', wings); }
  // underglow: soft light on the asphalt either side of the bike, drawn into the road scene
  const uGlow = { uCol: { value: new THREE.Color(0) }, uT: { value: 0 } };
  const under = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 7.6).rotateX(-PI / 2), new THREE.ShaderMaterial({ uniforms: uGlow, transparent: true, depthWrite: false, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: 'varying vec2 vP; void main(){ vP=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 vP; uniform vec3 uCol; void main(){ float x=max(abs(vP.x)-.28,0.), z=max(abs(vP.y+.55)-1.25,0.); float k=1./(1.+x*x*6.+z*z*1.7); k=max(k*k-.010,0.); gl_FragColor=vec4(uCol*k,0.); }' }));
  under.frustumCulled = false; under.renderOrder = 4; ctx.scene.add(under);

  /* ===== special cockpits: naked, retro, stealth. Built the first time such a bike is chosen, from the same materials.
     paint swatches in the livery sheet (row at y 1224): 0 gloss, 1 satin, 2 chrome, 3 matte (white, take the vertex colour), 4 base, 5 second, 6 accent, 7 black gloss; art strip below ===== */
  const sw = (g, i, c = 0xffffff) => { const p = g.attributes.position, n = p.count, u = new Float32Array(n * 2); for (let k = 0; k < n; k++) { u[k * 2] = (i + .5) / 8 + clamp(p.getX(k) * .1 + p.getY(k) * .02 - .02, -.052, .052); u[k * 2 + 1] = 1 - 1224 / LH + clamp((p.getZ(k) + .45) * .055 + (p.getY(k) - .95) * .03, -.034, .034); } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.userData.uv = true; return tint(g, c); };
  const art = (g, f) => { const p = g.attributes.position, u = new Float32Array(p.count * 2); for (let k = 0; k < p.count; k++) { const q = f(p.getX(k), p.getY(k), p.getZ(k), k); u[k * 2] = q[0]; u[k * 2 + 1] = 1 - lerp(1300, 1532, clamp(q[1], 0, 1)) / LH; } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.userData.uv = true; return tint(g, 0xffffff); };
  const facet = (g, f) => { const u = g.userData.uv, h = g.index ? g.toNonIndexed() : g; h.computeVertexNormals(); h.userData.uv = u; if (f) { const R = rng(f), c = h.attributes.color.array; for (let i = 0; i < c.length; i += 9) { const k = .72 + R() * .56; for (let j = 0; j < 9; j++) c[i + j] *= k; } } return h; };
  const mir = f => { for (const s of [-1, 1]) f(s); };
  // flat polygon outline with softened corners: same number of points for any polygon with the same corners
  const ringPts = (P, r, k = 4) => { const L = [], n = P.length; for (let i = 0; i < n; i++) { const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n], l1 = hypot(a[0] - b[0], a[1] - b[1]), l2 = hypot(c[0] - b[0], c[1] - b[1]), q = min(r, l1 * .4, l2 * .4); for (let j = 0; j <= k; j++) { const t = j / k, e = (1 - t) * (1 - t) * q / l1, f = t * t * q / l2; L.push([b[0] + (a[0] - b[0]) * e + (c[0] - b[0]) * f, b[1] + (a[1] - b[1]) * e + (c[1] - b[1]) * f]); } } return L; };
  const shell = (I, O, rows) => surf(O.length, rows.length - 1, (u, v, o) => { const i = Math.round(u * O.length) % O.length, r = rows[Math.round(v * (rows.length - 1))], p = O[i], q = I[i]; o.set(lerp(q[0], p[0], r[0]) * r[2], lerp(q[1], p[1], r[0]) * r[2], r[1]); }, { wrap: true });
  const faceM = f => new THREE.Matrix4().compose(V(...f.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(f.rot, 0, 0)), V(1, 1, 1));
  // tank from a half profile [x, drop] and stations [z, top, width, depth]. hard: creased between the profile points; otherwise smooth
  function tankFrom(P, T, bow, nu, nv, hard) {
    const n = P.length - 1, PK = P.map((q, i) => [i / n, q[0], q[1]]), cols = []; for (let s = -1; s <= 1; s += 2) for (let i = 0; i <= n; i++) { const a = s < 0 ? n - i : i; if (hard > 1) { cols.push([s, a / n]); if (i > 0 && i < n) cols.push([s, a / n]); } else if (i < n) for (let k = 0; k < nu; k++) cols.push([s, (a + (s < 0 ? -k : k) / nu) / n]); else cols.push([s, a / n]); }
    return surf(cols.length - 1, nv, (u, v, o) => { const [s, t] = cols[Math.round(u * (cols.length - 1))], j = min(n - 1, t * n | 0), w = t * n - j, x = hard ? lerp(P[j][0], P[j + 1][0], w) : key(PK, t, 1), y = hard ? lerp(P[j][1], P[j + 1][1], w) : key(PK, t, 2), kx = key(T, v, 3); o.set(s * x * kx, key(T, v, 2) + y * key(T, v, 4), key(T, v, 1) + bow * (x / .18) ** 2 * (1 - smooth(0, .5, v))); }, { flip: true, uv: (u, v, o) => tankUV(o) });
  }
  const topPlate = (X, front, rear, nx, b = .003) => { const pr = [[0, 0], [.2, 0], [.4, 0], [.6, 0], [.8, 0], [1, 0], [1, 0], [2, -b], [2, -b], [2, -.024], [2, -.024], [-1, -.024], [-1, -.024], [-1, -b], [-1, -b], [0, 0]], n = pr.length; // front -> rear, over the edge and back underneath
    return C(surf(n, nx, (u, v, o) => { const [s, h] = pr[Math.round(u * n) % n], k = v * 2 - 1, x = X * sin(k * PI / 2), f = front(x), r = max(f + .0004, rear(x)), q = min(b, (r - f) / 2.01); o.set(x, h, s === 2 ? r : s === -1 ? f : lerp(f + q, r - q, s)); }, { wrap: true, uv: (u, v, o) => clampUV(o) })); };
  const BG = s => V(s * .29, .945, -.385), BX = s => V(s * .14, -.03, .05).normalize(), onBar = (s, d) => BG(s).addScaledVector(BX(s), d);
  // triangle soup turned toward the rider's eye
  const EYE = V(0, 1.42, .06), seen = L => { const a = V(), b = V(), n = V(), pos = []; for (const t of L) { n.crossVectors(a.subVectors(t[1], t[0]), b.subVectors(t[2], t[0])); const q = n.dot(a.subVectors(EYE, t[0])) < 0 ? [t[0], t[2], t[1]] : t; for (const p of q) pos.push(p.x, p.y, p.z); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g; };

  const BUILD = {
    /* ---- streetfighter: tapered bar on risers, dash on a stalk, slim headlight, orange forks, shrouds beside the tank ---- */
    naked(S, F, U) {
      const c = S.col, OR = c.anod, RAW = 0xaeb3b8, IRON = 0x4a4e54, fr = x => { const a = abs(x), k = circ(a, BR); return a > FX ? FZ - k : min(FZ - k, lerp(-.094, -.052, clamp((a - .03) / .05, 0, 1))); }, re = x => { const a = abs(x), k = circ(a, BR); return a > FX ? FZ + k : max(FZ + k - (a < .07 ? .03 : 0), lerp(.038, -.028, clamp((a - .016) / .062, 0, 1))); };
      add(U, 'clamp', tint(topPlate(FX + BR - .0004, fr, re, 96, .0045), 0xffffff));
      // one-piece bar: fat in the middle, thin at the grips
      const bar = []; for (const [x, y, z] of [[-.2716, .949, -.3916], [-.2346, .9569, -.4048], [-.1977, .9648, -.4180], [-.152, .992, -.434], [-.106, 1.0255, -.4465], [-.055, 1.037, -.452]]) bar.push(V(x, y, z)); bar.push(V(0, 1.037, -.452)); for (let i = 5; i >= 0; i--) bar.push(V(-bar[i].x, bar[i].y, bar[i].z));
      add(U, 'metal', tint(sweep(bar, t => { const r = lerp(.0152, .0112, smooth(.10, .30, abs(t - .5))); return [r, r, 2]; }, { seg: 84, rad: 16, cap: false }), RAW));
      const bm = new THREE.Matrix4().compose(V(0, 1.037, -.452), new THREE.Quaternion().setFromEuler(new THREE.Euler(.62, 0, 0)), V(1, 1, 1)), B = g => g.applyMatrix4(bm);
      add(U, 'metal', tint(B(rbox(.112, .0145, .040, .0035, 2).translate(0, .0125, 0)), 0x3b3e43), tint(B(rbox(.112, .0145, .040, .003, 2).translate(0, -.0085, 0)), OR));
      for (const x of [-.0475, .0475]) for (const z of [-.0145, .0145]) add(U, 'metal', tint(B(orient(bolt(.0044, .0042), V(x, .0195, z), UP)), SILVER));
      { const g = B(new THREE.PlaneGeometry(.080, .029).rotateX(-PI / 2).translate(0, .0201, 0)), u = g.attributes.uv.array; for (let i = 0; i < 8; i += 2) { u[i] = lerp(10, 330, u[i]) / CW; u[i + 1] = 1 - lerp(635, 530, u[i + 1]) / CH; } g.userData.uv = true; add(U, 'clamp', tint(g, 0xffffff)); }
      mir(s => {
        add(U, 'metal', tint(sweep([V(s * .040, .978, -.436), V(s * .040, 1.006, -.446), V(s * .038, 1.030, -.452)], t => [lerp(.0175, .0145, t), lerp(.0185, .0155, t), 4], { seg: 6, rad: 20, round: .003 }), OR));
        const ax = V(0, cos(.41), sin(.41)), top = V(s * FX, .985, -.42); // anodised fork tubes, machined lower clamp
        add(U, 'metal', tint(orient(lathe([[.0292, -.42], [.0292, -.028]], 32), top, ax), OR), tint(orient(lathe([[.0285, -.105], [.0385, -.102], [.0395, -.098], [.0395, -.070], [.0385, -.066], [.0285, -.063]], 36), top, ax), RAW));
        for (const d of [-.096, -.046]) add(U, 'metal', tint(orient(lathe([[.0118, d - .004], [.0136, d - .003], [.0136, d + .003], [.0118, d + .004]], 24), BG(s), BX(s)), OR));
      });
      // dash pod: machined bezel, black body, stalk
      const f = FACE.naked, m = faceM(f), I = ringPts(f.poly, .006), O = ringPts(f.poly.map(([x, y]) => [x + sign(x) * .0085, y + sign(y) * .0085]), .010), Q = g => g.applyMatrix4(m);
      add(F, 'metal', tint(Q(shell(I, O, [[1.15, -.004, 1], [1.15, .001, 1], [1, .0050, 1], [.86, .0060, 1], [.30, .0052, 1], [.12, .0030, 1], [0, .0004, 1]])), 0x5a5e64));
      add(F, 'plastic', tint(Q(shell(I, O, [[1.1, -.050, .55], [1.2, -.040, .80], [1.25, -.020, .97], [1.25, -.003, 1]])), 0xffffff), tint(Q(new THREE.PlaneGeometry(.172, .114).translate(0, 0, -.003)), 0x222222));
      add(F, 'rubber', tint(Q(rbox(.108, .0072, .004, .0015).translate(0, .0592, .0048)), 0xffffff));
      add(F, 'metal', tint(sweep([V(0, 1.040, -.562), V(0, 1.000, -.540), V(0, .972, -.500), V(0, .965, -.47)], t => [lerp(.018, .024, t), .007, 4], { seg: 14, rad: 14, round: .004, up: V(0, .5, 1) }), OR));
      mir(s => add(F, 'metal', tint(sweep([V(s * .052, 1.030, -.585), V(s * .075, 1.000, -.60), V(s * .098, .970, -.60)], () => [.0065, .0045, 3], { seg: 8, rad: 10, round: .003 }), RAW), tint(orient(bolt(.0050, .004), V(s * .098, .9790, -.598), V(0, .9, .4)), SILVER)));
      // headlight housing and the flyscreen lip on it
      const hl = (u, v, o) => { const x = u * 2 - 1, w = key([[0, .132], [.35, .146], [.7, .118], [1, .050]], v, 1), y = key([[0, 1.022], [.3, 1.054], [.65, 1.056], [.88, 1.028], [1, .980]], v, 1), a = abs(x); return o.set(x * w, y - .010 * smooth(.0, .55, a) - .115 * pow(max(0, a - .55) / .45, 1.7) + .005 * exp(-(((a - .52) / .06) ** 2)), lerp(-.605, -.850, v) + .02 * a * a); };
      add(F, 'paint', art(surf(40, 20, hl, { flip: false }), (x, y, z) => [.04 + .42 * (x + .150) / .30, (z + .855) / .255]));
      add(F, 'plastic', tint(surf(24, 4, (u, v, o) => { hl(u, 0, o); o.y -= v * .06; o.x *= 1 - .1 * v; o.z -= v * .03; }, { flip: false }), 0xffffff));
      const lip = (u, v, o) => { const x = u * 2 - 1, w = lerp(.092, .068, v); return o.set(x * w, lerp(1.046, 1.138, v) - .016 * x * x * (.4 + v) - .010 * pow(abs(x), 8) * v, lerp(-.800, -.705, v) + .032 * x * x); };
      add(F, 'carbon', tint(surf(24, 8, lip, { flip: false, uv: (u, v) => [u * 2.2, v * 1.6] }), 0xffffff));
      { const L = [], o = V(); for (let i = 0; i <= 8; i++) L.push(lip(0, i / 8, o).clone()); for (let i = 1; i <= 24; i++) L.push(lip(i / 24, 1, o).clone()); for (let i = 7; i >= 0; i--) L.push(lip(1, i / 8, o).clone()); add(F, 'metal', tint(sweep(L, () => [.0021, .0021, 2], { seg: 60, rad: 6, cap: false }), OR)); }
      // tank with hard muscle lines, side shrouds, filler
      const T = [[0, -.292, .868, .80, .55], [.05, -.300, .915, .86, .7], [.1, -.296, .944, .90, .85], [.18, -.262, .963, .95, 1], [.34, -.19, .980, 1, 1.05], [.55, -.08, .984, 1, 1.1], [.76, .07, .955, .82, 1.1], [.9, .19, .902, .56, 1], [1, .27, .848, .48, .8]];
      add(F, 'paint', tint(tankFrom([[0, -.003], [.046, -.003], [.066, .003], [.112, .015], [.160, -.022], [.192, -.092], [.160, -.19]], T, .055, 5, 44, 2), 0xffffff));
      mir(s => {
        const sh = [[.150, .930, -.262], [.205, .934, -.388], [.196, .905, -.512], [.232, .888, -.440], [.236, .868, -.330], [.196, .872, -.215], [.212, .800, -.440], [.216, .770, -.320], [.186, .790, -.21]].map(p => V(p[0] * s, p[1], p[2]));
        const tri = [[0, 1, 4], [0, 4, 5], [1, 3, 4], [1, 2, 3], [3, 6, 4], [2, 6, 3], [4, 6, 7], [4, 7, 5], [5, 7, 8]], g = seen(tri.map(t => t.map(i => sh[i])));
        add(F, 'paint', art(g, (x, y, z) => [.54 + .42 * (z + .52) / .32, (.95 - y) / .19]));
        add(F, 'metal', tint(sweep([sh[0], sh[1], sh[2]].map(p => p.clone().add(V(0, .0015, 0))), () => [.0020, .0016, 2], { seg: 24, rad: 6 }), OR)); add(F, 'metal', tint(orient(bolt(.0055, .004), sh[1].clone().lerp(sh[4], .42).lerp(sh[0], .2).add(V(0, .002, 0)), V(s * .7, .8, .1)), SILVER));
        // trellis tube frame running back under the tank
        add(F, 'metal', tint(tube([V(s * .05, .915, -.40), V(s * .125, .885, -.345), V(s * .186, .835, -.20), V(s * .205, .76, .0)], .0125, 26, 9), OR), tint(tube([V(s * .06, .82, -.43), V(s * .15, .79, -.33), V(s * .195, .75, -.18), V(s * .205, .68, 0)], .0115, 22, 9), OR), tint(tube([V(s * .125, .885, -.345), V(s * .16, .82, -.30), V(s * .185, .755, -.20)], .009, 10, 7), OR));
      });
      add(F, 'plastic', tint(rbox(.30, .22, .50, .03).translate(0, .66, -.16), 0x9a9a9a), tint(rbox(.33, .24, .035, .006).rotateX(-.30).translate(0, .69, -.475), 0x777777));
      { const p = V(0, .9815, -.085), up = V(0, 1, .05); add(F, 'metal', tint(orient(lathe([[.040, -.004], [.040, .003], [.037, .0055], [.030, .0055], [.029, .003], [.0001, .003]], 48), p, up), IRON), tint(orient(rbox(.052, .006, .012, .002).translate(0, .006, 0), p, up), OR)); }
      // throttle cables arc in front of the bar
      for (const [k, a] of [[0, .0034], [.009, .0030]]) add(U, 'parts', tint(tube([V(.236, .944 - k, -.408), V(.214, .985, -.470), V(.160, 1.010 + k, -.520), V(.096, .985 + k, -.530), V(.060, .92, -.49)], a, 34, 7), k ? 0x111214 : 0xf06408));
    },

    /* ---- cafe racer: two round clocks, bubble screen, headlight bucket, chrome bars and bar-end mirrors, strap over the tank ---- */
    retro(S, F, U, X) {
      const c = S.col, BR0 = 0xd9a24a, AL = 0xc6cacd, f = FACE.retro, m = faceM(f), Q = g => g.applyMatrix4(m), ZD = V(0, 0, 1);
      const fr = x => { const a = abs(x), k = circ(a, BR); return a > FX ? FZ - k : smin(FZ - k, lerp(-.078, -.050, smooth(0, .085, a)), .02); }, re = x => { const a = abs(x), k = circ(a, BR); return a > FX ? FZ + k : smax(FZ + k - (a < .07 ? .03 : 0), lerp(.042, -.026, smooth(.004, .082, a)), .02); };
      add(U, 'clamp', tint(topPlate(FX + BR - .0004, fr, re, 96, .004), 0xffffff));
      add(U, 'metal', tint(at(lathe([[.0250, 0], [.0250, .004], [.0225, .0065], [.0205, .0150], [.0180, .0185], [.0001, .0205]], 48), 0, 0, 0), 0xd4d7da)); add(U, 'paint', sw(at(lathe([[.0300, 0], [.0300, .0022], [.0285, .0032], [.0240, .0032]], 48), 0, 0, 0), 2, BR0));
      mir(s => {
        const g = (P, k, col) => add(U, 'paint', sw(at(lathe(P, 48), s * FX, .001, FZ), k, col)); g([[.0315, -.004], [.0315, .0065], [.0295, .0085], [.0260, .0088]], 2, 0xdfe2e5); g([[.0262, .0080], [.0262, .0105], [.0245, .0118], [.0215, .0118], [.0205, .0100]], 2, BR0); g([[.0206, .0095], [.0200, .0135], [.0165, .0175], [.0090, .0200], [.0001, .0208]], 2, 0xe6e9ec);
        // clip-on: polished tube into a ring round the fork leg
        const ax = V(0, cos(.41), sin(.41)), top = V(s * FX, .985, -.42); add(U, 'paint', sw(orient(lathe([[.0285, -.078], [.0360, -.076], [.0372, -.073], [.0372, -.045], [.0360, -.042], [.0285, -.040]], 40), top, ax), 2, 0xc9cdd1), sw(orient(lathe([[.0113, -.186], [.0113, .15]], 28), BG(s), BX(s)), 2, 0xe2e5e8), sw(sweep([onBar(s, -.176).add(V(0, -.014, .003)), onBar(s, -.150)], () => [.0165, .0165, 2.6], { seg: 4, rad: 16, round: .006 }), 2, 0xc9cdd1));
        // bar-end mirror: round, on a bent stalk
        const e = onBar(s, .176), c0 = V(s * .512, .992, -.440), n = V(-s * .34, .74, .62).normalize(); add(U, 'paint', sw(tube([e, onBar(s, .198), V(s * .505, .930, -.350), V(s * .520, .962, -.415), c0.clone().addScaledVector(n, -.012)], .0042, 24, 8), 2, 0xd9dcdf), sw(orient(lathe([[.0001, -.017], [.022, -.0145], [.0385, -.006], [.0415, .000], [.0420, .0025], [.0400, .0048], [.0375, .0040], [.0370, .0018]], 48), c0, n), 2, 0xe2e5e8), sw(orient(lathe([[.0372, .0020], [.0001, .0032]], 48), c0, n), 0, 0x8094a6));
        add(U, 'paint', sw(orient(lathe([[.0126, .168], [.0170, .170], [.0176, .174], [.0176, .182], [.0160, .186], [.0001, .187]], 28), BG(s), BX(s)), 2, BR0));
      });
      // clocks: spun cans, stepped bezels, jewels between them, plate underneath
      mir(s => { const at2 = V(s * f.cx, 0, 0), g = (P, k, col, n = 72) => add(F, 'paint', sw(Q(orient(lathe(P, n), at2, ZD)), k, col)); g([[.0001, -.062], [.026, -.060], [.046, -.046], [.0565, -.026], [.0590, -.006], [.0590, .0015]], 2, 0xd4d8db); g([[.0590, .0010], [.0622, .0020], [.0632, .0050], [.0622, .0082], [.0598, .0096]], 2, 0xf0f2f4); g([[.0598, .0096], [.0582, .0098], [.0572, .0086]], 2, BR0); g([[.0572, .0086], [.0556, .0060], [f.r - .0004, .0006]], 7, 0xffffff); });
      [[.030, 0x18d060], [.0445, 0xffa31a], [-.0365, 0x2a7dff]].forEach(([y, col]) => { const p = V(0, y, -.004); add(F, 'paint', sw(Q(orient(lathe([[.0068, 0], [.0068, .0045], [.0056, .0058], [.0046, .0050]], 24), p, ZD)), 2, 0xe6e8ea), sw(Q(orient(lathe([[.0047, .0044], [.0040, .0068], [.0022, .0082], [.0001, .0086]], 20), p, ZD)), 0, col)); });
      add(F, 'metal', tint(Q(rbox(.150, .078, .006, .0028, 3).translate(0, -.004, -.010)), AL));
      mir(s => add(F, 'metal', tint(sweep([V(s * .040, 1.020, -.545), V(s * .042, 1.002, -.500), V(s * .044, .9925, -.450)], () => [.0105, .0040, 4], { seg: 10, rad: 12, round: .004 }), AL), tint(orient(bolt(.0055, .004), V(s * .044, .9985, -.455), V(0, .98, .2)), BR0)));
      // headlight bucket with a chrome ring, painted like the tank
      const hp = V(0, .990, -.700), hd = V(0, -.06, -1); add(F, 'paint', sw(orient(lathe([[.0001, -.106], [.030, -.102], [.058, -.086], [.080, -.056], [.093, -.014], [.0965, .030]], 56), hp, hd), 4), sw(orient(lathe([[.0965, .028], [.1030, .030], [.1050, .038], [.1040, .050], [.0980, .058]], 56), hp, hd), 2, 0xeef0f2), sw(orient(lathe([[.0948, -.004], [.0972, .001], [.0972, .008], [.0966, .012]], 56), hp, hd), 5));
      mir(s => add(F, 'paint', sw(sweep([V(s * .098, .985, -.700), V(s * .112, .980, -.690), V(s * .118, .950, -.640), V(s * .112, .900, -.52)], () => [.0060, .0110, 3], { seg: 12, rad: 10, round: .004 }), 2, 0xc4c8cc), sw(orient(lathe([[.0001, .012], [.0085, .011], [.0100, .008], [.0100, 0]], 24), V(s * .108, .985, -.700), V(s, .1, 0)), 2, BR0)));
      // small round bubble screen in a polished edge
      const rim = (u, o) => { const a = u * PI / 2, k = max(0, cos(a)); return o.set(.158 * sign(u) * pow(abs(sin(a)), .96), 1.022 + .172 * pow(k, .92), -.640 - .085 * pow(k, .8)); }, base = (u, o) => { const a = u * PI / 2, k = max(0, cos(a)); return o.set(.150 * sin(a), 1.005 - .030 * pow(k, .8), -.660 - .180 * pow(k, .85)); };
      X.glass.push(paintGlass(surf(44, 24, (u, v, o) => { const x = u * 2 - 1; rim(x, r0); base(x, b0); const k = sin(PI * v), q = max(0, cos(x * PI / 2)); o.lerpVectors(b0, r0, v); o.y += k * .034 * q; o.z -= k * .040 * q; o.x += sign(x) * k * .012 * smooth(.3, 1, abs(x)); }, { flip: true, uv: (u, v) => [u, v] }), (u, v) => [.34 + .7 * smooth(.8, .05, v) + .5 * pow(abs(u * 2 - 1), 8), exp(-(((v - .95) / .02) ** 2)), 1]));
      { const L = []; for (let i = 0; i <= 48; i++) L.push(rim(lerp(-1, 1, i / 48), V())); add(F, 'paint', sw(sweep(L, () => [.0030, .0024, 2.4], { seg: 60, rad: 7, up: V(0, .6, .8) }), 2, 0xeceef0)); const N = []; for (let i = 0; i <= 24; i++) N.push(base(lerp(-1, 1, i / 24), V())); add(F, 'paint', sw(sweep(N, () => [.0075, .0040, 3], { seg: 30, rad: 8 }), 2, 0xc4c8cc)); }
      mir(s => { const o = V(); rim(s * .80, r0); base(s * .80, b0); o.lerpVectors(b0, r0, .30); add(F, 'paint', sw(orient(lathe([[.0068, 0], [.0068, .0025], [.0052, .0042], [.0001, .0048]], 20), o, V(-s * .3, .55, .75)), 2, BR0)); });
      // long smooth tank, cream lines, leather strap with a brass buckle
      const TP = [[0, 0], [.045, -.0035], [.090, -.0155], [.132, -.042], [.158, -.090], [.140, -.17]], TT = [[0, -.286, .868, .78, .5], [.05, -.300, .908, .85, .65], [.1, -.302, .935, .89, .8], [.18, -.278, .957, .93, .95], [.34, -.205, .979, 1, 1.05], [.55, -.09, .990, 1.06, 1.1], [.76, .07, .968, .92, 1.1], [.9, .19, .908, .66, 1], [1, .27, .850, .52, .8]];
      add(F, 'paint', tint(tankFrom(TP, TT, .050, 7, 44, 0), 0xffffff));
      const PK = TP.map((q, i) => [i / 5, q[0], q[1]]), onT = (x, v, h) => { let t = 0; for (let i = 0; i < 20; i++) t = clamp(t + (abs(x) / key(TT, v, 3) - key(PK, t, 1)) * 4, 0, 1); return V(x, key(TT, v, 2) + key(PK, t, 2) * key(TT, v, 4) + h, key(TT, v, 1) + .05 * (key(PK, t, 1) / .18) ** 2 * (1 - smooth(0, .5, v))); };
      add(F, 'paint', art(surf(12, 60, (u, v, o) => { const q = u * 2 - 1, a = abs(q); o.copy(onT(q * .0205, lerp(.035, .97, v), a > .95 ? -.001 : .0034 - .0008 * a * a)); }, { flip: true }), (x, y, z, k) => [(Math.floor(k / 13)) / 60, .5 + (k % 13 / 12 - .5) * .9]));
      { const bz = .235, L = []; for (const [x, v] of [[-.029, bz - .022], [.029, bz - .022], [.029, bz + .022], [-.029, bz + .022]]) L.push(onT(x, v, .0062)); const R = []; for (let i = 0; i < 4; i++) for (let k = 1; k < 6; k++) R.push(L[i].clone().lerp(L[(i + 1) % 4], k / 6)); R.push(R[0].clone()); add(F, 'paint', sw(sweep(R, () => [.0027, .0023, 2.6], { seg: 56, rad: 8, cap: false }), 2, BR0), sw(sweep([onT(0, bz - .022, .0085), onT(0, bz, .0100), onT(0, bz + .027, .0075)], () => [.0021, .0016, 2], { seg: 10, rad: 7, round: .002 }), 2, 0xf0d090));
        add(F, 'paint', sw(sweep([-.0225, -.012, 0, .012, .0225].map((x, i) => onT(x, bz + .062, i % 4 ? .0058 : .002)), () => [.0060, .0014, 4], { seg: 14, rad: 8, round: .002, up: V(0, 1, .1) }), 3, 0x8a5226)); }
      { const p = onT(.082, .56, -.004), up = V(.16, 1, .03), g = (P, k, col) => add(F, 'paint', sw(orient(lathe(P, 56), p, up), k, col)); g([[.036, -.004], [.036, .006], [.034, .0085], [.026, .0100], [.0001, .0120]], 2, 0xdfe2e5); add(F, 'paint', sw(orient(rbox(.058, .006, .010, .0025).translate(0, .014, 0), p, up), 2, BR0)); }
      // finned cylinder heads looking out below the tank, polished covers
      mir(s => { const p = V(s * .150, .800, -.285), d = V(s * .86, .50, -.12), P = []; for (let i = 0; i < 7; i++) P.push([.036, i * .0105], [.056 - .002 * i, i * .0105 + .0006], [.056 - .002 * i, i * .0105 + .0036], [.036, i * .0105 + .0045]); add(F, 'metal', tint(orient(lathe(P, 40), p, d), 0x9ba0a5)); add(F, 'paint', sw(orient(lathe([[.044, .070], [.045, .080], [.041, .089], [.028, .095], [.0001, .097]], 40), p, d), 2, 0xd5d8db), sw(orient(lathe([[.0100, .094], [.0100, .100], [.0080, .1025], [.0001, .1025]], 6), p, d), 2, BR0)); });
      add(F, 'plastic', tint(rbox(.25, .24, .52, .04).translate(0, .68, -.13), 0x8a8a8a));
      mir(s => add(F, 'paint', sw(tube([V(s * .045, .905, -.395), V(s * .105, .885, -.345), V(s * .150, .850, -.24), V(s * .165, .80, -.05)], .0125, 24, 9), 7), sw(tube([V(s * .160, .770, -.325), V(s * .205, .715, -.44), V(s * .180, .62, -.50)], .0165, 18, 10), 2, 0x8c8072)));
    },

    /* ---- stealth: everything cut into flat facets, one wide glass blade for a dash, thin lines of light ---- */
    stealth(S, F, U, X) {
      const f = FACE.stealth, m = faceM(f), Q = g => g.applyMatrix4(m), BL = 0xffffff;
      const lin = (a, L) => { if (a <= L[0][0]) return L[0][1]; for (let i = 1; i < L.length; i++) if (a <= L[i][0]) return lerp(L[i - 1][1], L[i][1], (a - L[i - 1][0]) / (L[i][0] - L[i - 1][0])); return L[L.length - 1][1]; };
      const fr = x => { const a = abs(x), k = lin(a, [[0, -.108], [.034, -.096], [.062, -.072], [.118, -.079], [.142, -.058], [.1475, -.037]]); return k; }, re = x => lin(abs(x), [[0, .044], [.020, .040], [.070, -.016], [.112, .006], [.138, -.012], [.1475, -.036]]);
      add(U, 'clamp', tint(topPlate(.1475, fr, re, 110, .004), BL));
      mir(s => { add(U, 'alloy', tint(orient(lathe([[.0112, -.178], [.0112, .15]], 24), BG(s), BX(s)), 0x777777), tint(sweep([onBar(s, -.170).add(V(0, -.016, .004)), onBar(s, -.150), onBar(s, -.118)], t => [lerp(.018, .015, t), lerp(.018, .015, t), 6], { seg: 5, rad: 8, round: .004 }), 0x888888)); });
      // blade: glass flush in a thin satin frame, on two wedge arms
      const I = ringPts(f.poly, .004, 2), O = ringPts(f.poly.map(([x, y]) => [x * 1.032, y * 1.13]), .004, 2);
      add(F, 'paint', sw(facet(Q(shell(I, O, [[1, -.020, .90], [1, -.004, 1], [1, -.004, 1], [.92, .0044, 1], [.92, .0044, 1], [.10, .0036, 1], [0, .0006, 1]]))), 1, 0x17181c), sw(Q(shell(I, O, [[0, -.026, .86], [0, -.0245, .5], [0, -.024, .02]])), 1, 0x0c0d10));
      add(F, 'plastic', tint(Q(new THREE.PlaneGeometry(.37, .08).translate(0, 0, -.004)), 0x111111));
            const both = (tris, i, col, seed) => mir(s => add(F, 'paint', facet(sw(seen(tris.map(t => t.map(p => V(p[0] * s, p[1], p[2])))), i, col), seed)));
      // shoulders and their inner walls, coarse and flat
      const EZ = [-.965, -.86, -.755, -.655, -.565, -.47, -.36, -.22, -.05, .12], eg = (z, k) => key(EDGE, z, k), PR = [[-.004, -.030], [0, 0], [.020, -.004], [.046, -.040], [.040, -.15], [.0, -.36]];
      mir(s => { const g = surf(PR.length - 1, EZ.length - 1, (u, v, o) => { const p = PR[Math.round(u * (PR.length - 1))], j = Math.round(v * (EZ.length - 1)), z = EZ[j], k = 1 + .7 * exp(-(((z + .62) / .12) ** 2)); o.set(s * max(0, eg(z, 1) + p[0] * k), eg(z, 2) + p[1] + (p[0] > .01 ? .004 * (j & 1 ? 1 : -1) : 0), z + (p[0] > .03 ? .03 * (j & 1 ? 1 : -1) : 0)); }, { flip: s > 0 }); add(F, 'paint', facet(sw(g, 4), 11)); });
      { const g = surf(8, 11, (u, v, o) => { const z = lerp(-.965, .15, v), x = u * 2 - 1, w = eg(z, 1) - .003, ye = eg(z, 2) - .028, yb = key(TUBY, z, 1); o.set(x * w, yb + (ye - yb) * pow(abs(x), 3), z + (Math.round(u * 8) & 1 ? .045 : -.02) * sin(v * PI)); }, { flip: true }); g.userData.uv = false; add(F, 'plastic', facet(tint(g, 0x6c6c72), 5)); }
      // deck in front of the dash, its low dark screen, inner panels beside the clamp
      both([[[0, 1.052, -.640], [.120, 1.050, -.632], [.085, .985, -.86]], [[0, 1.052, -.640], [.085, .985, -.86], [0, .982, -.93]], [[.120, 1.050, -.632], [.212, 1.026, -.640], [.150, .975, -.84]], [[.120, 1.050, -.632], [.150, .975, -.84], [.085, .985, -.86]], [[.212, 1.026, -.640], [eg(-.655, 1), eg(-.655, 2) - .004, -.655], [eg(-.755, 1), eg(-.755, 2) - .004, -.755]], [[.212, 1.026, -.640], [eg(-.755, 1), eg(-.755, 2) - .004, -.755], [.150, .975, -.84]], [[.085, .985, -.86], [.150, .975, -.84], [eg(-.92, 1), .945, -.92]], [[.085, .985, -.86], [eg(-.92, 1), .945, -.92], [0, .982, -.93]]], 4, BL, 23);
      both([[[.155, 1.000, -.565], [.196, 1.012, -.612], [eg(-.565, 1), eg(-.565, 2) - .010, -.565]], [[.155, 1.000, -.565], [eg(-.565, 1), eg(-.565, 2) - .010, -.565], [.215, .925, -.500]], [[eg(-.565, 1), eg(-.565, 2) - .010, -.565], [.292, .905, -.47], [.215, .925, -.500]], [[.155, 1.000, -.565], [.215, .925, -.500], [.150, .900, -.500]], [[.196, 1.012, -.612], [eg(-.655, 1), eg(-.655, 2) - .010, -.655], [eg(-.565, 1), eg(-.565, 2) - .010, -.565]]], 4, BL, 31);
      const GP = [[0, 1.150, -.715, 0, .972, -.90], [.105, 1.128, -.700, .125, .972, -.862], [.198, 1.040, -.660, .222, .985, -.735]], tri = [], uvg = [], sq = (a, b) => { const A = GP[a], B = GP[b]; for (const s of [-1, 1]) { const P = [[A[3], A[4], A[5], a, 0], [B[3], B[4], B[5], b, 0], [B[0], B[1], B[2], b, 1], [A[0], A[1], A[2], a, 1]].map(p => [p[0] * s, p[1], p[2], .5 + s * p[3] * .22, p[4]]); for (const i of s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { tri.push(P[i][0], P[i][1], P[i][2]); uvg.push(P[i][3], P[i][4]); } } }; sq(0, 1); sq(1, 2);
      { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvg, 2)); g.computeVertexNormals(); X.glass.push(idxd(paintGlass(g, (u, v) => [1.35 + .35 * (1 - v), 0, .35]))); }
      { const L = [2, 1, 0].map(i => V(-GP[i][0], GP[i][1], GP[i][2])).concat([1, 2].map(i => V(GP[i][0], GP[i][1], GP[i][2]))); for (let i = 0; i < 4; i++) add(F, 'paint', sw(sweep([L[i], L[i + 1]], () => [.0026, .0018, 3], { seg: 1, rad: 6, round: .001, up: V(0, .6, .8) }), 1, 0x24262c)); }
      // blades instead of wings
      both([[[.262, 1.012, -.735], [.500, 1.058, -.600], [.300, 1.024, -.640]], [[.262, 1.012, -.735], [.300, 1.024, -.640], [.268, 1.012, -.640]], [[.262, 1.012, -.735], [.292, 1.002, -.660], [.500, 1.058, -.600]], [[.300, 1.024, -.640], [.500, 1.058, -.600], [.292, 1.002, -.660]], [[.268, .985, -.665], [.418, .990, -.560], [.290, .988, -.590]], [[.268, .985, -.665], [.286, .972, -.610], [.418, .990, -.560]]], 1, 0x24262d, 9);
      // side panels between tank and fairing
      { const A = [[0, .205, .955, -.50], [.3, .262, .885, -.38], [.62, .296, .795, -.23], [1, .30, .67, .04]], B = [[0, .140, .915, -.455], [.3, .150, .890, -.335], [.62, .186, .86, -.2], [1, .21, .77, .06]]; mir(s => { const g = surf(2, 6, (u, v, o) => { const j = Math.round(v * 6), k = u === .5 ? .42 + (j & 1 ? .22 : -.10) : u, w = u === .5 ? .022 : 0; o.set(s * lerp(key(B, v, 1), key(A, v, 1), k), lerp(key(B, v, 2), key(A, v, 2), k) + w, lerp(key(B, v, 3), key(A, v, 3), k)); }, { flip: s > 0 }); add(F, 'paint', facet(sw(g, 4), 17)); }); }
      // tank
      const TT = [[0, -.292, .866, .82, .5], [.05, -.304, .918, .88, .7], [.18, -.250, .966, .97, 1], [.42, -.150, .984, 1, 1.05], [.62, -.02, .980, .98, 1.1], [.82, .12, .938, .72, 1.1], [1, .27, .848, .48, .8]];
      { const g = tankFrom([[0, 0], [.034, -.001], [.088, .018], [.150, -.024], [.198, -.100], [.165, -.20]], TT, .060, 1, 6, 1); add(F, 'paint', facet(tint(g, 0xffffff), 3)); }
      { const p = V(0, .985, -.06), up = V(0, 1, .02); add(F, 'metal', tint(facet(orient(lathe([[.036, -.004], [.036, .004], [.030, .008], [.0001, .008]], 6), p, up)), 0x2a2c33)); }
      // light: hairlines along the fairing edge and under the blade
      mir(s => { const L = EZ.slice(1, 6).map(z => V(s * (eg(z, 1) + .0005), eg(z, 2) + .0016, z)); for (let i = 0; i < 4; i++) { const g = new THREE.TubeGeometry(new THREE.LineCurve3(L[i], L[i + 1]), 1, .0018, 5), u = g.attributes.uv.array; for (let k = 0; k < u.length; k += 2) u[k] = (i + u[k]) / 4; X.neon.push(g); } });
      { const P = f.poly, a = P[5], b = P[0], c = P[1], d = P[2], L = [a, b, c, d].map(p => V(p[0] * 1.024, p[1] * 1.10, .0046).applyMatrix4(m)); for (let i = 0; i < 3; i++) { const g = new THREE.TubeGeometry(new THREE.LineCurve3(L[i], L[i + 1]), 1, .0014, 5), u = g.attributes.uv.array; for (let k = 0; k < u.length; k += 2) u[k] = [.0, .1, .9][i] + u[k] * [.1, .8, .1][i]; X.neon.push(g); } }
    },
  };
  const cps = {}; let cp = null;
  function cockpitOf(S) {
    if (!BUILD[S.cockpit]) return null; if (cps[S.id]) return cps[S.id];
    const F = {}, U = {}, X = { glass: [], neon: [] }, fixed = new THREE.Group(), turn = new THREE.Group(), L = []; own = 0; BUILD[S.cockpit](S, F, U, X);
    for (const [p, set] of [[fixed, F], [turn, U]]) for (const m in set) L.push([p, m, merge(set[m])]);
    bakeAO(L.map(j => j[2]), jobs.filter(j => j[2].userData.cut).map(j => [j[2], j[2].userData.cut[KEEP[S.cockpit]]]));
    for (const [p, m, g] of L) mk(p, m, g);
    if (X.glass.length) { const o = new THREE.Mesh(mergeGeometries(X.glass), glass); o.renderOrder = 5; o.frustumCulled = false; fixed.add(o); }
    if (X.neon.length) { const o = new THREE.Mesh(mergeGeometries(X.neon), neonMat); o.frustumCulled = false; fixed.add(o); }
    bikeRoot.add(fixed); bars.add(turn); return cps[S.id] = { fixed, turn };
  }
  const KEEP = { naked: 2, retro: 0, stealth: 1 }; // which shared parts stay (see `own`)
  function dressCockpit(S) {
    const n = cockpitOf(S), k = n ? KEEP[S.cockpit] : -1; if (cp && cp !== n) cp.fixed.visible = cp.turn.visible = false; cp = n; if (n) n.fixed.visible = n.turn.visible = true;
    screen.visible = !n; for (const o of shared) { const cut = o.geometry.userData.cut, c = n ? cut[k] : Infinity; o.geometry.setDrawRange(0, c); o.visible = c > 0; } icoMesh.geometry.setDrawRange(0, n ? icoMesh.geometry.index.count - 240 : Infinity);
  }

  /* ===== dressing the bike ===== */
  const LOOK = { // per pattern: what the clamp, trim and body materials do. Everything here is uniforms and vertex colours
    stock: { flake: .30, env: 1.7, screenK: 1 }, scales: { flake: .26, env: 1.75, screenK: 1.05, fins: 1, neon: 1, em: 1.9, body: '#2b1a45', cut: '#a8ff63', trim: 0x7dff2a, mesh: 0x9a5cff, lever: 0x3d1590, carbon: [.95, .72, 1.5] },
    lava: { flake: .10, env: 1.0, screenK: .92, fins: 1, neon: .8, em: 4.2, pulse: 1, body: '#161719', cut: '#ff7a30', trim: 0x2a2c30, mesh: 0xff5a14, lever: 0x9a2a06, carbon: [.75, .72, .72] }, fox: { flake: .28, env: 1.7, screenK: 1, wings: 0xff3fb4, neon: 1, em: 1.8, body: '#3a1850', cut: '#5fe6ff', trim: 0x18d8ff, mesh: 0x18d8ff, lever: 0xc41c82, carbon: [1.15, .85, 1.35] },
    royal: { flake: .035, env: 2.3, screenK: 1.12, wings: 0xffb327, em: 0, body: '#101012', cut: '#ffc84a', trim: 0xffb327, mesh: 0xffb327, lever: 0xc98a1c, carbon: [1.05, .95, .78] }, hex: { flake: .22, env: 1.8, screenK: 1.03, wings: 0x2f9dff, neon: .9, em: 1.7, body: '#9fb6c8', cut: '#06305e', ink: '#06223f', trim: 0x4fb4ff, mesh: 0x4fd8ff, lever: 0x1a6fd0, carbon: [.8, 1.0, 1.3] },
    slash: { flake: .05, env: 1.45, screenK: 1, trim: 0xc4c8cc, mesh: 0x9a9ea4, lever: 0x26282b, carbon: [.8, .8, .8] }, retro: { flake: .02, env: 1.9, screenK: 1, trim: 0xd9a24a, mesh: 0xc4c8cc, lever: 0xc9cdd1, carbon: [.8, .8, .8] }, stealth: { flake: .10, env: 1.15, screenK: 1, neon: .5, em: 1.1, under: .55, trim: 0x33353e, mesh: 0x33353e, lever: 0x17181c, carbon: [.6, .6, .68] } };
  let theme = 'day', K0 = LOOK.stock, glowBase = 0, carbon0 = M.carbon.color.clone(); const hue = new THREE.Color();
  const GL0 = new THREE.Color(0x1c1d1e);
  function lights() { const i = theme === 'day' ? 0 : theme === 'dusk' ? 1 : 2, n = (K0.neon || 0); neonU.uGain.value = n * [1.9, 2.0, 1.25][i]; glowBase = (K0.em || 0) * [1, .9, .65][i]; const g = SPEC.col.glow; hue.set(g || 0).multiplyScalar(g ? [.10, .55, .34][i] * (K0.under || 1) : 0); uGlow.uCol.value.copy(hue); under.visible = !!g; for (const [o, c] of neonN) o.geometry.setDrawRange(0, n ? c : 0); neonBody.visible = neonRim.visible = n > 0 && !cp; }
  function setBike(S) {
    SPEC = S; dressCockpit(S); const L = K0 = LOOK[S.pattern] || LOOK.stock, stock = L === LOOK.stock, was = SKIN; SKIN = stock || cp ? STOCK : { body: L.body, cut: L.cut, ink: L.ink, plate: '#' + S.col.anod.toString(16).padStart(6, '0'), of: '#' + S.col.accent.toString(16).padStart(6, '0') };
    LV.repaint(S); M.paint.normalScale.setScalar(L.flake); M.paint.envMapIntensity = L.env; pearl.value.set(0, 0, 0, 0); if (S.finish === 'pearl') { hue.set(S.shift); pearl.value.set(hue.r, hue.g, hue.b, .8); }
    const cm = M.clamp; if (!setBike.done || setBike.done !== S.id) { for (const [x, md] of [[cm.map, 0], [cm.roughnessMap, 1]]) { const c = x.image.getContext('2d'); c.reset(); clampPaint(c, md); x.needsUpdate = true; } const c = hc.getContext('2d'); c.reset(); clampPaint(c, 2); normalInto(cm.normalMap, hc, 5); } setBike.done = S.id;
    tinted.apply(stock ? null : { anod: S.col.anod, trim: L.trim, mesh: L.mesh, dim: hue.set(S.col.anod).multiplyScalar(.12).getHex(), lever: L.lever });
    M.carbon.color.copy(carbon0); if (L.carbon) M.carbon.color.setRGB(...L.carbon); halo(stock ? 0xff2010 : S.col.glow || S.col.accent);
    glass.color.set(S.screen); if (!stock) glass.color.multiplyScalar(1.7); glassTint = stock ? 0 : .10; screen.scale.y = L.screenK; screen.position.y = 1 - L.screenK;
    fins.visible = !!L.fins; wings.visible = !!L.wings; if (L.wings) { hue.set(L.wings); const c = wingM.geometry.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, hue.r, hue.g, hue.b); c.needsUpdate = true; }
    neonU.uA.value.set(S.col.glow || 0); neonU.uB.value.set(S.pattern === 'fox' ? S.col.second : S.pattern === 'scales' ? 0x8a2cff : S.pattern === 'lava' ? 0xffa010 : S.col.accent); lights(); glassLook();
  }
  let glassTint = 0; const glassLook = () => { const i = theme === 'day' ? 0 : theme === 'dusk' ? 1 : 2; glass.opacity = [.4, .36, .32][i] + glassTint; };
  const halo = hex => { const c = icoMesh.geometry.attributes.color, n = c.count; hue.set(hex); for (let i = n - haloN; i < n; i++) c.setXYZ(i, hue.r, hue.g, hue.b); c.needsUpdate = true; };

  /* ===== animation ===== */
  const SP = V(0, .985, -.385), SA = V(0, cos(.41), sin(.41)), q = new THREE.Quaternion(), tmp = V(); let ang = 0, pull = [0, 0];
  return {
    meshes, materials: M, setBike,
    update(dt, st) {
      if (K0.em || K0.neon) { // cracks breathe with the revs, neon runs toward the rider with speed
        const r = clamp(st.rpm / 14000, 0, 1), p = K0.pulse ? (.30 + 1.0 * r * r) * (1 + .14 * sin(st.t * 7.3) + .08 * sin(st.t * 17.1)) + (st.shifting > 0 ? .8 : 0) : .85 + .15 * sin(st.t * 2.2) + .25 * r;
        M.paint.emissiveIntensity = glowBase * p; neonU.uT.value = (neonU.uT.value + dt * (.25 + st.speed * .012)) % 1; uGlow.uCol.value.set(SPEC.col.glow || 0).multiplyScalar((theme === 'day' ? .07 + .25 * (st.dark || 0) : theme === 'dusk' ? .42 : .30) * (K0.pulse ? .5 + .6 * p : 1) * (K0.under || 1));
      } else M.paint.emissiveIntensity = 0;
      if (under.visible) { under.position.copy(bikeRoot.position); under.position.y += .02; under.rotation.set(Math.atan(ctx.path.grade(st.s)), -ctx.path.heading(st.s), 0, 'YXZ'); }
      { const h = ctx.path.heading(st.s), n = st.theme === 'night', d = st.theme === 'dusk'; ride.uRS.value.set(st.s % 26, Math.floor(st.s / 26) % 64, (st.s - 27) % (160 / 3), st.s % 9); ride.uRH.value.set(Math.cos(h), Math.sin(h), st.deck ? 0 : st.inTunnel || 0, n ? 1 : d ? .35 : 0); { const k = Math.round((st.s - 27) * 3 / 160) % 12; n && k !== 7 && k !== 8 ? ride.uRL.value.setRGB(.80, .84, 1.12) : ride.uRL.value.setRGB(1, .62, .28); } ride.uRL.value.multiplyScalar(n ? 2.4 : d ? .8 : 0); }
      const v = st.speed, slow = 1 - smooth(4, 30, v);
      // bars: visible input when slow, a hint of countersteer at speed, plus headshake
      const want = -(st.steer * lerp(.035, .16, slow) + st.lean * .045);
      ang = damp(ang, want, 9, dt); const a = ang + sin(st.t * 23.7) * .0007 * min(1, v / 50);
      q.setFromAxisAngle(SA, a); bars.quaternion.copy(q); tmp.copy(SP).applyQuaternion(q); bars.position.copy(SP).sub(tmp);
      pull[1] = damp(pull[1], clamp(st.brake, 0, 1) * .17, 16, dt); pull[0] = damp(pull[0], st.shifting > 0 && v < 30 ? .12 : (st.clutch || 0) * .2, 26, dt);
      for (const l of levers) l.grp.quaternion.setFromAxisAngle(l.axis, -l.s * pull[l.s > 0 ? 1 : 0]);
      // engine buzz and wind flutter
      const b = .0002 + st.rpm / 14000 * .0005, w = min(1, v / 80);
      screen.rotation.x = sin(st.t * 97) * b * .7 + sin(st.t * 31) * .0008 * w; screen.position.x = sin(st.t * 71) * b * .5;
      cabM.position.set(sin(st.t * 83) * b * 1.4, sin(st.t * 109 + 1) * b * 1.6, 0);
    },
    setTheme(t) {
      theme = t; lights();
      const i = t === 'day' ? 0 : t === 'dusk' ? 1 : 2;
      icoMat.color.setScalar([.55, 1.5, 1.15][i]); glint.value = [.05, .1, .05][i]; glassLook();
      glass.emissive.set([0xffffff, 0xd9c4c4, 0x9fb4d8][i]); glass.emissiveIntensity = [.42, .16, .035][i];
    },
  };
}
