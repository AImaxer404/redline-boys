// First-person rider: gloved hands (one smooth SDF skin, meshed once, mirrored), moulded armour, orange cuffs, jacket sleeves, knees.
// All geometry is authored for the RIGHT side in bikeRoot space; the left side is the same geometry under a scale(-1,1,1) group.
import * as THREE from 'three';
import { clamp, damp, lerp, smooth, rng, canvasTex } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
/* ---------- rest pose. Hand space: origin = grip centre, +X = grip axis outward, +Y up, +Z back to the rider ---------- */
const SZ = 1.15; // bulky race glove: hand space is scaled up
const GRIP = V(.36, .93, -.36), AX = V(.14, -.03, .05).normalize();
const H = (() => { const y = V(0, 1, 0).addScaledVector(AX, -AX.y).normalize(), z = V().crossVectors(AX, y); return new THREE.Matrix4().makeBasis(AX, y, z).scale(V(SZ, SZ, SZ)).setPosition(GRIP); })();
const Hi = H.clone().invert();
const ELBOW = V(.50, .98, .02), SHOULDER = V(.30, 1.22, .28);
const WR = V(.043, .036, .090);                          // wrist joint (hand space)
// finger chains: MCP, PIP, DIP, tip + radii. index+middle cover the lever, ring+little hold the grip
const F = [
  { p: [[-.037, .037, -.006], [-.038, .032, -.050], [-.038, .016, -.075], [-.037, -.004, -.086]], r: [.0128, .0118, .0108, .0096] },
  { p: [[-.0125, .041, -.010], [-.013, .036, -.057], [-.0125, .018, -.083], [-.012, -.004, -.093]], r: [.0132, .0122, .0111, .0098] },
  { p: [[.012, .039, -.004], [.012, .019, -.045], [.012, -.014, -.040], [.012, -.031, -.019]], r: [.0128, .0120, .0110, .0098] },
  { p: [[.035, .033, .007], [.034, .014, -.033], [.033, -.013, -.029], [.032, -.027, -.012]], r: [.0120, .0110, .0101, .0090] },
  { p: [[.008, .016, .066], [-.024, .003, .046], [-.037, -.021, .030], [-.040, -.037, .004]], r: [.0180, .0150, .0128, .0104] }, // thumb
];
for (const f of F) { f.A = [0]; for (let i = 0; i < 3; i++) f.A.push(f.A[i] + Math.hypot(...[0, 1, 2].map(k => f.p[i + 1][k] - f.p[i][k]))); }
const PALM = [ // round cones a, b, ra, rb
  ...[0, 1, 2, 3].map(i => [[WR.x - .017 + i * .0115, WR.y - .001 - Math.abs(i - 1.5) * .0025, WR.z], F[i].p[0], .0165, F[i].r[0] + .0012]),
  [[.016, .015, .072], [-.022, .006, .043], .019, .0155], [[.052, .020, .078], [.044, .008, .034], .0165, .0135], [[-.014, .018, .050], [-.031, .026, .016], .0135, .0110],
  ...[-1, 1].map(s => { const e = ELBOW.clone().applyMatrix4(Hi).sub(WR).normalize(); return [[WR.x + s * .013, WR.y - .003, WR.z], [WR.x + e.x * .06 + s * .011, WR.y + e.y * .06 - .003, WR.z + e.z * .06 - s * .009], .0205, .0215]; }),
];

/* ---------- SDF ---------- */
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
let segT = 0;
function cone(x, y, z, a, b, ra, rb) { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2]; const t = segT = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1); return Math.sqrt((px - dx * t) ** 2 + (py - dy * t) ** 2 + (pz - dz * t) ** 2) - ra - (rb - ra) * t; }
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, z) { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let u = x - X, v = y - Y, w = z - Z; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w); const l = (i, j) => lerp(hash(X, Y + i, Z + j), hash(X + 1, Y + i, Z + j), u); return lerp(lerp(l(0, 0), l(1, 0), v), lerp(l(0, 1), l(1, 1), v), w) * 2 - 1; }
const sdFinger = (f, x, y, z) => { const p = f.p, r = f.r; return smin(smin(cone(x, y, z, p[0], p[1], r[0], r[1]), cone(x, y, z, p[1], p[2], r[1] + .0006, r[2]), .003), cone(x, y, z, p[2], p[3], r[2] + .0005, r[3]), .003); };
function sdPalm(x, y, z) { let d = 1; for (const c of PALM) d = smin(d, cone(x, y, z, c[0], c[1], c[2], c[3]), .011); return d; }
function sdRaw(x, y, z) { let d = 1; for (const f of F) d = smin(d, sdFinger(f, x, y, z), .0028); return smin(d, sdPalm(x, y, z), .008); }
const sdf = (x, y, z) => { const d = sdRaw(x, y, z); return Math.abs(d) > .012 ? d : d - noise(x * 85, y * 85, z * 85) * .0007 - noise(x * 210, y * 120, z * 210) * .00028; };
function grad(x, y, z, o, e = .0011) { o.set(sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)); return o.normalize(); }
function trace(o, d, max = .12) { let t = 0; for (let i = 0; i < 40 && t < max; i++) { const h = sdf(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t); if (h < .00008) break; t += h * .9; } return t; }

/* ---------- skinning weights. bones: 0 hand, 1+3f+j finger f joint j, 16 forearm, 17 upper arm ---------- */
const NB = 18, wTmp = new Float32Array(NB);
function finger(x, y, z) { let best = 9, id = 0, A = 0; F.forEach((f, i) => { for (let j = 0; j < 3; j++) { const d = cone(x, y, z, f.p[j], f.p[j + 1], f.r[j], f.r[j + 1]); if (d < best) { best = d; id = i; A = f.A[j] + segT * (f.A[j + 1] - f.A[j]); } } }); return { d: best, id, A, L: x - F[id].p[0][0] }; }
function weights(x, y, z, f, dp) {
  wTmp.fill(0); const m = smooth(-.005, .007, dp - f.d) * smooth(-.002, .016, f.A), a = F[f.id].A, j1 = smooth(a[1] - .009, a[1] + .009, f.A), j2 = smooth(a[2] - .008, a[2] + .008, f.A), b = 1 + f.id * 3;
  wTmp[0] = 1 - m; wTmp[b] = m * (1 - j1); wTmp[b + 1] = m * j1 * (1 - j2); wTmp[b + 2] = m * j1 * j2; return m;
}

/* ---------- geometry accumulator ---------- */
class Geo {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.si = []; this.sw = []; this.rest = []; this.fin = []; this.idx = []; }
  get n() { return this.pos.length / 3; }
  skin() { const o = [0, 1, 2, 3].map(() => { let k = 0; for (let i = 1; i < NB; i++) if (wTmp[i] > wTmp[k]) k = i; const r = [k, wTmp[k]]; wTmp[k] = -1; return r; }); let s = 0; for (const q of o) s += Math.max(0, q[1]); this.si.push(...o.map(q => q[1] > 0 ? q[0] : 0)); this.sw.push(...o.map(q => Math.max(0, q[1]) / s)); }
  build() {
    const g = new THREE.BufferGeometry(), f = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('color', this.col, 3); if (this.uv.length) f('uv', this.uv, 2); if (this.rest.length) { f('aRest', this.rest, 3); f('aFin', this.fin, 4); }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); f('skinWeight', this.sw, 4); g.setIndex(this.idx); return g;
  }
}
const tv = V(), tn = V(), tu = V();
function handVert(G, x, y, z, nx, ny, nz, c, kind, rough) { // hand space in, bike space out
  tv.set(x, y, z).applyMatrix4(H); tn.set(nx, ny, nz).transformDirection(H); G.pos.push(tv.x, tv.y, tv.z); G.nor.push(tn.x, tn.y, tn.z); G.rest.push(x, y, z);
  const f = finger(x, y, z), m = weights(x, y, z, f, sdPalm(x, y, z)); G.skin(); G.col.push(c, rough, 0); G.fin.push(f.L, f.A - F[f.id].A[1], f.id === 4 ? 0 : m * smooth(.004, .014, f.A), kind);
}

/* surface nets over the hand SDF, with coarse-block culling */
function meshHand(G, h) {
  const o = [-.088, -.050, -.112], n = [Math.ceil(.200 / h), Math.ceil(.122 / h), Math.ceil(.262 / h)], [nx, ny, nz] = n, B = 5, D = new Float32Array(nx * ny * nz).fill(1), at = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const d = sdRaw(o[0] + (i + 2) * h, o[1] + (j + 2) * h, o[2] + (k + 2) * h); if (Math.abs(d) > h * 5.6) { if (d < 0) for (let c = k; c < Math.min(nz, k + B); c++) for (let b = j; b < Math.min(ny, j + B); b++) for (let a = i; a < Math.min(nx, i + B); a++) D[at(a, b, c)] = -1; continue; }
    for (let c = k; c < Math.min(nz, k + B); c++) for (let b = j; b < Math.min(ny, j + B); b++) for (let a = i; a < Math.min(nx, i + B); a++) D[at(a, b, c)] = sdRaw(o[0] + a * h, o[1] + b * h, o[2] + c * h);
  }
  const id = new Int32Array(nx * ny * nz).fill(-1), g = V(), E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], q = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let s = 0; for (let c = 0; c < 8; c++) { q[c] = D[at(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]; if (q[c] < 0) s++; } if (!s || s === 8) continue;
    let x = 0, y = 0, z = 0, m = 0; for (const [a, b] of E) if (q[a] < 0 !== q[b] < 0) { const t = q[a] / (q[a] - q[b]); x += lerp(a & 1, b & 1, t); y += lerp(a >> 1 & 1, b >> 1 & 1, t); z += lerp(a >> 2, b >> 2, t); m++; }
    x = o[0] + (i + x / m) * h; y = o[1] + (j + y / m) * h; z = o[2] + (k + z / m) * h;
    for (let r = 0; r < 2; r++) { grad(x, y, z, g); const d = clamp(sdf(x, y, z), -h, h); x -= g.x * d; y -= g.y * d; z -= g.z * d; } grad(x, y, z, g, .0016);
    const ao = clamp(sdRaw(x + g.x * .005, y + g.y * .005, z + g.z * .005) / .005, 0, 1) * .55 + clamp(sdRaw(x + g.x * .014, y + g.y * .014, z + g.z * .014) / .014, 0, 1) * .45;
    id[at(i, j, k)] = G.n; handVert(G, x, y, z, g.x, g.y, g.z, .25 + .75 * ao * ao, 0, .46);
  }
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0 || G.rest[a * 3 + 2] + (G.rest[a * 3] - WR.x) * .6 > WR.z + .016) return; f ? G.idx.push(a, b, c, a, c, d) : G.idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = D[at(i, j, k)] < 0;
    if (s !== D[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], s);
    if (s !== D[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], s);
    if (s !== D[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], s);
  }
}
/* moulded part shrink-wrapped onto the skin: map(s,t)->ray origin, dir, height(s,t,edge)->metres */
function patch(G, nu, nv, map, dir, height, kind, rough, col = 1) {
  const base = G.n, P = [], N = [], sp = v => Math.sin(v * Math.PI / 2) * .45 + v * .55, o = V(), g = V();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const s = sp(i / nu * 2 - 1), t = sp(j / nv * 2 - 1), e = 1 - Math.max(Math.abs(s), Math.abs(t)); map(s * Math.sqrt(1 - t * t * .30), t * Math.sqrt(1 - s * s * .30), o);
    const d = trace(o, dir); o.addScaledVector(dir, d); grad(o.x, o.y, o.z, g, .003); P.push(o.clone().addScaledVector(g, height(s, t, e))); N.push(V());
  }
  const id = (i, j) => i + j * (nu + 1), tri = [], a = V(), b = V();
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) tri.push([id(i, j), id(i + 1, j), id(i + 1, j + 1)], [id(i, j), id(i + 1, j + 1), id(i, j + 1)]);
  for (const t of tri) { a.subVectors(P[t[1]], P[t[0]]).cross(b.subVectors(P[t[2]], P[t[0]])); for (const k of t) N[k].add(a); }
  const flip = N[id(nu >> 1, nv >> 1)].dot(dir) > 0; P.forEach((p, i) => { const n = N[i].normalize(); if (flip) n.negate(); handVert(G, p.x, p.y, p.z, n.x, n.y, n.z, col, kind, rough); });
  for (const t of tri) flip ? G.idx.push(base + t[0], base + t[2], base + t[1]) : G.idx.push(base + t[0], base + t[1], base + t[2]);
}

/* ---------- arm loft (bike space): s = metres from the wrist joint along the forearm, runs on past the elbow ---------- */
const wristB = WR.clone().applyMatrix4(H), knB = V(0, .040, -.004).applyMatrix4(H), dHand = wristB.clone().sub(knB).normalize(), dFore = ELBOW.clone().sub(wristB), foreLen = dFore.length(); dFore.normalize();
const dUp = SHOULDER.clone().sub(ELBOW), upLen = dUp.length(); dUp.normalize();
function centre(s, o) { // wrist and elbow rounded with a soft blend
  const w = .03, e = .05; const hs = s < -w ? s : s > w ? 0 : -((w - s) ** 2) / (4 * w), fe = s - foreLen, us = fe < -e ? 0 : fe > e ? fe : (fe + e) ** 2 / (4 * e);
  return o.copy(wristB).addScaledVector(dHand, hs).addScaledVector(dFore, s - hs - us).addScaledVector(dUp, us);
}
const c0 = V(), c1 = V(), T = V(), Nn = V(), W = V(), hN = V(0, 1, 0).transformDirection(H);
function frame(s) { centre(s - .004, c0); centre(s + .004, c1); T.subVectors(c1, c0).normalize(); centre(s, c0); Nn.copy(hN).addScaledVector(T, -hN.dot(T)).normalize(); W.crossVectors(Nn, T); return c0; } // W points inboard, Nn up (dorsal)
function loft(G, nu, nv, sAt, rad, { uvS = 8, uvT = 2, col = () => 1, rest = false } = {}) {
  const base = G.n, P = [], N = [], S = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const th = i / nu * Math.PI * 2, s = sAt(j / nv, th), c = frame(s), r = rad(j / nv, th, s, c), p = c.clone().addScaledVector(W, Math.cos(th) * r[0]).addScaledVector(Nn, Math.sin(th) * r[1]); P.push(p); N.push(V()); S.push(s);
  }
  const id = (i, j) => i + j * (nu + 1), a = V(), b = V(), tris = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) tris.push([id(i, j), id(i, j + 1), id(i + 1, j + 1)], [id(i, j), id(i + 1, j + 1), id(i + 1, j)]);
  for (const t of tris) { a.subVectors(P[t[1]], P[t[0]]).cross(b.subVectors(P[t[2]], P[t[0]])); for (const k of t) N[k].add(a); }
  let sgn = 0; for (let j = 0; j <= nv; j++) { const p = N[id(0, j)], q = N[id(nu, j)]; p.add(q); q.copy(p); } const mj = nv >> 1; frame(S[id(0, mj)]); sgn = N[id(nu >> 2, mj)].dot(Nn) < 0 ? -1 : 1;
  P.forEach((p, k) => {
    const n = N[k].normalize().multiplyScalar(sgn), s = S[k]; G.pos.push(p.x, p.y, p.z); G.nor.push(n.x, n.y, n.z); const i = k % (nu + 1), j = Math.floor(k / (nu + 1)); G.uv.push(i / nu * uvT, s * uvS);
    wTmp.fill(0); const h = 1 - smooth(-.030, .034, s), u = smooth(foreLen - .055, foreLen + .055, s); wTmp[0] = h; wTmp[16] = (1 - h) * (1 - u); wTmp[17] = (1 - h) * u; G.skin();
    const c = col(j / nv, i / nu * Math.PI * 2, s); rest ? G.col.push(c, .5, 0) : G.col.push(c, c, c); if (rest) { p.applyMatrix4(Hi); G.rest.push(p.x, p.y, p.z); G.fin.push(0, 0, 0, 2); }
  });
  for (const t of tris) sgn < 0 ? G.idx.push(base + t[0], base + t[2], base + t[1]) : G.idx.push(base + t[0], base + t[1], base + t[2]);
}

/* ---------- textures ---------- */
function heightNormal(w, h, fn, str) { // tileable height function -> normal map
  const a = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[x + y * w] = fn(x / w, y / h);
  return canvasTex(w, h, g => { const im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = (a[(x + 1) % w + y * w] - a[(x + w - 1) % w + y * w]) * str, dy = (a[x + ((y + 1) % h) * w] - a[x + ((y + h - 1) % h) * w]) * str, l = 127 / Math.hypot(dx, dy, 1), k = (x + y * w) * 4; im.data[k] = 128 - dx * l; im.data[k + 1] = 128 + dy * l; im.data[k + 2] = 128 + l; im.data[k + 3] = 255; } g.putImageData(im, 0, 0); }, { srgb: false, repeat: true });
}
function grainTex() { // worley leather grain + large-scale wear, tileable
  const n = 128, C = 18, r = rng(7), P = Array.from({ length: C * C }, () => [r(), r()]);
  return canvasTex(n, n, g => { const im = g.createImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n * C, v = y / n * C, X = Math.floor(u), Y = Math.floor(v); let a = 9, b = 9; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const p = P[(X + i + C) % C + ((Y + j + C) % C) * C], d = Math.hypot(X + i + p[0] - u, Y + j + p[1] - v); if (d < a) { b = a; a = d; } else if (d < b) b = d; } const k = (x + y * n) * 4; im.data[k] = 255 * Math.min(1, (b - a) * 2.2); im.data[k + 1] = 128 + 100 * Math.sin(x / n * 6.283 + 2 * Math.sin(y / n * 6.283)) * Math.sin(y / n * 12.566); im.data[k + 2] = 0; im.data[k + 3] = 255; } g.putImageData(im, 0, 0); }, { srgb: false, repeat: true });
}

/* ---------- materials ---------- */
function gloveMaterial(acc) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .5, metalness: 0, specularIntensity: .85, sheen: .1, sheenRoughness: .45, sheenColor: new THREE.Color(.20, .22, .27) }), grain = { value: grainTex() };
  m.onBeforeCompile = sh => {
    sh.uniforms.tGrain = grain; Object.assign(sh.uniforms, acc);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 aRest; attribute vec4 aFin; attribute vec3 color; varying vec3 vRest, vRN, vC; varying vec4 vFin;`).replace('#include <begin_vertex>', `#include <begin_vertex>
vRest=aRest; vFin=aFin; vC=color; vRN=normal;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2D tGrain; uniform vec3 uStitch,uMark,uHide; uniform vec4 uPlate; varying vec3 vRest, vRN, vC; varying vec4 vFin; float gH=0., gR=.5, gStitch=0.;
float ln(float d,float w){ d/=w; return exp(-d*d); }
void seam(float d,float along,float m){ gH-=.0011*ln(d,.0011)*m; float a=abs(d); gH+=.0007*ln(a-.0034,.0018)*m; gStitch=max(gStitch,m*smoothstep(.0007,.0003,abs(a-.0030))*smoothstep(.14,.22,abs(fract(along/.0046)-.5))); }`)
      .replace('#include <color_fragment>', `{
 vec3 w=pow(abs(normalize(vRN)),vec3(4.)); w/=w.x+w.y+w.z; vec2 g=texture2D(tGrain,vRest.yz*26.).rg*w.x+texture2D(tGrain,vRest.xz*26.).rg*w.y+texture2D(tGrain,vRest.xy*26.).rg*w.z;
 float wear=texture2D(tGrain,vRest.xz*9.+vRest.y*4.).g; vec3 alb; float K=vFin.w;
 if(K<.5){ // leather
  float fm=vFin.z, up=smoothstep(.0,.5,normalize(vRN).y);
  gH+=g.x*.00011; alb=uHide*(.75+.5*wear); gR=.30+.14*wear+(1.-g.x)*.16;
  float L=abs(vFin.x), A=vFin.y;                      // A = metres past the PIP joint
  seam(L-.0078,A,fm); seam(A+.0125,vFin.x,fm*step(L,.0078)); seam(A-.0145,vFin.x,fm*step(L,.0078));
  float acc=fm*smoothstep(.0,.002,A+.029)*smoothstep(-.0145,-.0165,A)*smoothstep(.0085,.0070,L); gH+=.0009*sin(A*2100.)*acc; gR=mix(gR,.62,acc*.6);
  float side=fm*smoothstep(.0084,.0092,L); alb=mix(alb,vec3(.012),side); gR=mix(gR,.8,side); // textile gussets between the fingers
  float z=vRest.z-vRest.x*.35; float pm=1.-fm; seam(vRest.x+.034-(vRest.z-.02)*.42,vRest.z,pm*smoothstep(.004,.012,vRest.z)*smoothstep(.085,.075,vRest.z)*step(.0,vRest.y-.012));
  float rb=pm*smoothstep(.058,.064,z)*smoothstep(-.1,.2,normalize(vRN).y); gH+=.0007*sin(z*760.)*rb; gR=mix(gR,.6,rb*.5);
 } else if(K<1.5){ // moulded TPU / carbon
  vec2 q=vRest.xz*mat2(.707,.707,-.707,.707)*620.; float tw=step(.5,fract((floor(q.x)+floor(q.y))*.25)); float f=smoothstep(1.2,.4,fwidth(q.x)); float car=vC.r>1.5?1.:0.;
  alb=mix(vec3(.0115,.0118,.013),mix(vec3(.015),mix(vec3(.008),vec3(.024),tw),f),car); gR=vC.g+(wear-.5)*.1; if(car<.5) alb=mix(alb,uPlate.rgb,uPlate.w); if(car<.5) gH+=g.x*.00006;
  if(car>.5){ vec2 c=vec2(vRest.x-.0285,vRest.z-.0555)*mat2(.94,.34,-.34,.94); c.x+=c.y*.45; float t=max(abs(abs(c.x)-.0026)-.0013,abs(c.y)-.0050); float k=smoothstep(.0005,.0,t); alb=mix(alb,uMark,k); gR=mix(gR,.4,k); }
 } else { alb=vec3(.012); gR=.5; vec2 q=vRest.xz*900.; gH+=.00010*sin(q.x)*sin(q.y); }
 alb=mix(alb,uStitch,gStitch*.7); gH+=gStitch*.00008; diffuseColor.rgb=alb*min(vC.r,1.);
}`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(gR,.08,1.);')
      .replace('#include <normal_fragment_maps>', `{ vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition),R1=cross(py,normal),R2=cross(normal,px); float dt=dot(px,R1); vec2 dh=clamp(vec2(dFdx(gH),dFdy(gH)),-.0007,.0007); normal=normalize(abs(dt)*normal-sign(dt)*(dh.x*R1+dh.y*R2)); }`)
      .replace('#include <aomap_fragment>', `float gao=min(vC.r,1.); reflectedLight.indirectSpecular*=gao; reflectedLight.indirectDiffuse*=gao; reflectedLight.directSpecular*=mix(.4,1.,gao);`);
  };
  return m;
}

export async function create(ctx) {
  const { bikeRoot, steerRoot } = ctx, bars = ctx.barsRoot || steerRoot, t0 = performance.now();
  bikeRoot.updateWorldMatrix(true, true);
  const barsRest = new THREE.Matrix4().copy(bikeRoot.matrixWorld).invert().multiply(bars.matrixWorld), barsInv = barsRest.clone().invert();

  /* ---- glove ---- */
  const GL = new Geo(); meshHand(GL, .0033);
  const down = V(0, -1, 0), K0 = V(-.001, .1, -.004), KW = V(WR.x, .1, WR.z);
  const plate = (x, t, o) => { const b = lerp(-.115, .80, t * .5 + .5), w = lerp(.0425, .0285, smooth(.1, 1, b)); return o.lerpVectors(K0, KW, b).add(tu.set(x * w, 0, x * w * -.30 + x * x * .010 * (1 - b))); };
  patch(GL, 28, 28, plate, down, (s, t, e) => { // back-of-hand shell: soft outer tier, knuckle row, raised inner tier
    const outer = smooth(0, .13, e) * .0040 - .0014, kn = Math.exp(-(((t + .74) / .17) ** 2)) * (.55 + .45 * Math.cos((s * 1.62 + .1) * Math.PI * 1.25) ** 2) * .0034 * smooth(0, .2, e);
    const flute = -Math.exp(-(((Math.abs(s) - .82) / .05) ** 2)) * .0007 * smooth(.02, .1, e); return outer + kn + flute;
  }, 1, .46);
  patch(GL, 20, 20, (x, t, o) => plate(x * .66 + .08, t * .60 + .17, o), down, (s, t, e) => smooth(0, .16, e) * .0042 + .0010 + .0012 * (1 - s * s) - Math.exp(-(((t + s * .25 - .05) / .05) ** 2)) * .0008 * smooth(.1, .3, e), 1, .26, 2);
  for (let i = 0; i < 4; i++) { // finger knuckle caps
    const f = F[i], a = V(...f.p[0]), b = V(...f.p[1]), c = V(...f.p[2]), d = b.clone().sub(a).normalize().lerp(c.sub(b).normalize(), .45).normalize(), n = V(0, -d.z, d.y).normalize(), L = [.0125, .013, .0125, .011][i], w = f.r[1] * .66;
    patch(GL, 10, 12, (s, t, o) => o.copy(b).addScaledVector(n, .04).addScaledVector(d, t * L + .001).add(tu.set(s * w * (1 - .18 * t), 0, 0)), n.clone().negate(), (s, t, e) => smooth(0, .35, e) * .0026 - .0007 + (1 - s * s) * .0006, 1, .34);
  }
  { const f = F[4], a = V(...f.p[1]), b = V(...f.p[2]), d = b.clone().sub(a).normalize(), n = V(-.25, .8, .45).addScaledVector(d, -V(-.25, .8, .45).dot(d)).normalize(), l = V().crossVectors(d, n); a.lerp(b, .7);
    patch(GL, 10, 12, (s, t, o) => o.copy(a).addScaledVector(n, .04).addScaledVector(d, t * .013).addScaledVector(l, s * .0085), n.clone().negate(), (s, t, e) => smooth(0, .35, e) * .0024 - .0007, 1, .4); }
  // wrist radius from the real skin, so cuff and strap hug the glove
  const o = V(), dr = V(), hug = (th, c) => { o.copy(c).applyMatrix4(Hi); dr.copy(W).multiplyScalar(Math.cos(th)).addScaledVector(Nn, Math.sin(th)).negate().transformDirection(Hi); o.addScaledVector(dr, -.065); return (.065 - trace(o, dr, .065)) * SZ; };
  const cuffFront = th => -.011 + .010 * Math.sin(th) - .006 * Math.cos(th);
  loft(GL, 44, 7, (v, th) => cuffFront(th) + lerp(-.0035, .0125, v), (v, th, s, c) => { const h = hug(th, c), e = Math.min(v, 1 - v) * 7, r = h + (e < .5 ? .0002 : .0062 + .0008 * Math.min(e, 2)); return [r, r]; }, { rest: true });

  /* ---- orange gauntlet ---- */
  const GC = new Geo(), wob = (th, s, f, q) => noise(Math.cos(th) * f + 7, Math.sin(th) * f, s * q);
  const CUFF_R = (s) => [lerp(.0365, .0455, smooth(-.01, .08, s)), lerp(.0290, .0400, smooth(-.01, .08, s))];
  loft(GC, 56, 24, (v, th) => lerp(cuffFront(th) + .004, .074, v), (v, th, s, c) => {
    const k = CUFF_R(s), ell = k[0] * k[1] / Math.hypot(k[1] * Math.cos(th), k[0] * Math.sin(th)), q = s - cuffFront(th), h = s < .035 ? hug(th, c) + .0022 : 0, near = smooth(.036, .004, s); let r = lerp(ell, Math.max(h, ell * .9), near) - .003 * smooth(.050, .062, s);
    const ruff = Math.exp(-(((q - .024) / .009) ** 2)); r += smooth(.010, .018, q) * ruff * (.0036 + .0021 * Math.sin(th * 14 + 2 * wob(th, s, 2, 0))) + smooth(.016, .034, q) * (.0018 + wob(th, s, 1.6, 45) * .0040 + (Math.abs(Math.sin(s * 95 + 2.2 * wob(th, s, 1.2, 12))) ** .6 - .6) * .0042); return [r, r];
  }, { uvS: 14, uvT: 3, col: (v, th, s) => (1 - .5 * Math.exp(-(((s - cuffFront(th) - .024) / .010) ** 2)) * (.5 - .5 * Math.sin(th * 14 + 2 * wob(th, s, 2, 0)))) * lerp(.55, 1, smooth(0, .10, v)) * lerp(1, .55, smooth(.050, .062, s)) });

  /* ---- jacket sleeve ---- */
  const GS = new Geo(), end = foreLen + upLen * .82, HEM = .056;
  let foldV = 0, ci = 0; const foldC = []; loft(GS, 44, 56, v => v < .05 ? HEM + .012 - v / .05 * .012 : HEM + (end - HEM) * (((v - .05) / .95) ** 1.45), (v, th, s) => {
    const d = s - HEM, f = d / foreLen; let a = lerp(.0510, .0660, smooth(0, .6, f)), b = lerp(.0465, .0610, smooth(0, .6, f)); a += .008 * smooth(.8, 1.6, f); b += .010 * smooth(.8, 1.6, f);
    let r = a * b / Math.hypot(b * Math.cos(th), a * Math.sin(th)); if (v < .05) return [r * lerp(.90, .985, v / .05), r * lerp(.90, .985, v / .05)];
    r += .0024 * Math.exp(-(((d - .007) / .0065) ** 2)) - .0026 * Math.exp(-(((d - .017) / .0035) ** 2));   // rolled hem + stitch channel
    const fold = ph => { const q = Math.sin(ph); return .45 - 1.25 * Math.exp(-q * q * 3.2) + .35 * q * q; }, w1 = wob(th, s, .9, 6), w2 = wob(th + 2, s, 1.0, 9), w3 = wob(th + 4, s, 1.3, 11), on = smooth(.014, .040, d);
    const bunch = Math.exp(-(((d - .062) / .060) ** 2)), elb = Math.exp(-(((s - foreLen) / .085) ** 2)) * (.65 + .35 * Math.sin(th - 1.2));
    const r0 = r; r += on * (bunch * .0125 * clamp(.8 + w3 * .9, .35, 1) * fold(s * 47 + w1 * 3.4 + Math.sin(th + .6) * 1.5) + elb * .0110 * fold(s * 44 + w1 * 3 + Math.cos(th) * 1.4) + .0060 * w2 + 0.0080 * smooth(.04, .10, d) * clamp(.65 - w3 * 1.1, .15, 1) * fold(th + s * 15 + w1 * 3.5)); foldC.push(foldV = (r - r0) / .008);
    return [r, r];
  }, { uvS: 9, uvT: 3, col: (v, th, s) => { const d = s - HEM; const k = foldC[ci++ - 45 * 3]; return v < .05 ? .35 : (1 - .45 * Math.exp(-(((d - .017) / .0035) ** 2))) * clamp(.85 + .40 * (k ?? 0), .25, 1.3); } });

  /* ---- knees (only peek in when the head tips down in a wheelie) ---- */
  const GK = { pos: [], uv: [], idx: [] }; for (const sd of [-1, 1]) { const cv = new THREE.CatmullRomCurve3([V(.11, .84, .42), V(.20, .79, .18), V(.270, .70, -.10), V(.262, .59, -.11), V(.235, .38, .14)]), b = GK.pos.length / 3, p = V(), t = V(), n = V(), l = V();
    for (let j = 0; j <= 30; j++) { cv.getPoint(j / 30, p); cv.getTangent(j / 30, t); l.set(1, 0, 0).addScaledVector(t, -t.x).normalize(); n.crossVectors(l, t); for (let i = 0; i <= 20; i++) { const th = i / 20 * Math.PI * 2, r = lerp(.088, .060, j / 30) + .004 * (Math.abs(Math.sin(j * .9 + 2 * noise(Math.cos(th), Math.sin(th), j * .3))) - .5) * Math.exp(-(((j - 15) / 7) ** 2)) * 1.6 + .003 * noise(Math.cos(th) * 2, Math.sin(th) * 2, j * .4); GK.pos.push((p.x + (l.x * Math.cos(th) + n.x * Math.sin(th)) * r) * sd, p.y + (l.y * Math.cos(th) + n.y * Math.sin(th)) * r, p.z + (l.z * Math.cos(th) + n.z * Math.sin(th)) * r); GK.uv.push(i / 20 * 4, j / 30 * 7); } }
    for (let j = 0; j < 30; j++) for (let i = 0; i < 20; i++) { const a = b + i + j * 21, c = a + 21; sd < 0 ? GK.idx.push(a, a + 1, c + 1, a, c + 1, c) : GK.idx.push(a, c + 1, a + 1, a, c, c + 1); } }

  /* ---- materials ---- */
  const acc = { uStitch: { value: new THREE.Vector3(.055, .055, .06) }, uMark: { value: new THREE.Vector3(.36, .37, .39) }, uPlate: { value: new THREE.Vector4(0, 0, 0, 0) }, uHide: { value: new THREE.Vector3(.0105, .0108, .012) } }, glove = gloveMaterial(acc), time = { value: 0 }, wind = { value: 0 };
  const TAU = Math.PI * 2, weave = heightNormal(128, 128, (u, v) => { const a = Math.sin(u * TAU * 16) * Math.sin(v * TAU * 16) > 0; return (a ? Math.abs(Math.sin(u * TAU * 16)) : Math.abs(Math.sin(v * TAU * 16))) * .5; }, 1.1);
  const cloth = heightNormal(256, 256, (u, v) => { const c = Math.sin((v * 2 + u) * TAU + 1.8 * Math.sin(u * TAU + 1) + 1.4 * Math.sin((v - u * 2) * TAU)); return c * 1.1 + (hash(u * 256 | 0, v * 256 | 0, 3) - .5) * .30 + Math.sin((u + v) * TAU * 64) * .07; }, 1.0);
  weave.repeat.set(4, 3); cloth.repeat.set(1, 1);
  const orange = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(.68, .078, .002), roughness: .8, normalMap: weave, normalScale: new THREE.Vector2(.8, .8), vertexColors: true, side: THREE.DoubleSide, sheen: .15, sheenRoughness: .5, sheenColor: new THREE.Color(.9, .25, .02) });
  const jacket = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(.0155, .016, .0178), specularIntensity: .75, roughness: .66, normalMap: cloth, normalScale: new THREE.Vector2(.9, .9), vertexColors: true, side: THREE.DoubleSide, sheen: .3, sheenRoughness: .4, sheenColor: new THREE.Color(.05, .055, .065) });
  jacket.onBeforeCompile = sh => { sh.uniforms.uT = time; sh.uniforms.uW = wind; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT,uW;').replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed+=normal*uW*smoothstep(.45,.9,uv.y)*(sin(uv.y*9.+uv.x*4.2-uT*46.)+.6*sin(uv.y*17.-uv.x*6.3-uT*71.));'); };
  const denim = new THREE.MeshStandardMaterial({ color: new THREE.Color(.020, .024, .034), roughness: .85, normalMap: cloth, normalScale: new THREE.Vector2(.5, .5) });

  /* ---- skeletons ---- */
  const rest = Array.from({ length: NB }, () => new THREE.Matrix4()); rest[0].copy(H); F.forEach((f, i) => { for (let j = 0; j < 3; j++) rest[1 + i * 3 + j].copy(H).multiply(new THREE.Matrix4().makeTranslation(...f.p[j])); });
  const aim = (m, p, q, len) => { const z = T.subVectors(q, p), l = z.length(); z.multiplyScalar(1 / l); const y = Nn.set(0, 1, 0).addScaledVector(z, -z.y).normalize(), x = W.crossVectors(y, z); return m.makeBasis(x, y, z.multiplyScalar(l / len)).setPosition(p); };
  aim(rest[16], wristB, ELBOW, foreLen); aim(rest[17], ELBOW, SHOULDER, upLen); const inv = rest.map(m => m.clone().invert());
  const geos = [GL.build(), GC.build(), GS.build()], mats = [glove, orange, jacket];
  const sides = [1, -1].map(side => {
    const arm = new THREE.Group(); arm.scale.x = side; bikeRoot.add(arm);
    const root = new THREE.Group(); root.matrixAutoUpdate = false; root.matrix.copy(barsInv).multiply(new THREE.Matrix4().makeScale(side, 1, 1)).multiply(H); bars.add(root);
    const bones = Array.from({ length: NB }, () => new THREE.Bone()); root.add(bones[0]);
    F.forEach((f, i) => { let p = bones[0], q = [0, 0, 0]; for (let j = 0; j < 3; j++) { const b = bones[1 + i * 3 + j]; b.position.set(f.p[j][0] - q[0], f.p[j][1] - q[1], f.p[j][2] - q[2]); q = f.p[j]; p.add(b); p = b; } });
    const sk = new THREE.Skeleton(bones, inv); sk.computeBoneTexture(); sk.update = () => { };       // matrices are written below in arm space (double precision, no world-coordinate jitter)
    geos.forEach((g, i) => { const m = new THREE.SkinnedMesh(g, mats[i]); m.bindMode = THREE.DetachedBindMode; m.bind(sk, new THREE.Matrix4()); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; arm.add(m); });
    return { side, arm, bones, sk, wrist: V(), elbow: V(), sh: V(), grip: .3, pull: 0 };
  });
  { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(GK.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(GK.uv, 2)); g.setIndex(GK.idx); g.computeVertexNormals(); const k = new THREE.Mesh(g, denim); k.castShadow = k.receiveShadow = true; bikeRoot.add(k); }
  const tris = geos.reduce((a, g) => a + g.index.count / 3, 0) * 2 + GK.idx.length / 3; ctx.riderStats = { tris, ms: performance.now() - t0 };

  /* ---- animation ---- */
  const mInv = new THREE.Matrix4(), mm = new THREE.Matrix4(), mF = new THREE.Matrix4(), mU = new THREE.Matrix4(); let lean = 0, thr = 0, brk = 0, clu = 0, shiftKick = 0, tuck = 0;
  function update(dt, st) {
    const t = st.t; thr = damp(thr, st.throttle, 14, dt); brk = damp(brk, st.brake, 16, dt); lean = damp(lean, st.lean, 6, dt); shiftKick = Math.max(0, shiftKick - dt * 4.5); clu = damp(clu, Math.max(st.shifting > 0 ? 1 : 0, shiftKick > .35 ? .8 : 0) * lerp(1, .4, smooth(22, 32, st.speed)), 22, dt); tuck = damp(tuck, smooth(35, 85, st.speed), 2, dt);
    time.value = t % 1000; wind.value = smooth(12, 80, st.speed) * .0011; const vib = .0025 * st.rpm / 14000 + st.speed * .00002;
    for (const S of sides) {
      const b = S.bones, R = S.side > 0, roll = R ? lerp(-.10, .24, thr) : .02, pull = R ? brk : clu;
      b[0].rotation.x = roll + Math.sin(t * 83 + S.side) * vib; b[0].rotation.z = Math.sin(t * 67 + S.side * 2) * vib * .6;
      for (let i = 0; i < 2; i++) { const k = 1 + i * 3; b[k].rotation.x = -roll * .8 - pull * (.20 + i * .03); b[k + 1].rotation.x = -pull * .30; b[k + 2].rotation.x = -pull * .22; }   // lever fingers stay on the lever while the wrist rolls
      const sq = .02 * Math.sin(t * 1.3 + S.side) + pull * -.03; for (let i = 2; i < 4; i++) { b[1 + i * 3].rotation.x = sq; } b[13].rotation.x = R ? 0 : -.03 * clu;
      S.arm.updateWorldMatrix(true, false); S.bones[0].parent.updateWorldMatrix(true, false); b[0].updateMatrixWorld(true); mInv.copy(S.arm.matrixWorld).invert();
      S.wrist.copy(WR).applyMatrix4(mm.multiplyMatrices(mInv, b[0].matrixWorld));
      const sway = lean * S.side; // + = this side is the inside of the corner
      S.elbow.copy(ELBOW).add(tv.set(sway * .035 - tuck * .012 + Math.sin(t * 1.9) * .0015, -sway * .045 - tuck * .03 + Math.sin(t * 13 + S.side) * st.speed * .00001, sway * -.02 - tuck * .01)); S.sh.copy(SHOULDER).add(tv.set(sway * .05, -tuck * .05 - Math.abs(lean) * .02, -tuck * .05));
      aim(mF, S.wrist, S.elbow, foreLen); aim(mU, S.elbow, S.sh, upLen);
      const bm = S.sk.boneMatrices; for (let i = 0; i < 16; i++) mm.multiplyMatrices(mInv, b[i].matrixWorld).multiply(inv[i]).toArray(bm, i * 16); mm.multiplyMatrices(mF, inv[16]).toArray(bm, 256); mm.multiplyMatrices(mU, inv[17]).toArray(bm, 272); S.sk.boneTexture.needsUpdate = true;
    }
  }
  const suit = [orange.color.clone(), orange.sheenColor.clone(), jacket.color.clone()], tc = new THREE.Color(), SUIT = { // cuff, plate, plate mix, jacket, leather of the glove
    slash: [0x2b2e33, 0xff6a00, .75, 0x17191c], retro: [0x7a5a38, 0x55301a, .85, 0x2a1a10, 0x74441f], stealth: [0x14151b, 0x2a2340, .6, 0x08080c],
    scales: [0x5a14c8, 0x3f9a10, .55, 0x0b0713], lava: [0xe03a06, 0x1a1a1c, .4, 0x0c0b0b], fox: [0x0fb4dc, 0xe0348f, .75, 0x140a1c], royal: [0x0c0c0e, 0xd99a24, .8, 0x0c0b0a], hex: [0xdfeaf2, 0x2a8ce0, .7, 0x16304c] };
  function setBike(S) {
    const L = SUIT[S.pattern]; tc.set(L?.[4] ?? 0); L?.[4] ? acc.uHide.value.set(tc.r, tc.g, tc.b) : acc.uHide.value.set(.0105, .0108, .012); const v = (u, c, k = 1) => u.value.set(c.r * k, c.g * k, c.b * k, u.value.w);
    if (!L) { orange.color.copy(suit[0]); orange.sheenColor.copy(suit[1]); jacket.color.copy(suit[2]); acc.uStitch.value.set(.055, .055, .06); acc.uMark.value.set(.36, .37, .39); acc.uPlate.value.set(0, 0, 0, 0); return; }
    orange.color.set(L[0]).multiplyScalar(.8); orange.sheenColor.set(L[0]); jacket.color.set(L[3]); v(acc.uStitch, tc.set(S.col.accent), .55); v(acc.uMark, tc.set(S.col.accent), .8); v(acc.uPlate, tc.set(L[1]), .8); acc.uPlate.value.w = L[2];
  }
  return { update, setBike, reset() { thr = brk = clu = lean = shiftKick = 0; }, event(n) { if (n === 'shiftUp') shiftKick = .8; else if (n === 'shiftDown') shiftKick = 1; } };
}
