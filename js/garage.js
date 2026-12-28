// The garage: a workshop with the player's bikes on a turntable. Nothing is built until it is first opened.
// Own scene and camera, drawn through a small post chain (4x MSAA, bloom, ACES) straight to the canvas.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, damp, lerp, smooth, rng, canvasTex } from './util.js';

import { parts, glue } from './realbike.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z), PI = Math.PI;
const WB = .72, RF = .30, RR = .325;
const both = f => { f(-1); f(1); };
const nap = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

/* ================= geometry kit ================= */
const cr = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
function mesh(pos, idx, centre) { // indexed mesh, wound outwards (from `centre`, or by signed volume when closed)
  let vol = 0; const a = V(), b = V(), c = V();
  for (let i = 0; i < idx.length; i += 3) { a.fromArray(pos, idx[i] * 3); b.fromArray(pos, idx[i + 1] * 3); c.fromArray(pos, idx[i + 2] * 3); if (centre) { a.sub(centre); b.sub(centre); c.sub(centre); } vol += a.dot(b.cross(c)); }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function grid(fn, nu, nv, centre) {
  const pos = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) fn(i / nu, j / nv).toArray(pos, pos.length);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); }
  return mesh(pos, idx, centre);
}
function rings(R, cap = true) { // loft closed rings of points
  const n = R[0].length, pos = [], idx = []; for (const r of R) for (const p of r) p.toArray(pos, pos.length);
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; idx.push(a, b, a + n, b, b + n, a + n); }
  if (cap) for (const [k, f] of [[0, 1], [R.length - 1, 0]]) { const o = pos.length / 3, c = V(); for (const p of R[k]) c.addScaledVector(p, 1 / n); c.toArray(pos, pos.length); for (let j = 0; j < n; j++) { const a = k * n + j, b = k * n + (j + 1) % n; f ? idx.push(o, b, a) : idx.push(o, a, b); } }
  return mesh(pos, idx);
}
// superellipse loft: rows [x,y,z, halfW, halfH, exponent]
function loft(rows, { seg = 16, sub = 4, cap = true, hint = [1, 0, 0] } = {}) {
  const n = rows.length, H = V(...hint), at = v => { const f = clamp(v, 0, 1) * (n - 1), i = Math.min(n - 2, f | 0), t = f - i, o = []; for (let k = 0; k < 6; k++) { const q = r => rows[clamp(r, 0, n - 1)][k] ?? 2.4; o.push(cr(q(i - 1), q(i), q(i + 1), q(i + 2), t)); } return o; };
  const R = [], N = (n - 1) * sub;
  const ring = (v, sc, push) => { const c = at(v), p0 = at(v - .01), p1 = at(v + .01), t = V(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize(), r = H.clone().addScaledVector(t, -t.dot(H)).normalize(), u = t.clone().cross(r), o = [];
    for (let j = 0; j < seg; j++) { const a = j / seg * 2 * PI, e = 2 / c[5], ca = Math.cos(a), sa = Math.sin(a); o.push(V(c[0], c[1], c[2]).addScaledVector(r, Math.sign(ca) * Math.abs(ca) ** e * Math.max(.0008, c[3]) * sc).addScaledVector(u, Math.sign(sa) * Math.abs(sa) ** e * Math.max(.0008, c[4]) * sc).addScaledVector(t, push * Math.min(c[3], c[4]))); } return o; };
  if (cap) R.push(ring(0, .8, -.3)); for (let i = 0; i <= N; i++) R.push(ring(i / N, 1, 0)); if (cap) R.push(ring(1, .8, .3));
  return rings(R, cap);
}
const tube = (pts, r, seg = 8, n = 0) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p))), n || Math.max(1, (pts.length - 1) * 6), r, seg);
const rod = (a, b, r, r2 = r, seg = 14) => { const A = V(...a), B = V(...b), g = new THREE.CylinderGeometry(r2, r, A.distanceTo(B), seg); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), B.clone().sub(A).normalize())); const m = A.add(B).multiplyScalar(.5); g.translate(m.x, m.y, m.z); return g; };
const lathe = (pts, seg = 48, x = 0, y = 0, z = 0) => { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); g.rotateZ(-PI / 2); g.translate(x, y, z); return g; }; // axis X
const cyl = (r0, r1, len, x, y, z, seg = 24) => { const g = new THREE.CylinderGeometry(r1, r0, len, seg); g.rotateZ(-PI / 2); g.translate(x, y, z); return g; };
const rbox = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, r = .006) => { const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * .45, h * .45, d * .45)); g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
const sharp = (g, a = .55) => toCreasedNormals(g, a);
// wing blade: rows [x,y,z,chord,thickness,pitch], chord runs along z
const AF = [[-.5, 0], [-.42, .42], [-.2, .5], [.15, .34], [.5, .03], [.5, -.03], [.15, -.12], [-.2, -.22], [-.42, -.26]];
const blade = rows => sharp(rings(rows.map(([x, y, z, c, t, p = 0]) => AF.map(([a, b]) => V(x, y + b * t - Math.sin(p) * a * c, z + Math.cos(p) * a * c)))), .7);

// lofted skin: stations [z, [[x,y],...]]; section points listed in `crease` stay sharp, the rest is a spline
function skin(st, crease = []) {
  const n = st[0][1].length, C = [...new Set([0, n - 1, ...crease])].sort((a, b) => a - b);
  const sec = v => { const f = clamp(v, 0, 1) * (st.length - 1), i = Math.min(st.length - 2, f | 0), t = f - i, S = k => st[clamp(k, 0, st.length - 1)], o = []; for (let k = 0; k < n; k++) o.push(V(Math.max(0, cr(S(i - 1)[1][k][0], S(i)[1][k][0], S(i + 1)[1][k][0], S(i + 2)[1][k][0], t)), cr(S(i - 1)[1][k][1], S(i)[1][k][1], S(i + 1)[1][k][1], S(i + 2)[1][k][1], t), cr(S(i - 1)[0], S(i)[0], S(i + 1)[0], S(i + 2)[0], t))); return o; };
  const at = (v, u) => { const P = sec(v); let j = 0; while (j < C.length - 2 && u > C[j + 1]) j++; const a = C[j], b = C[j + 1], i = clamp(Math.floor(u), a, b - 1), t = u - i, q = k => k < a ? P[a].clone().multiplyScalar(2).sub(P[a + 1]) : k > b ? P[b].clone().multiplyScalar(2).sub(P[b - 1]) : P[k]; const A = q(i - 1), B = q(i), D = q(i + 1), E = q(i + 2); return V(cr(A.x, B.x, D.x, E.x, t), cr(A.y, B.y, D.y, E.y, t), cr(A.z, B.z, D.z, E.z, t)); };
  const side = (p, s) => { p.x *= s; return p; };
  return {
    at, sec,
    strip(s, u0, u1, nu = 6, nv = 40, v0 = 0, v1 = 1, off = 0) { const c = at((v0 + v1) / 2, 0), P = sec((v0 + v1) / 2); c.y = (P[0].y + P[n - 1].y) / 2; c.x = 0; return grid((a, b) => { const p = at(lerp(v0, v1, b), lerp(u0, u1, a)); if (off) { const r = Math.hypot(p.x, p.y - c.y) || 1; p.x += p.x / r * off; p.y += (p.y - c.y) / r * off; } return side(p, s); }, nu, nv, c); },
    cap(s, v) { const P = []; for (let i = 0; i <= 14; i++) P.push(at(v, i / 14 * (n - 1))); const c = V(0, (P[0].y + P[14].y) / 2, P[0].z), pos = [], idx = []; c.toArray(pos, 0); for (const p of P) side(p, s).toArray(pos, pos.length); for (let i = 1; i < 15; i++) idx.push(0, i, i + 1); return mesh(pos, idx, V(0, c.y, c.z + (v < .5 ? .1 : -.1))); },
  };
}

// body side surface: half width as a function of (z, y), Catmull-Rom table
const WZ = [-1.0, -.78, -.5, -.25, 0, .2, .4], WY = [.12, .30, .45, .60, .75, .92], WT = [
  [.03, .055, .085, .105, .110, .100, .07], [.05, .10, .150, .180, .182, .150, .10], [.08, .14, .192, .222, .212, .172, .12],
  [.09, .165, .225, .248, .226, .180, .13], [.10, .185, .248, .256, .220, .170, .13], [.11, .190, .250, .236, .180, .140, .11]];
function halfW(z, y) {
  const f = (K, v) => { v = clamp(v, K[0], K[K.length - 1]); let i = 0; while (i < K.length - 2 && v > K[i + 1]) i++; return [i, (v - K[i]) / (K[i + 1] - K[i])]; }, [i, a] = f(WZ, z), [j, b] = f(WY, y);
  const row = r => { const R = WT[clamp(r, 0, 5)], q = k => R[clamp(k, 0, 6)]; return cr(q(i - 1), q(i), q(i + 1), q(i + 2), a); }; return cr(row(j - 1), row(j), row(j + 1), row(j + 2), b);
}
// flat outline [z,y] with rounded corners, tessellated and pressed onto the body surface, with thickness
function round(P, r) { const o = []; const n = P.length; for (let i = 0; i < n; i++) { const p = P[i], a = P[(i + n - 1) % n], b = P[(i + 1) % n], q = p[2] ?? r, la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), ra = Math.min(q, la * .45) / la, rb = Math.min(q, lb * .45) / lb, A = [lerp(p[0], a[0], ra), lerp(p[1], a[1], ra)], B = [lerp(p[0], b[0], rb), lerp(p[1], b[1], rb)]; for (let k = 0; k <= 5; k++) { const t = k / 5; o.push([lerp(lerp(A[0], p[0], t), lerp(p[0], B[0], t), t), lerp(lerp(A[1], p[1], t), lerp(p[1], B[1], t), t)]); } } return o; }
function panel(P, s, { off = 0, thick = .014, r = .012, L = .03, holes = [], w = halfW, relief = null } = {}) {
  const dense = c => { const o = []; for (let i = 0; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length], d = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(d / L)); if (d < 1e-5) continue; for (let j = 0; j < k; j++) o.push(new THREE.Vector2(lerp(a[0], b[0], j / k), lerp(a[1], b[1], j / k))); } return o; };
  let out = dense(round(P, r)); if (THREE.ShapeUtils.isClockWise(out)) out = out.reverse(); const hs = holes.map(h => { let q = dense(round(h, r)); if (!THREE.ShapeUtils.isClockWise(q)) q = q.reverse(); return q; });
  const pts = [...out, ...hs.flat()], nb = pts.length; let tri = THREE.ShapeUtils.triangulateShape(out, hs); const mid = new Map();
  for (let it = 0; it < 7; it++) { // split long edges at shared midpoints: no cracks
    const next = []; let any = false; const m = (a, b) => { if (pts[a].distanceTo(pts[b]) <= L * 1.35) return -1; const k = a < b ? a * 1e5 + b : b * 1e5 + a; let i = mid.get(k); if (i === undefined) { i = pts.length; pts.push(pts[a].clone().add(pts[b]).multiplyScalar(.5)); mid.set(k, i); } any = true; return i; };
    for (const [a, b, c] of tri) { const x = m(a, b), y = m(b, c), z = m(c, a), n = (x >= 0) + (y >= 0) + (z >= 0);
      if (!n) next.push([a, b, c]); else if (n === 3) next.push([a, x, z], [x, b, y], [z, y, c], [x, y, z]);
      else if (n === 1) x >= 0 ? next.push([a, x, c], [x, b, c]) : y >= 0 ? next.push([a, b, y], [a, y, c]) : next.push([a, b, z], [z, b, c]);
      else if (x < 0) next.push([a, b, y], [a, y, z], [z, y, c]); else if (y < 0) next.push([a, x, z], [x, b, c], [x, c, z]); else next.push([a, x, c], [x, y, c], [x, b, y]); }
    tri = next; if (!any) break;
  }
  const X = (p, o) => V(s * (w(p.x, p.y) + o + (relief ? relief(p.x, p.y) : 0)), p.y, p.x), pos = [], idx = []; pts.forEach((p, i) => X(p, off - (i < nb ? .0028 : 0)).toArray(pos, pos.length)); for (const t of tri) idx.push(...t);
  const face = mesh(pos, idx, V(-s * .5, .6, 0)), parts = [face.toNonIndexed()];
  for (const c of [out, ...hs]) { const wp = [], wi = [], n = c.length; for (const p of c) { X(p, off - .0028).toArray(wp, wp.length); X(p, off - thick).toArray(wp, wp.length); } for (let i = 0; i < n; i++) { const a = i * 2, b = (i + 1) % n * 2; wi.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = mesh(wp, wi); // outward = away from the outline's inside
    const p0 = c[0], p1 = c[1], nx = p1.y - p0.y, ny = -(p1.x - p0.x), nn = g.attributes.normal; if (nn.getZ(0) * nx + nn.getY(0) * ny < 0) { const I = g.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; } g.computeVertexNormals(); } parts.push(g.toNonIndexed()); }
  return mergeGeometries(parts);
}

/* ================= part collectors ================= */
const SX = 2.2, UVW = 2048; // livery sheet: left side, right side, seen from above
function paintUV(g, top) {
  g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, n = p.count, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i += 3) { const L = p.getX(i) + p.getX(i + 1) + p.getX(i + 2) < 0; for (let j = i; j < i + 3; j++) { const x = p.getX(j), y = p.getY(j), z = p.getZ(j); if (top) { uv[j * 2] = (z + 1.1) / SX; uv[j * 2 + 1] = 1 - (1536 + (clamp(x, -.318, .318) + .32) / .64 * 512) / UVW; } else { uv[j * 2] = L ? (z + 1.1) / SX : (1.1 - z) / SX; uv[j * 2 + 1] = 1 - ((L ? 0 : 768) + clamp(1.12 - y, .002, .998) * 768) / UVW; } } }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', p); o.setAttribute('normal', g.attributes.normal); o.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return o;
}
function carbonUV(g) {
  g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, N = g.attributes.normal, n = p.count, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i += 3) { const ax = Math.abs(N.getX(i) + N.getX(i + 1) + N.getX(i + 2)), ay = Math.abs(N.getY(i) + N.getY(i + 1) + N.getY(i + 2)), az = Math.abs(N.getZ(i) + N.getZ(i + 1) + N.getZ(i + 2)); for (let j = i; j < i + 3; j++) { const x = p.getX(j), y = p.getY(j), z = p.getZ(j), q = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y]; uv[j * 2] = (q[0] + q[1]) * 9; uv[j * 2 + 1] = (q[1] - q[0]) * 9; } }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', p); o.setAttribute('normal', N); o.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return o;
}
class Bin { // vertex-coloured parts: palette key, roughness, metalness
  constructor() { this.g = []; this.k = []; }
  add(g, key, rough = .5, metal = 0) { g = g.index ? g.toNonIndexed() : g; const o = new THREE.BufferGeometry(), n = g.attributes.position.count, rm = new Float32Array(n * 2); for (let i = 0; i < n; i++) { rm[i * 2] = rough; rm[i * 2 + 1] = metal; } o.setAttribute('position', g.attributes.position); o.setAttribute('normal', g.attributes.normal); o.setAttribute('aRM', new THREE.BufferAttribute(rm, 2)); this.g.push(o); this.k.push([key, n]); return this; }
  done() { const g = mergeGeometries(this.g); g.userData.keys = this.k; return g; }
}
const MET = { tyre: 0x0c0c0d, steel: 0xc3c7cb, dark: 0x26282c, black: 0x0c0d0f, frame: 0x33363b, arm: 0x8d9299, ti: 0xa39a90, blue: 0x5b6f9c, soot: 0x040404, cast: 0x3d4045, grey: 0x6c7076, seat: 0x101012, gold: 0xd9a03a, wire: 0x141416, wood: 0x6a4526, white: 0xd8dadb };
function tinted(geo, pal, ao = true) {
  const n = geo.attributes.position.count, out = new Float32Array(n * 3), c = new THREE.Color(), p = geo.attributes.position, nr = geo.attributes.normal; let i = 0;
  for (const [k, m] of geo.userData.keys) { c.setHex(typeof k === 'number' ? k : pal[k] ?? MET[k] ?? 0xff00ff); for (const e = i + m; i < e; i++) { const y = p.getY(i), a = ao ? lerp(.55, 1, smooth(.12, .7, y)) * (1 - .35 * Math.max(0, -nr.getY(i))) : 1; out[i * 3] = c.r * a; out[i * 3 + 1] = c.g * a; out[i * 3 + 2] = c.b * a; } }
  const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'aRM']) g.setAttribute(k, geo.attributes[k]); g.setAttribute('color', new THREE.BufferAttribute(out, 3)); return g;
}

/* ================= wheels ================= */
function discPlate(r0, r1, wav, t, x) { // petal disc with drilled rows
  const S = new THREE.Shape(), n = 96; for (let i = 0; i <= n; i++) { const a = i / n * 2 * PI, r = r1 + wav * Math.cos(a * 12); i ? S.lineTo(Math.cos(a) * r, Math.sin(a) * r) : S.moveTo(r, 0); }
  const hole = (r, a, q, k = 8) => { const h = new THREE.Path(); for (let i = 0; i <= k; i++) { const b = -i / k * 2 * PI; i ? h.lineTo(Math.cos(a) * r + Math.cos(b) * q, Math.sin(a) * r + Math.sin(b) * q) : h.moveTo(Math.cos(a) * r + q, Math.sin(a) * r); } S.holes.push(h); };
  hole(0, 0, r0, 48); for (let i = 0; i < 24; i++) { const a = i / 24 * 2 * PI; for (let k = 0; k < 3; k++) hole(lerp(r0 + .012, r1 - .010, k / 2), a + k * .085, .0036); }
  const g = new THREE.ExtrudeGeometry(S, { depth: t, bevelEnabled: false, curveSegments: 4 }); g.rotateY(PI / 2); g.translate(x - t / 2, 0, 0); g.deleteAttribute('uv'); return g;
}
function wheel(R, hw, rear, style) {
  const B = new Bin(), rim = .216, b = hw * .84;
  B.add(sharp(lathe([[rim + .008, -b], [rim + .008, -b + .006], [rim - .006, -b * .86], [rim - .030, -b * .5], [rim - .032, b * .5], [rim - .006, b * .86], [rim + .008, b - .006], [rim + .008, b]], 72), .5), 'rim', .26, .55);
  both(s => B.add(lathe([[rim + .0085, s * (b - .0005)], [rim + .0025, s * (b + .0012)], [rim - .001, s * (b - .003)]], 72), 'pin', .35, .1));
  const spoke = (a, r0, r1, sw, w0, w1, x0, x1, t = .011) => { const R0 = []; for (let i = 0; i <= 6; i++) { const k = i / 6, r = lerp(r0, r1, k), an = a + sw * k * k, w = lerp(w0, w1, k) * (1 - .35 * Math.sin(PI * k)), x = lerp(x0, x1, k), c = Math.cos(an), q = Math.sin(an), P = (dx, dw) => V(x + dx, c * r - q * dw, q * r + c * dw); R0.push([P(t, 0), P(t * .35, w), P(-t * .6, w), P(-t, 0), P(-t * .6, -w), P(t * .35, -w)]); } B.add(sharp(rings(R0, false), .4), 'rim', .26, .55); };
  const n = style === 1 ? 5 : style === 2 ? 9 : 7;
  for (let i = 0; i < n; i++) { const a = i / n * 2 * PI;
    if (style === 1) both(s => { spoke(a, .03, .115, 0, .017, .013, s * .02, s * .012); spoke(a + s * .02, .10, rim - .02, s * .26, .012, .011, 0, s * hw * .28); });
    else if (style === 2) spoke(a, .03, rim - .02, .62, .016, .012, .012, hw * .22);
    else both(s => spoke(a + s * .06, .03, rim - .02, s * .13, .009, .008, s * .016, s * hw * .3)); }
  B.add(sharp(lathe([[.012, -hw * .9], [.030, -hw * .9], [.036, -hw * .55], [.044, -.02], [.044, .02], [.036, hw * .55], [.030, hw * .9], [.012, hw * .9]], 36), .5), 'rim', .3, .6);
  B.add(cyl(.013, .013, hw * 2.2, 0, 0, 0, 16), 'steel', .25, 1);
  if (rear) {
    B.add(discPlate(.074, .110, .0025, .005, hw + .006), 'steel', .28, 1); B.add(cyl(.05, .072, .008, hw + .003, 0, 0, 32), 'anod', .3, .8);
    B.add(sharp(lathe([[.052, -hw - .016], [.108, -hw - .016], [.112, -hw - .012], [.112, -hw - .009], [.052, -hw - .009]], 60), .5), 'anod', .3, .85);
    for (let i = 0; i < 44; i++) { const a = i / 44 * 2 * PI; B.add(rbox(.004, .010, .007, -hw - .0125, .1145, 0, 0, 0, 0, .001).applyMatrix4(new THREE.Matrix4().makeRotationX(a)), 'anod', .3, .85); }
  } else both(s => { B.add(discPlate(.098, .160, .003, .005, s * (hw + .008)), 'steel', .25, 1); B.add(sharp(lathe([[.05, s * (hw + .004)], [.094, s * (hw + .004)], [.094, s * (hw + .010)], [.05, s * (hw + .010)], [.05, s * (hw + .004)]], 40), .5), 'anod', .32, .8); for (let i = 0; i < 10; i++) { const a = (i + .5) / 10 * 2 * PI; B.add(cyl(.0062, .0062, .009, s * (hw + .0085), Math.cos(a) * .0965, Math.sin(a) * .0965, 10), 'gold', .3, .9); } });
  const pts = []; for (let i = 0; i <= 28; i++) { const a = -1 + i / 14, k = Math.abs(a); pts.push(new THREE.Vector2(k > .9 ? lerp(R - .058, rim + .004, (k - .9) / .1) : R - (1 - Math.sqrt(1 - (k / .9 * .93) ** 2)) * .0915, Math.sign(a) * (k > .9 ? lerp(hw * .985, b, (k - .9) / .1) : hw * .985 * Math.sin(k / .9 * PI / 2 * .93) / Math.sin(PI / 2 * .93)))); }
  const ty = new THREE.LatheGeometry(pts, 96); ty.rotateZ(-PI / 2); return { rim: B.done(), tyre: ty };
}

/* ================= the bike ================= */
const NOSE = skin([
  [-1.0, [[0, .890], [.020, .889], [.042, .876], [.044, .858], [0, .842]]], [-.955, [[0, .930], [.062, .920], [.104, .893], [.101, .850], [0, .820]]], [-.875, [[0, .972], [.100, .952], [.156, .910], [.148, .842], [0, .800]]],
  [-.77, [[0, .995], [.140, .990], [.208, .934], [.196, .838], [0, .790]]], [-.62, [[0, .975], [.166, 1.016], [.242, .944], [.230, .836], [0, .80]]], [-.47, [[0, .95], [.176, 1.010], [.250, .930], [.240, .842], [0, .82]]], [-.40, [[0, .94], [.172, .985], [.244, .912], [.236, .850], [0, .83]]]], [1, 2, 3]);
const TANK = skin([
  [-.385, [[0, .955], [.092, .948], [.142, .900], [.146, .862], [.118, .815]]], [-.25, [[0, 1.004], [.112, .990], [.178, .925], [.178, .880], [.140, .80]]], [-.08, [[0, 1.012], [.104, .996], [.184, .928], [.182, .872], [.138, .775]]],
  [.08, [[0, .980], [.082, .960], [.148, .892], [.140, .840], [.112, .755]]], [.21, [[0, .908], [.058, .892], [.094, .848], [.090, .806], [.080, .745]]], [.30, [[0, .858], [.045, .846], [.066, .816], [.066, .786], [.062, .745]]]], [1, 2]);
const TAILS = [ // three tail units
  skin([[.40, [[0, .878], [.098, .872], [.150, .832], [.120, .796], [.05, .780]]], [.56, [[0, .915], [.108, .910], [.146, .868], [.112, .836], [.05, .822]]], [.74, [[0, .975], [.092, .968], [.118, .930], [.086, .900], [.04, .884]]], [.92, [[0, 1.030], [.062, 1.024], [.076, .994], [.052, .974], [.02, .962]]], [1.06, [[0, 1.066], [.022, 1.062], [.026, 1.048], [.018, 1.040], [.006, 1.036]]]], [1, 2]),
  skin([[.40, [[0, .878], [.098, .872], [.150, .832], [.120, .796], [.05, .780]]], [.56, [[0, .925], [.104, .914], [.150, .872], [.112, .838], [.05, .822]]], [.72, [[0, .985], [.080, .970], [.128, .945], [.084, .908], [.04, .892]]], [.86, [[0, 1.022], [.056, 1.012], [.104, 1.010], [.052, .964], [.02, .950]]], [.99, [[0, 1.040], [.026, 1.034], [.070, 1.066], [.030, 1.012], [.006, 1.004]]]], [1, 2]),
  skin([[.40, [[0, .878], [.098, .872], [.150, .832], [.120, .796], [.05, .780]]], [.56, [[0, .940], [.104, .926], [.142, .876], [.112, .838], [.05, .822]]], [.74, [[0, .996], [.088, .980], [.112, .925], [.086, .892], [.04, .876]]], [.90, [[0, 1.010], [.070, .998], [.088, .948], [.066, .922], [.02, .910]]], [1.0, [[0, 1.004], [.056, .994], [.072, .952], [.052, .930], [.012, .920]]]], [1, 2])];
const FORM = { // bodywork per bike
  vanta: { wing: 0, tail: 0, pipe: 0, wheel: 0, screen: 0 }, toxin: { wing: 1, tail: 1, pipe: 1, wheel: 2, screen: 1 }, ember: { wing: 2, tail: 2, pipe: 2, wheel: 1, screen: 0 },
  kitsune: { wing: 3, tail: 1, pipe: 1, wheel: 2, screen: 1 }, aurum: { wing: 0, tail: 0, pipe: 2, wheel: 1, screen: 2 }, glacier: { wing: 1, tail: 2, pipe: 0, wheel: 0, screen: 1 } };
const form = s => FORM[s.id] || FORM.vanta;

let MECH = null; const WHEELS = {};
function mechanics() { // everything under the paint, shared by all bikes
  if (MECH) return MECH; const B = new Bin();
  /* engine */
  B.add(rbox(.30, .20, .34, 0, .43, .02, .12, 0, 0, .03), 'cast', .55, .55); B.add(rbox(.27, .17, .22, 0, .60, -.15, -.45, 0, 0, .02), 'cast', .5, .6); B.add(rbox(.285, .07, .23, 0, .695, -.20, -.45, 0, 0, .018), 'dark', .42, .5);
  for (let i = 0; i < 5; i++) B.add(rbox(.285, .006, .235, 0, .545 + i * .024, -.125 - i * .0115, -.45, 0, 0, .002), 'grey', .45, .7);
  B.add(rbox(.25, .13, .30, 0, .34, .06, 0, 0, 0, .03), 'dark', .6, .5); // sump
  both(s => {
    const cx = s * .150; B.add(sharp(lathe([[.001, s * .062], [.060, s * .062], [.078, s * .052], [.092, s * .030], [.096, 0], [.096, -s * .03]].map(p => p), 48, cx, .455, .06), .5), 'cover', .34, .75);
    B.add(sharp(lathe([[.001, s * .070], [.034, s * .070], [.040, s * .064], [.040, s * .055]], 36, cx, .455, .06), .5), 'anod', .28, .85); B.add(lathe([[.001, s * .040], [.040, s * .040], [.050, s * .025], [.052, 0]], 32, s * .150, .435, .20), 'cover', .36, .7); B.add(lathe([[.001, s * .034], [.030, s * .034], [.038, s * .02], [.040, 0]], 28, s * .15, .50, -.085), 'cover', .36, .7);
    for (let i = 0; i < 10; i++) { const a = i / 10 * 2 * PI; B.add(cyl(.0052, .0052, .010, cx + s * .040, .455 + Math.cos(a) * .0865, .06 + Math.sin(a) * .0865, 6), 'steel', .3, 1); }
    /* twin-spar frame */
    B.add(sharp(loft([[s * .072, .905, -.43, .022, .050, 4], [s * .135, .845, -.27, .017, .072, 5], [s * .172, .755, -.04, .016, .066, 5], [s * .165, .640, .16, .017, .056, 5], [s * .135, .50, .27, .020, .052, 5], [s * .125, .39, .30, .020, .045, 4]], { seg: 20, sub: 5 }), .45), 'frame', .3, .85);
    B.add(tube([[s * .15, .77, .02], [s * .135, .80, .30], [s * .095, .865, .62]], .0125, 10), 'frame', .35, .8); B.add(tube([[s * .145, .60, .22], [s * .125, .73, .42], [s * .09, .855, .66]], .0115, 10), 'frame', .35, .8); B.add(rod([s * .142, .795, .20], [s * .13, .715, .40], .009), 'frame', .35, .8);
    /* rearset, peg, lever */
    B.add(sharp(rbox(.010, .13, .055, s * .175, .47, .335, -.5, 0, 0, .004), .4), 'anod', .3, .8); B.add(rod([s * .18, .435, .36], [s * .262, .435, .365], .0105), 'steel', .35, .95); B.add(sharp(rbox(.008, .085, .075, s * .18, .515, .37, .3, 0, 0, .004), .4), 'black', .35, .3); B.add(rod([s * .19, .41, .34], [s * .195, .385, .20], .0055), 'anod', .3, .8); B.add(rod([s * .185, .385, .195], [s * .235, .385, .195], .007), 'steel', .3, 1);
    /* fork: anodised uppers, dark lowers, axle clamp, radial caliper */
    B.add(rod([s * .106, 1.0, -.418], [s * .106, .60, -.575], .0285, .0285, 28), 'fork', .24, .8); B.add(rod([s * .106, .60, -.575], [s * .106, .585, -.581], .032, .032, 28), 'black', .5, .3); B.add(rod([s * .106, .585, -.581], [s * .106, .315, -.690], .0215, .0215, 24), 'steel', .08, 1); B.add(sharp(rbox(.036, .115, .062, s * .106, .335, -.70, .35, 0, 0, .012), .5), 'dark', .4, .6);
    B.add(cyl(.019, .019, .03, s * .128, RF, -WB, 20), 'steel', .25, 1); B.add(cyl(.010, .010, .02, s * .146, RF, -WB, 6), 'anod', .25, .9);
    B.add(sharp(rbox(.040, .118, .056, s * .088, .398, -.595, .55, 0, 0, .012), .5), 'caliper', .32, .35); B.add(rbox(.012, .080, .034, s * .111, .400, -.596, .55, 0, 0, .004), 'black', .4, .4); for (const k of [-1, 1]) B.add(cyl(.011, .011, .048, s * .088, .398 + k * .026, -.595 + k * .0162, 14), 'steel', .3, 1);
    B.add(tube([[s * .10, .44, -.57], [s * .125, .56, -.52], [s * .09, .75, -.47], [s * .06, .90, -.44]], .0042, 6), 'wire', .5, .2);
    /* clip-ons, grips, levers, masters */
    B.add(sharp(rbox(.050, .034, .060, s * .108, .955, -.436, -.37, 0, 0, .010), .5), 'anod', .28, .8); B.add(rod([s * .12, .952, -.425], [s * .275, .925, -.405], .011), 'dark', .3, .8); B.add(rod([s * .272, .9255, -.405], [s * .385, .9055, -.390], .0165, .0165, 20), 'black', .85); for (let i = 0; i < 9; i++) B.add(lathe([[.0172, -.0022], [.0182, 0], [.0172, .0022]], 18).rotateZ(-s * .175).rotateY(-s * .13).translate(s * (.283 + i * .0118), .9236 - i * .0021, -.4035 + i * .00157), 'black', .7);
    B.add(cyl(.0185, .0165, .018, s * .395, .904, -.389, 20), 'anod', .25, .85); B.add(rbox(.040, .030, .036, s * .235, .938, -.425, 0, 0, 0, .008), 'black', .4, .3);
    B.add(tube([[s * .215, .940, -.452], [s * .26, .934, -.468], [s * .33, .920, -.462], [s * .385, .905, -.440]], .0052, 8), 'anod', .28, .85); B.add(rbox(.018, .034, .052, s * .215, .948, -.452, 0, 0, 0, .005), 'dark', .35, .6);
    B.add(tube([[s * .395, .904, -.395], [s * .418, .901, -.43], [s * .412, .902, -.49], [s * .37, .905, -.52]], .005, 8), 'black', .4, .2); // lever guard
    /* swingarm */
    B.add(sharp(loft([[s * .098, .455, .27, .030, .050, 4], [s * .118, .452, .42, .020, .062, 5], [s * .136, .400, .58, .015, .042, 5], [s * .140, .345, .70, .015, .034, 5], [s * .140, .330, .80, .013, .030, 4]], { seg: 20, sub: 5 }), .45), 'arm', .26, .9); B.add(tube([[s * .112, .50, .36], [s * .128, .545, .47], [s * .136, .47, .60], [s * .14, .365, .70]], .0125, 10), 'arm', .28, .9);
    B.add(sharp(rbox(.024, .050, .085, s * .148, RR, WB + .012, 0, 0, 0, .008), .5), 'anod', .3, .8); B.add(cyl(.019, .019, .026, s * .165, RR, WB, 6), 'steel', .25, 1);
  });
  B.add(sharp(rbox(.245, .024, .072, 0, .985, -.424, -.37, 0, 0, .008), .5), 'anod', .28, .8); B.add(cyl(.022, .022, .028, 0, 0, 0, 24).rotateZ(PI / 2).rotateX(-.37).translate(0, 1.0, -.422), 'steel', .2, 1); B.add(rbox(.225, .03, .066, 0, .80, -.497, -.37, 0, 0, .008), 'dark', .4, .7);
  B.add(rod([.02, .945, -.455], [.13, .935, -.47], .0095), 'gold', .25, .9); // steering damper
  /* radiators with fins, hoses */
  B.add(rbox(.33, .285, .030, 0, .635, -.395, .24, 0, 0, .006), 'black', .5, .5); for (let i = 0; i < 26; i++) B.add(rbox(.31, .0022, .006, 0, .505 + i * .0104, -.4425 + i * .00255, .24, 0, 0, .001), 'grey', .4, .8); B.add(rbox(.26, .11, .028, 0, .415, -.43, .30, 0, 0, .005), 'black', .5, .5); for (let i = 0; i < 10; i++) B.add(rbox(.245, .0022, .006, 0, .372 + i * .0098, -.4595 + i * .003, .30, 0, 0, .001), 'grey', .4, .8);
  B.add(tube([[.14, .74, -.36], [.17, .70, -.24], [.13, .62, -.12]], .015, 10), 'black', .5, .1); B.add(tube([[-.14, .52, -.39], [-.165, .46, -.25], [-.13, .42, -.12]], .015, 10), 'black', .5, .1);
  /* headers */
  for (let i = 0; i < 4; i++) { const x = -.099 + i * .066; B.add(tube([[x, .60, -.255], [x * 1.05, .52, -.345], [x * .98, .38, -.350], [x * .6, .262, -.22], [x * .34 + .02, .235, -.05]], .0185, 12, 30), 'ti', .24, 1); }
  B.add(loft([[.02, .235, -.06, .060, .030, 2.4], [.03, .232, .05, .040, .036, 2.2], [.045, .235, .14, .030, .030, 2]], { seg: 18 }), 'blue', .25, 1);
  /* shock */
  { for (let i = 0; i <= 7; i++) B.add(new THREE.TorusGeometry(.031, .0062, 8, 22).rotateX(PI / 2 - .5 + .08).translate(0, .50 + i * .021, .315 - i * .0112), 'spring', .3, .4); B.add(rod([0, .46, .335], [0, .69, .215], .013), 'steel', .12, 1); B.add(rod([.055, .56, .33], [.055, .69, .28], .019), 'anod', .25, .8); }
  /* chain run, guard */
  { const A = [[.0, .455, .150, .030], [0, RR, WB, .114]], x = -.098 - .018, P = []; const th = Math.asin((A[1][3] - A[0][3]) / Math.hypot(WB - .15, .455 - RR)), d = Math.atan2(RR - .455, WB - .15); const up = d + PI / 2 + th, dn = d - PI / 2 - th;
    const pt = (k, a) => [A[k][1] + Math.sin(a) * A[k][3], A[k][2] + Math.cos(a) * A[k][3]]; for (let i = 0; i <= 14; i++) P.push(pt(1, lerp(dn, up, i / 14))); for (let i = 0; i <= 6; i++) P.push(pt(0, lerp(up, dn + 2 * PI, i / 6)));
    let L = 0; const seg = P.map((p, i) => { const q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); const o = [L, l, p, q]; L += l; return o; }), n = Math.round(L / .0145); for (let i = 0; i < n; i++) { const s = i / n * L, e = seg.find(q => s >= q[0] && s < q[0] + q[1] + 1e-9) || seg[0], t = (s - e[0]) / (e[1] || 1), a = Math.atan2(e[3][0] - e[2][0], e[3][1] - e[2][1]); B.add(rbox(i & 1 ? .017 : .012, .0115, .0165, x, lerp(e[2][0], e[3][0], t), lerp(e[2][1], e[3][1], t), -a, 0, 0, .003), 'chain', .3, .95); } }
  B.add(rbox(.006, .030, .30, -.128, .475, .50, .30, 0, 0, .003), 'black', .5, .2);
  B.add(sharp(rbox(.028, .068, .040, .100, .345, .60, -.2, 0, 0, .008), .5), 'caliper', .32, .35);
  /* dash, brackets, tail light housing, plate hanger */
  B.add(rbox(.150, .092, .016, 0, 1.035, -.565, -.62, 0, 0, .008), 'black', .4, .2); B.add(rod([0, .94, -.62], [0, 1.02, -.58], .012), 'dark', .5, .4);
  /* seat */
  B.add(loft([[0, .838, .235, .075, .028, 2.8], [0, .846, .31, .118, .030, 3], [0, .852, .40, .134, .028, 3], [0, .872, .485, .120, .024, 3], [0, .905, .535, .098, .016, 3]], { seg: 28, sub: 5 }), 'seat', .82, 0); for (const z of [.33, .39, .45]) B.add(tube([[-.115, .868 + (z - .33) * .12, z + .02], [0, .8795 + (z - .33) * .15, z], [.115, .868 + (z - .33) * .12, z + .02]], .0016, 5), 'pin', .6);
  return MECH = B.done();
}
function bodywork(spec) {
  const f = form(spec), paint = [], carbon = [], B = new Bin(), lens = [], red = [], glass = [], P = (g, top) => paint.push(paintUV(g, top)), K = g => carbon.push(carbonUV(g));
  both(s => {
    /* nose: carbon spine, painted cheeks, dark lens pocket with LED blade */
    B.add(NOSE.strip(s, 0, 1, 6, 30, .30, 1), 'black', .6, 0); K(NOSE.strip(s, 0, 1, 6, 16, 0, .36)); P(NOSE.strip(s, 1, 2, 5, 44)); P(NOSE.strip(s, 2, 3, 5, 44)); B.add(NOSE.strip(s, 3, 4, 5, 30), 'black', .5, .1);
    B.add(NOSE.strip(s, 2.0, 2.86, 4, 22, .035, .36, .0022), 'lens', .06, 0);
    const led = (a, b, u0, u1, w) => { const L = grid((u, v) => { const t = lerp(a, b, v), c = lerp(u0, u1, v), p = NOSE.at(t, c + (u - .5) * w * Math.sin(PI * (v * .86 + .1))); p.x = s * (p.x + .0065); p.y -= .0005; p.z -= .005; return p; }, 3, 22, V(0, .86, -.6)); lens.push(L); }; led(.07, .345, 2.16, 2.2, .26); led(.085, .24, 2.62, 2.45, .15);
    lens.push(new THREE.SphereGeometry(.0135, 16, 10).scale(1, 1, .5).translate(s * .118, .872, -.945));
    /* side fairings: painted shells over a carbon inner */
    const RL = (z, y) => .012 * smooth(.0, .05, (y - .72) - (z + .4) * -.10) - .010 * smooth(.02, .07, -(y - .70) - (z + .3) * .22);
    P(panel([[-.915, .848, .02], [-.70, .850], [-.44, .862], [-.22, .822], [.00, .764], [.145, .700, .006], [-.02, .672], [-.17, .628], [-.30, .600, .02], [-.47, .628], [-.62, .702], [-.80, .792]], s, { off: .006, relief: RL, thick: .022, holes: spec.pattern === 'fox' ? [] : [[[-.345, .700], [-.225, .688], [-.105, .706], [-.19, .737], [-.32, .744]]] }));
    P(panel([[-.500, .598, .02], [-.360, .572], [-.215, .588], [-.085, .628, .005], [-.055, .52], [-.01, .405], [.085, .318], [.265, .262], [.375, .226, .005], [.24, .176], [.02, .152], [-.20, .168], [-.345, .238], [-.445, .370]], s, { off: .003, thick: .022, relief: (z, y) => -.014 * smooth(.0, .035, (y - .30) + (z - .0) * -.35) * smooth(.62, .4, y), holes: [[[-.345, .505], [-.205, .520], [-.165, .440], [-.20, .355], [-.30, .345], [-.37, .42]]] }));
    K(panel([[-.86, .835], [-.44, .850], [-.10, .775], [.07, .70], [-.03, .60], [-.02, .42], [.10, .32], [.32, .235], [.20, .18], [-.20, .18], [-.42, .36], [-.48, .60], [-.66, .72]], s, { off: -.024, thick: .006, L: .05 }));
    for (let i = 0; i < 3; i++) K(blade([[s * (halfW(-.27, .42) - .016), .385 + i * .045, -.262 + i * .012, .15, .010, .30], [s * (halfW(-.27, .42) + .006), .389 + i * .045, -.250 + i * .012, .135, .007, .30]]));
    if (spec.pattern !== 'fox') for (let i = 0; i < 2; i++) K(blade([[s * (halfW(-.2, .71) - .02), .704 + i * .020, -.215, .19, .007, .08], [s * (halfW(-.2, .71) + .007), .706 + i * .020, -.215, .17, .005, .08]]));
    /* belly join, tank, tank side covers, tail */
    P(TANK.strip(s, 0, 1, 8, 44, .10, 1), true); P(TANK.strip(s, 1, 2, 5, 44, .10, 1)); K(TANK.strip(s, 2, 4, 8, 44)); K(TANK.strip(s, 0, 2, 12, 8, 0, .135, .0025)); P(TANK.cap(s, 1), true);
    const T = TAILS[f.tail]; P(T.strip(s, 0, 1, 6, 36, .22, 1), true); P(T.strip(s, 1, 2, 5, 40)); K(T.strip(s, 2, 4, 8, 36)); K(T.cap(s, 1));
    red.push(grid((u, v) => { const p = T.at(.985, lerp(1.05, 1.95, u)); return V(s * (p.x + .002), p.y + (v - .5) * .010 * Math.sin(PI * clamp(u, .1, .9)), p.z + .012); }, 12, 2, V(0, .95, 0)));
    red.push(grid((u, v) => { const p = T.at(lerp(.72, .97, u), 1.98); return V(s * (p.x + .0035), p.y + (v - .5) * .007, p.z); }, 14, 2, V(0, .95, .8)));
    /* winglets */
    const w0 = halfW(-.72, .80) + .010;
    if (f.wing === 0) { K(blade([[s * w0, .838, -.725, .150, .016, .16], [s * (w0 + .060), .826, -.712, .120, .013, .16], [s * (w0 + .105), .806, -.700, .095, .010, .14], [s * (w0 + .112), .760, -.690, .080, .008, .10], [s * (w0 + .108), .716, -.68, .05, .006, .06]])); }
    if (f.wing === 1) { for (let i = 0; i < 2; i++) K(blade([[s * (w0 - .004 - i * .012), .848 - i * .070, -.74 + i * .03, .135, .014, .18], [s * (w0 + .115), .842 - i * .062, -.705 + i * .024, .085, .009, .16]])); P(panel([[-.775, .862], [-.65, .850], [-.615, .800], [-.64, .752], [-.72, .764], [-.765, .81]], s, { w: () => w0 + .118, off: 0, thick: .006, r: .014, L: .05 })); }
    if (f.wing === 2) for (let i = 0; i < 3; i++) K(blade([[s * (w0 - .004 - i * .014), .850 - i * .050, -.77 + i * .055, .100, .013, .10], [s * (w0 + .060 - i * .006), .826 - i * .058, -.735 + i * .06, .062, .009, .10], [s * (w0 + .098 - i * .01), .782 - i * .066, -.690 + i * .065, .012, .004, .08]]));
    if (f.wing === 3) { P(blade([[s * (w0 - .004), .842, -.755, .155, .016, .14], [s * (w0 + .055), .852, -.715, .115, .012, .14], [s * (w0 + .112), .892, -.660, .060, .008, .12], [s * (w0 + .128), .945, -.615, .012, .004, .1]])); K(blade([[s * (w0 - .016), .772, -.70, .110, .012, .14], [s * (w0 + .055), .762, -.670, .075, .009, .12], [s * (w0 + .088), .738, -.640, .014, .004, .1]])); }
    if (f.wing !== 0) K(blade([[s * halfW(.02, .30), .300, -.03, .16, .010, -.05], [s * (halfW(.02, .30) + .035), .292, .0, .11, .007, -.05], [s * (halfW(.02, .30) + .044), .325, .02, .05, .005, 0]])); // ground-effect foot
    /* front guard fins */
    P(panel([[-.88, .505], [-.76, .578], [-.66, .515], [-.625, .395], [-.67, .405], [-.735, .475]], s, { w: (z, y) => .074 + .016 * smooth(.58, .4, y), off: 0, thick: .005, r: .012, L: .04 }));
    B.add(T.strip(s, 2.3, 3.2, 3, 4, .55, .62, .002), 'amber', .2);
  });
  { const fn = o => (u, v) => { const a = lerp(-.95, .95, v), w = (u - .5) * 2, r = RF + .020 + o - Math.abs(w) ** 2.6 * .045; return V(w * .079 * (1 - .35 * Math.max(0, -a - .3)), RF + Math.cos(a) * r, -WB + Math.sin(a) * r); }; P(grid(fn(.004), 14, 30, V(0, RF, -WB)), true); K(grid((u, v) => { const a = lerp(-1.5, .6, v), w = (u - .5) * 2, r = RR + .022 - Math.abs(w) ** 3 * .05; return V(w * .116, RR + Math.cos(a) * r, WB + Math.sin(a) * r); }, 12, 26, V(0, RR, WB))); }
  B.add(rbox(.075, .040, .02, 0, .866, -.975, -.5, 0, 0, .012), 'soot', .9); // ram-air mouth
  B.add(sharp(rbox(.05, .012, .16, 0, .955, -.30, .30, 0, 0, .004), .5), 'black', .4); B.add(sharp(new THREE.CylinderGeometry(.036, .038, .010, 40).rotateX(.03).translate(0, 1.012, -.12), .5), 'anod', .25, .85); for (let i = 0; i < 6; i++) { const a = i / 6 * 2 * PI; B.add(new THREE.CylinderGeometry(.0035, .0035, .004, 6).translate(Math.cos(a) * .029, 1.0185 - Math.sin(a) * .0009, -.12 + Math.sin(a) * .029), 'steel', .2, 1); }
  /* exhaust */
  const can = (s, a, b, r, tip = 'black') => { const n = 9, R = []; const A = V(...a), D = V(...b).sub(A); for (let i = 0; i <= n; i++) { const t = i / n, k = [.62, .92, 1, 1, 1, 1, 1, .98, .92, .84][i]; const c = A.clone().addScaledVector(D, t); R.push([...c.toArray(), r * .82 * k, r * 1.12 * k, 3.2]); } B.add(sharp(loft(R, { seg: 24, sub: 2, cap: false }), .6), 'ti', .22, 1); const e = R[n]; B.add(sharp(loft([[e[0], e[1], e[2], r * .72, r * .98, 3.4], [...V(...b).addScaledVector(D, .06).toArray(), r * .66, r * .90, 3.4]], { seg: 24, sub: 1, cap: false }), .6), tip, .3, .5); B.add(loft([[...V(...b).addScaledVector(D, -.12).toArray(), r * .58, r * .82, 3], [...V(...b).addScaledVector(D, .058).toArray(), r * .60, r * .84, 3]], { seg: 24, sub: 1 }), 'soot', 1); B.add(sharp(rbox(.012, .05, .03, a[0] + D.x * .5 - s * r * .9, a[1] + D.y * .5 + r * .6, a[2] + D.z * .5, 0, 0, 0, .004), .5), 'anod', .3, .8); };
  if (f.pipe === 0) { B.add(tube([[.045, .235, .12], [.09, .25, .24], [.15, .31, .36], [.195, .37, .45]], .026, 14, 24), 'blue', .24, 1); can(1, [.200, .385, .46], [.238, .50, .80], .060); }
  if (f.pipe === 1) { both(s => { B.add(tube([[.04 + s * .01, .235, .12], [s * .06, .30, .26], [s * .10, .52, .36], [s * .088, .74, .50], [s * .062, .825, .66]], .0185, 12, 40), 'blue', .24, 1); can(s, [s * .060, .828, .66], [s * .066, .925, .985], .040, 'anod'); }); }
  if (f.pipe === 2) { can(1, [.055, .235, .13], [.165, .262, .50], .062, 'anod'); can(-1, [.010, .232, .13], [-.155, .262, .50], .050, 'anod'); }
  /* screen */
  const h = [0, .022, -.018][f.screen]; glass.push(grid((u, v) => { const t = lerp(.20, .80, v), a = u * PI, b = NOSE.at(t, 1), z = b.z, top = lerp(.972, 1.175 + h, Math.sin(v * PI / 2) ** 1.05), c = Math.cos(a), k = Math.sin(a) ** .82; return V(-b.x * Math.sign(c) * Math.abs(c) ** .9 * (1 - .10 * k * v), lerp(b.y, top, k), z - .02 + k * (.04 + .06 * v)); }, 40, 26, V(0, .9, -.6)));
  const rimP = []; for (let i = 0; i <= 26; i++) { const a = i / 26 * PI, b = NOSE.at(.80, 1), c = Math.cos(a), k = Math.sin(a) ** .82; rimP.push([-b.x * Math.sign(c) * Math.abs(c) ** .9 * (1 - .10 * k), lerp(b.y, 1.175 + h, k), b.z - .02 + k * .10]); } B.add(tube(rimP, .0032, 6, 60), 'black', .3);
  const strip = a => mergeGeometries(a.map(g => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g; }));
  return { paint: mergeGeometries(paint), carbon: mergeGeometries(carbon), body: B.done(), lens: strip(lens), red: strip(red), glass: strip(glass) };
}

/* ================= liveries ================= */
let CRACK = null, SMALL = false; // phones: half-size sheets
function cracks() { // Worley edges, 2.2 x 1 m
  if (CRACK) return CRACK; const W = 1100, H = 500, N = 13, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), im = g.createImageData(W, H), D = im.data, r = rng(9), gx = W / 48 | 0, gy = H / 48 | 0, px = [], py = [], cs = 48; for (let i = 0; i < (gx + 3) * (gy + 3); i++) { px.push(r()); py.push(r()); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const wx = x + 9 * Math.sin(y * .045 + x * .013) + 4 * Math.sin(y * .13), wy = y + 9 * Math.sin(x * .04 + 2) + 3 * Math.sin(x * .15), cx = Math.floor(wx / cs), cy = Math.floor(wy / cs); let a = 1e9, b = 1e9; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const qx = clamp(cx + i + 1, 0, gx + 2), qy = clamp(cy + j + 1, 0, gy + 2), k = qy * (gx + 3) + qx, dx = (cx + i + px[k]) * cs - wx, dy = (cy + j + py[k]) * cs - wy, d = Math.sqrt(dx * dx + dy * dy); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
    const heat = clamp(.55 + .5 * Math.sin(x * .011 + 1.2) * Math.sin(y * .017 + x * .004) + (y / H - .5) * .7, 0, 1), e = b - a, w = 1.2 + 4.2 * heat, core = smooth(w, w * .25, e), halo = Math.exp(-e / (4 + 9 * heat)) * .55 * heat, k = (y * W + x) * 4; D[k] = 255; D[k + 1] = lerp(40, 205, core * core * heat); D[k + 2] = lerp(4, 80, core * core * core * heat); D[k + 3] = 255 * clamp(core * (.35 + .65 * heat) + halo, 0, 1); }
  g.putImageData(im, 0, 0); return CRACK = c;
}
const css = (h, k = 1) => { const c = new THREE.Color(h).multiplyScalar(k); return '#' + c.getHexString(); };
function livery(spec) {
  const C = spec.col, fin = spec.finish, R0 = { gloss: .30, matte: .55, chrome: .10, pearl: .24 }[fin] ?? .3, M0 = { gloss: .25, matte: .1, chrome: 1, pearl: .45 }[fin] ?? .2, F = '"Arial Narrow","Helvetica Neue",Arial,sans-serif';
  const sheet = (mode, size) => canvasTex(size, size, g => {
    const q = size / UVW; let part = 0, ro = R0, me = M0, pe = fin === 'pearl' ? 1 : 0;
    // K(colour, emission, roughness, metalness, pearl): the same art drawn as colour, glow and surface maps
    const K = (col, e = 0, r = R0, m = M0, p = pe) => mode === 0 ? css(col) : mode === 1 ? css(col, e) : `rgb(${p * 255 | 0},${r * 255 | 0},${m * 255 | 0})`;
    const M = () => part === 2 ? g.setTransform(930.9 * q, 0, 0, 800 * q, 1024 * q, 1792 * q) : part ? g.setTransform(-930.9 * q, 0, 0, -768 * q, 1024 * q, (768 + 1.12 * 768) * q) : g.setTransform(930.9 * q, 0, 0, -768 * q, 1024 * q, 1.12 * 768 * q);
    const path = p => { M(); g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[i], p[i + 1]); };
    const poly = (c, ...p) => { path(p); g.closePath(); g.fillStyle = c; g.fill(); }, line = (c, w, ...p) => { path(p); g.strokeStyle = c; g.lineWidth = w; g.lineJoin = 'miter'; g.stroke(); };
    const curve = (c, w, pts, fill) => { M(); g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 6) g.bezierCurveTo(...pts.slice(i, i + 6)); if (fill) { g.closePath(); g.fillStyle = c; g.fill(); } else { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.stroke(); } };
    const text = (t, z, y, size, c, { rot = 0, w = 900, it = true, font = F, sp = 0, stroke = null } = {}) => { const k = 930.9 * q; if (part === 2) g.setTransform(1, 0, 0, .86, (1024 + z * 930.9) * q, (1792 + y * 800) * q); else g.setTransform(1, 0, 0, .825, (1024 + (part ? -z : z) * 930.9) * q, ((part ? 768 : 0) + (1.12 - y) * 768) * q); g.rotate(part === 1 ? rot : -rot); g.font = `${it ? 'italic ' : ''}${w} ${size * k}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = sp * k + 'px'; if (stroke) { g.lineWidth = size * k * .16; g.lineJoin = 'round'; g.strokeStyle = stroke; g.strokeText(t, 0, 0); } g.fillStyle = c; g.fillText(t, 0, 0); g.letterSpacing = '0px'; };
    const all = fn => { for (part = 0; part < 3; part++) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.rect(0, part * 768 * q, size, (part === 2 ? 512 : 768) * q); g.clip(); fn(part, part === 2); g.restore(); } };
    const cells = (s, fn) => all((p, top) => { const h = s * .866, y0 = top ? -.33 : .1, y1 = top ? .33 : 1.14; let r = 0; for (let y = y1; y > y0; y -= h, r++) for (let z = -1.12 + (r & 1) * s / 2; z < 1.12; z += s) fn(z, y, top, r); });
    const grad = (a, b, e = 0, r = R0, m = M0) => { if (mode) return K(a, e, r, m); return null; };
    const D = 0x08090b, W = 0xf4f6f8, blk = K(D, 0, .32, .1, 0), wht = K(W, 0, .3, 0, 0), acc = K(C.accent, 0, .3, .2, 0), sec = K(C.second), base = K(C.base);
    const glowLine = (...p) => { if (C.glow) line(K(C.glow, 1, .4, 0, 0), .0065, ...p); };
    all((p, top) => { M(); g.fillStyle = base; g.fillRect(-1.2, top ? -.4 : 0, 2.4, 1.3); });
    const PT = {
      stock() { all((p, top) => {
        if (top) { poly(blk, -.4, -.03, .35, -.018, .35, .018, -.4, .03); poly(wht, -.4, -.062, .35, -.034, .35, -.024, -.4, -.040); poly(wht, -.4, .062, .35, .034, .35, .024, -.4, .040); poly(blk, .5, -.2, 1.1, -.016, 1.1, .016, .5, .2); poly(wht, .62, -.085, 1.1, -.03, 1.1, -.022, .62, -.06); poly(wht, .62, .085, 1.1, .03, 1.1, .022, .62, .06); return; }
        poly(blk, -.95, .84, -.62, .70, -.30, .60, -.04, .672, .15, .70, -.12, .725, -.40, .745, -.70, .800); poly(wht, -.80, .823, -.40, .757, -.12, .737, .10, .713, -.12, .756, -.42, .785);
        poly(blk, -.6, .60, -.42, .34, -.18, .14, .5, .14, .5, .23, .12, .30, -.02, .37, -.09, .46, -.3, .36, -.44, .47); poly(wht, -.36, .30, -.16, .205, .30, .218, .36, .228, .10, .262, -.10, .262, -.24, .33); poly(acc, -.33, .262, -.17, .192, .10, .184, -.14, .204, -.27, .262);
        poly(wht, -1.05, .872, -.76, .925, -.42, .945, -.42, .958, -.78, .945, -1.05, .886); poly(blk, .40, .80, .72, .90, 1.1, 1.02, 1.1, 1.05, .74, .935, .40, .845); poly(wht, .44, .855, .76, .950, 1.08, 1.058, 1.08, 1.066, .74, .966, .44, .872);
      }); },
      scales() { const c1 = new THREE.Color(C.base), c2 = new THREE.Color(C.second), c3 = new THREE.Color(spec.shift || C.second), c = new THREE.Color(); all((p, top) => { M(); g.fillStyle = K(C.second); g.fillRect(-1.2, -.4, 2.4, 1.6); }); const s = .046;
        cells(s, (z, y, top, r) => { const k = clamp(top ? .55 + .45 * Math.cos(y * 7) - Math.abs(z) * .25 : (y - .28) * 1.25 + .25 * Math.sin(z * 4.2 + y * 3), 0, 1), j = (Math.sin(z * 311 + y * 173) + 1) / 2; c.copy(c2).lerp(c3, smooth(0, .45, k)).lerp(c1, smooth(.32, .85, k)); M(); const R = s * .60, d = top ? 1 : -1;
          g.beginPath(); g.moveTo(z - R, y - d * R * .8); g.quadraticCurveTo(z - R * .95, y + d * R * .35, z, y + d * R * 1.05); g.quadraticCurveTo(z + R * .95, y + d * R * .35, z + R, y - d * R * .8); g.closePath();
          if (mode === 0) { g.fillStyle = '#' + c.clone().multiplyScalar(.72 + .5 * j).getHexString(); g.fill(); g.lineWidth = .0034; g.strokeStyle = 'rgba(8,2,20,.9)'; g.stroke(); g.beginPath(); g.moveTo(z, y - d * R * .6); g.lineTo(z, y + d * R * .7); g.lineWidth = .0022; g.strokeStyle = 'rgba(235,255,200,.32)'; g.stroke(); }
          else if (mode === 1) { if (j > .90 && k > .25) { g.fillStyle = css(C.glow, .5); g.fill(); } } else { g.fillStyle = K(0, 0, .18 + .22 * j, .75, 1); g.fill(); g.lineWidth = .0034; g.strokeStyle = K(0, 0, .6, .1, 0); g.stroke(); } });
        all((p, top) => { if (top) return; for (const [a, b] of [[.0, 1], [.03, .7]]) curve(K(D, 0, .3, .2, 0), .02 * b, [-.92, .842 - a * .2, -.6, .78, -.35, .70 - a, .14, .705 - a * .4]); glowLine(-.50, .592, -.36, .568, -.215, .584, -.085, .622); }); },
      lava() { all((p, top) => { M(); if (mode === 0) { const n = rng(4 + p); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${i & 1 ? '255,240,230' : '0,0,0'},${n() * .05})`; const s = .01 + n() * .05; g.beginPath(); g.arc(-1.1 + n() * 2.2, (top ? -.32 : .1) + n() * (top ? .64 : 1), s, 0, 7); g.fill(); } }
        if (mode === 2) return; g.save(); if (top) g.drawImage(cracks(), -1.1, -.32, 2.2, .64); else { g.scale(1, -1); g.drawImage(cracks(), -1.1, -1.12, 2.2, 1.0); } g.restore(); }); all((p, top) => { if (!top) { line(K(C.accent, 1.0, .5, 0), .006, -.92, .858, -.76, .915, -.44, .935); line(K(C.accent, .9, .5, 0), .006, .44, .862, .74, .955, 1.05, 1.052); } }); },
      fox() { all((p, top) => { M(); const w = g.createLinearGradient(-1, top ? 0 : .9, .9, top ? .2 : .3), A = K(C.base), Z = K(C.second); w.addColorStop(0, A); w.addColorStop(.40, A); w.addColorStop(.62, mode ? A : css(0x7a3bf0)); w.addColorStop(.80, Z); w.addColorStop(1, Z); g.fillStyle = w; g.fillRect(-1.2, -.4, 2.4, 1.6);
          const n = rng(31); if (!top) { for (let i = 0; i < 30; i++) for (let j = 0; j < 34; j++) { const z = -.52 + i * .026 + (j & 1) * .013, y = .16 + j * .0225, r = .0115 * smooth(.62, .15, y + z * .28); if (r > .0012) { M(); g.fillStyle = K(0x2a0a4a, 0, .3, .1, 0); g.beginPath(); g.ellipse(z, y, r, r * 1.2, 0, 0, 7); g.fill(); } }
            // brush strokes and splatter
            for (let i = 0; i < 26; i++) { const y = .775 + n() * .05, z = -.86 + n() * .15; line(K(C.accent, .15, .35, 0, 0), .002 + n() * .007, z, y, z + .35 + n() * .32, y - .055 - n() * .05); } for (let i = 0; i < 90; i++) { M(); g.fillStyle = K(i % 3 ? W : C.accent, 0, .3, 0, 0); const r = .0015 + n() ** 4 * .013; g.beginPath(); g.ellipse(-.8 + n() * 1.1, .18 + n() * .7, r, r * 1.2, 0, 0, 7); g.fill(); } } });
        const fox = (z, y, s, ro) => { M(); const fl = part === 2 ? 1 : -1; g.translate(z, y); g.rotate(ro); g.scale(s, s * fl * 1.1); const P = (c, ...p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[i], p[i + 1]); g.closePath(); g.fillStyle = c; g.fill(); }, w = K(W, .12, .3, 0, 0), k = K(0x14061f, 0, .3, .1, 0), a = K(C.accent, .5, .3, 0, 0), pk = K(0xff1f7a, .4, .3, 0, 0);
          P(k, -1.12, -1.32, -.42, -.62, 0, -.72, .42, -.62, 1.12, -1.32, 1.14, .02, .62, .78, 0, 1.36, -.62, .78, -1.14, .02); P(w, -.98, -1.06, -.42, -.48, 0, -.58, .42, -.48, .98, -1.06, .98, 0, .52, .68, 0, 1.18, -.52, .68, -.98, 0); P(pk, -.88, -.80, -.52, -.40, -.82, -.18); P(pk, .88, -.80, .52, -.40, .82, -.18);
          P(pk, 0, -.55, .10, -.18, 0, .05, -.10, -.18); for (const q of [-1, 1]) { P(k, q * .16, .22, q * .66, -.10, q * .72, .08, q * .42, .26); P(a, q * .30, .175, q * .60, .0, q * .60, .08, q * .42, .19); P(pk, q * .95, .12, q * .56, .34, q * .82, .32); P(pk, q * .84, .40, q * .46, .48, q * .70, .56); } P(k, -.12, .92, .12, .92, 0, 1.10); };
        all((p, top) => { if (top) { fox(-.10, 0, .088, -PI / 2); poly(K(D, 0, .3, .1, 0), .60, -.03, 1.1, -.01, 1.1, .01, .60, .03); return; } fox(-.02, .885, .072, 0); fox(-.64, .860, .055, 0); text('狐', -.02, .285, .10, K(W, .1, .3, 0, 0), { it: false, font: '"Hiragino Mincho ProN","Hiragino Sans","Yu Mincho",serif', stroke: K(0x14061f, 0, .3, 0, 0) }); glowLine(-.50, .592, -.36, .568, -.215, .584, -.085, .622); line(K(C.second, .9, .3, 0, 0), .006, .44, .862, .74, .955, 1.05, 1.056); }); },
      royal() { const gd = K(C.accent, .10, .28, .35), bk = K(C.second, 0, .22, .35); all((p, top) => {
        if (top) { poly(bk, -.4, -.05, .35, -.022, .35, .022, -.4, .05); line(gd, .004, -.4, -.04, .35, -.014); line(gd, .004, -.4, .04, .35, .014); poly(bk, .42, -.11, 1.1, -.012, 1.1, .012, .42, .11); }
        else { poly(bk, -.95, .85, -.62, .70, -.30, .595, -.02, .665, .15, .70, -.10, .728, -.36, .752, -.66, .808); poly(bk, -.60, .62, -.44, .40, -.20, .14, .5, .14, .5, .24, .10, .315, -.01, .40, -.06, .52, -.10, .64, -.28, .575, -.48, .60); poly(bk, .38, .79, .74, .905, 1.1, 1.035, 1.1, 1.05, .74, .935, .38, .85); poly(gd, -.36, .285, -.17, .188, .30, .20, .37, .226, .08, .240, -.12, .240, -.26, .305); } 
        const fil = (z, y, s, fz, fy, c = gd) => { const L = (...a) => { M(); g.translate(z, y); g.scale(s * fz, s * fy); g.beginPath(); g.moveTo(a[0], a[1]); for (let i = 2; i < a.length; i += 6) g.bezierCurveTo(...a.slice(i, i + 6)); g.strokeStyle = c; g.lineWidth = .075; g.lineCap = 'round'; g.stroke(); }; L(0, 0, .5, .2, .9, .1, 1.1, .5, 1.25, .85, .8, 1.1, .6, .8, .5, .6, .75, .45, .85, .62); L(.35, .1, .5, -.25, .9, -.35, 1.2, -.1, 1.4, .1, 1.2, .3, 1.05, .16); L(1.0, .3, 1.4, .55, 1.8, .35, 2.1, .55, 2.35, .8, 2.0, 1.05, 1.85, .8); L(.9, -.25, 1.4, -.5, 1.9, -.2, 2.3, -.35); M(); g.translate(z, y); g.scale(s * fz, s * fy); g.fillStyle = c; for (const [a, b, r] of [[0, 0, .09], [1.05, .16, .07], [2.3, -.35, .07], [.85, .62, .06], [1.85, .8, .06]]) { g.beginPath(); g.arc(a, b, r, 0, 7); g.fill(); } };
        if (top) { fil(-.30, .055, .05, 1, 1, bk); fil(-.30, -.055, .05, 1, -1, bk); fil(-.02, .03, .045, 1, 1, bk); fil(-.02, -.03, .045, 1, -1, bk); } else { fil(-.60, .715, .060, 1, 1); fil(-.02, .695, .036, -1, 1); fil(-.40, .345, .055, 1, -1); fil(.02, .275, .050, 1, 1); fil(-.86, .892, .040, 1, 1, bk); fil(.52, .875, .036, 1, 1); fil(-.22, .915, .06, 1, -1, bk); } }); },
      hex() { const s = .060; cells(s, (z, y, top, r) => { const j = (Math.sin(z * 157.3 + y * 291.7) * 43758.5) % 1, h = Math.abs(j), k = top ? smooth(.03, .20, Math.abs(y)) * .5 + smooth(.5, 1, z) * .5 : clamp(1.05 - (y - .12) * 1.25 + .28 * Math.sin(z * 3 + 1) + (h - .5) * .5, 0, 1), R = s * .5 * 1.1547 * lerp(.30, .96, smooth(.12, .75, k)); if (k < .14) return; M(); g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * PI / 3 + PI / 6; g.lineTo(z + Math.cos(a) * R * .87, y + Math.sin(a) * R * 1.0); } g.closePath();
          const lit = h > .86 && k > .35; if (lit) { g.fillStyle = K(C.accent, .85, .3, 0, 0); g.fill(); } else { const c = new THREE.Color(C.second).lerp(new THREE.Color(h > .5 ? 0x0a2350 : C.accent), h * .7); if (mode === 1) return; g.fillStyle = mode ? K(0, 0, .12 + h * .16, 1, .6) : '#' + c.getHexString(); g.fill(); if (!mode) { g.lineWidth = .0025; g.strokeStyle = 'rgba(255,255,255,.55)'; g.stroke(); } } }); all((p, top) => { if (!top) { glowLine(-.92, .856, -.76, .912, -.44, .932); glowLine(.44, .862, .74, .955, 1.05, 1.052); } }); },
      slash() { const or = K(C.accent, 0, .3, .1, 0), dk = K(C.second, 0, .5, .2, 0), n = rng(12); all((p, top) => { M(); if (mode === 0) for (let i = 0; i < 700; i++) { g.strokeStyle = `rgba(${i & 1 ? '255,255,255' : '0,0,0'},${.03 + n() * .06})`; g.lineWidth = .0006 + n() * .0012; const z = -1.1 + n() * 2.2, y = (top ? -.33 : .1) + n(); g.beginPath(); g.moveTo(z, y); g.lineTo(z + .1 + n() * .3, y + (n() - .5) * .006); g.stroke(); }
          if (top) { poly(dk, -.40, -.33, -.10, -.33, .22, 0, -.10, .33, -.40, .33, -.08, 0); poly(or, -.06, -.33, -.02, -.33, .30, 0, -.02, .33, -.06, .33, .26, 0); return; }
          for (const [z, w, c] of [[-.52, .055, dk], [-.42, .020, or], [-.30, .13, dk], [-.125, .034, or], [.02, .05, dk], [.105, .014, or], [.50, .10, dk], [.64, .030, or], [.72, .05, dk]]) poly(c, z, .10, z + w, .10, z + w + .56, 1.14, z + .56, 1.14); }); },
      retro() { const cr = K(C.second, 0, .35, 0, 0), au = K(C.accent, 0, .2, .9, 0); all((p, top) => {
          if (top) { poly(cr, -1.1, -.062, 1.1, -.062, 1.1, .062, -1.1, .062); for (const s of [-1, 1]) line(au, .005, -1.1, s * .074, 1.1, s * .074); poly(base, -1.1, -.02, 1.1, -.02, 1.1, .02, -1.1, .02); return; }
          curve(cr, .030, [-.34, .862, -.20, .915, .02, .885, .22, .815]); curve(au, .005, [-.34, .840, -.20, .892, .02, .862, .22, .793]); curve(au, .005, [-.34, .884, -.20, .938, .02, .908, .22, .837]);
          line(cr, .026, -.80, .790, -.44, .800); line(au, .0045, -.80, .770, -.44, .780); line(cr, .020, .60, .930, .86, .930); M(); g.fillStyle = cr; g.beginPath(); g.ellipse(-.60, .905, .058, .068, 0, 0, 7); g.fill(); g.strokeStyle = au; g.lineWidth = .005; g.stroke(); }); },
      stealth() { const c1 = K(0x1d1f25, 0, .42, .5, 0), c2 = K(0x0c0d10, 0, .62, .3, 0); all((p, top) => { if (top) { poly(c1, -.40, -.33, -.05, -.12, .30, -.33); poly(c1, -.40, .33, -.05, .12, .30, .33); return; } poly(c1, -1, .9, -.52, .815, -.32, .60, -.60, .64); poly(c2, -.32, .60, -.02, .655, .02, .52, -.20, .35, -.46, .43); poly(c1, -.20, .35, .06, .385, .02, .145); poly(c1, .42, .82, .98, 1.08, .66, .87); }); },
    }; (PT[spec.pattern] || PT.stock)();
    /* names, numbers, small print */
    all((p, top) => {
      const dark = spec.pattern === 'lava' || spec.pattern === 'royal' || spec.pattern === 'scales', ink = spec.pattern === 'royal' ? K(C.accent, .10, .28, .3) : spec.pattern === 'lava' ? K(0xffd9b8, .35, .5, 0, 0) : wht, word = spec.name.split(' ');
      if (top) return; const st = spec.pattern === 'stock' ? null : spec.pattern === 'royal' || spec.pattern === 'lava' ? null : K(D, 0, .3, .1, 0);
      const pt = spec.pattern, violet = pt === 'stealth' ? K(C.accent, .8, .4, 0, 0) : null, nk = pt === 'hex' ? K(0x0a2350, 0, .3, .2, 0) : pt === 'retro' ? K(C.base, 0, .3, 0, 0) : violet || (pt === 'royal' ? blk : ink), so = st && pt !== 'hex' && pt !== 'retro' && pt !== 'stealth' && pt !== 'slash' ? st : null;
      text(word[0], pt === 'stealth' ? -.40 : -.005, pt === 'stealth' ? .715 : .722, pt === 'retro' ? .036 : .046, pt === 'retro' ? K(C.accent, 0, .2, .9, 0) : violet || ink, { rot: pt === 'stealth' ? .06 : 0, sp: .003, stroke: so });
      if (pt !== 'fox') text(spec.num, pt === 'retro' ? -.60 : -.615, pt === 'retro' ? .902 : pt === 'stealth' ? .845 : .880, pt === 'retro' ? .078 : .066, nk, { rot: .02, stroke: so, it: pt !== 'retro' }); if (pt !== 'retro') text(spec.num, .615, .885, .044, nk, { rot: .42, stroke: so });
      if (pt !== 'retro' && pt !== 'stealth' && pt !== 'slash') { text(word[0], -.285, .140, .034, pt === 'stock' ? wht : ink, { sp: .002, stroke: so }); text('MORO OIL', -.36, .728, .016, ink, { rot: -.05, w: 800 }); }
    });
  }, { srgb: mode < 2 });
  return SMALL ? { map: sheet(0, 1024), em: sheet(1, 512), orm: sheet(2, 512) } : { map: sheet(0, 2048), em: sheet(1, 1024), orm: sheet(2, 1024) };
}

/* ================= materials ================= */
let TWILL = null, TYRE = null, DASH = null;
const dashTex = () => DASH ||= canvasTex(256, 148, (g, w, h) => { g.fillStyle = '#0a0c10'; g.fillRect(0, 0, w, h); for (let i = 0; i < 24; i++) { g.fillStyle = i < 9 ? '#fff' : 'rgba(255,255,255,.22)'; g.fillRect(12 + i * 9.8, 14, 7, 16 + i * .7); } g.fillStyle = '#fff'; g.font = 'italic 900 74px "Arial Narrow",Arial,sans-serif'; g.fillText('N', 22, 116); g.font = 'italic 900 52px "Arial Narrow",Arial,sans-serif'; g.fillText('0', 132, 108); g.font = '700 16px Arial,sans-serif'; g.fillText('MPH', 170, 108); g.fillText('TRACK', 132, 130); });
const twill = () => TWILL ||= canvasTex(64, 64, g => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const u = (x + y) % 4 < 2, k = u ? 34 : 14, gr = u ? g.createLinearGradient(x * 8, 0, x * 8 + 8, 0) : g.createLinearGradient(0, y * 8, 0, y * 8 + 8); gr.addColorStop(0, `rgb(${k * .6 | 0},${k * .62 | 0},${k * .66 | 0})`); gr.addColorStop(.5, `rgb(${k * 1.5 | 0},${k * 1.5 | 0},${k * 1.58 | 0})`); gr.addColorStop(1, `rgb(${k * .6 | 0},${k * .62 | 0},${k * .66 | 0})`); g.fillStyle = gr; g.fillRect(x * 8, y * 8, 8, 8); } }, { repeat: true });
const tyreTex = () => TYRE ||= canvasTex(2048, 512, (g, w, h) => { // u round the wheel, v across the carcass
  g.fillStyle = '#17171a'; g.fillRect(0, 0, w, h); const n = 22; g.lineCap = 'round'; for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const x = (i + (s > 0 ? .5 : 0)) / n * w; g.strokeStyle = '#020203'; g.lineWidth = 11; for (const o of [-w, 0, w]) { g.beginPath(); g.moveTo(x + o, h / 2 + s * 18); g.quadraticCurveTo(x + o + 34, h / 2 + s * 70, x + o + 96, h / 2 + s * 150); g.stroke(); g.lineWidth = 7; g.beginPath(); g.moveTo(x + o + 62, h / 2 + s * 58); g.lineTo(x + o + 100, h / 2 + s * 112); g.stroke(); g.lineWidth = 11; } }
  const r = rng(6); for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(200,200,205,${r() * .035})`; g.fillRect(r() * w, h * .2 + r() * h * .6, 8 + r() * 60, 1); }
  g.fillStyle = '#c9ccd0'; g.font = 'italic 900 22px "Arial Narrow",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (let i = 0; i < 4; i++) for (const s of [0, 1]) { g.save(); g.translate((i + .5) / 4 * w, s ? h - 17 : 17); g.scale(s ? 2.1 : -2.1, s ? 1 : 1); if (!s) g.rotate(0); g.scale(1, s ? 1 : -1); g.fillText(i & 1 ? 'APEX GP' : 'ORBANE', 0, 0); g.restore(); } }, { repeat: true });
function uber(o = {}) { const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...o }); m.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aRM; varying vec2 vRM;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM=aRM;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRM;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vRM.y;'); }; m.customProgramCacheKey = () => 'garU'; return m; }
let SHARED = null;
const shared = () => SHARED ||= { uber: uber({ side: THREE.DoubleSide }), carbon: new THREE.MeshPhysicalMaterial({ map: twill(), roughness: .42, metalness: .35, clearcoat: 1, clearcoatRoughness: .08, side: THREE.DoubleSide }), tyre: new THREE.MeshStandardMaterial({ map: tyreTex(), roughness: .72, metalness: 0 }), red: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, .10, .05), side: THREE.DoubleSide }), lens: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 4.0, 4.6), side: THREE.DoubleSide }) };

function buildBike(spec) {
  const S = shared(), f = form(spec), C = spec.col, root = new THREE.Group(), g = bodywork(spec), T = livery(spec);
  const pal = { rim: C.rim, pin: C.accent, anod: C.anod, caliper: C.accent, spring: C.accent, fork: spec.id === 'vanta' ? 0xe0a238 : spec.finish === 'chrome' ? 0xffc548 : C.glow ? new THREE.Color(C.anod).lerp(new THREE.Color(0xc0c4c8), .25).getHex() : 0xe0a238, cover: spec.id === 'aurum' ? 0xd99a2c : 0x55595f, chain: spec.id === 'aurum' || spec.id === 'vanta' ? 0xd9a441 : new THREE.Color(C.rim).lerp(new THREE.Color(0x888888), .35).getHex(), lens: 0x050608, amber: 0xc85a0c };
  const paint = new THREE.MeshPhysicalMaterial({ map: T.map, emissiveMap: T.em, emissive: 0xffffff, emissiveIntensity: 0, roughnessMap: T.orm, metalnessMap: T.orm, roughness: 1, metalness: 1, clearcoat: spec.finish === 'matte' ? 0 : 1, clearcoatRoughness: .03, side: THREE.DoubleSide, envMapIntensity: { matte: .8, chrome: 1.55 }[spec.finish] ?? 1.1 }), uShift = { value: new THREE.Color(spec.shift ?? 0) }, uP = { value: spec.shift ? 1 : 0 };
  paint.onBeforeCompile = sh => { Object.assign(sh.uniforms, { uShift, uP }); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uShift; uniform float uP;').replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
    { float pk=texture2D(roughnessMap,vRoughnessMapUv).r*uP, nv=abs(dot(normalize(vNormal),normalize(vViewPosition))); float lu=dot(diffuseColor.rgb,vec3(.3,.5,.2)); diffuseColor.rgb=mix(diffuseColor.rgb,uShift*(.35+lu),pk*smoothstep(.12,.85,1.-nv)*.85); }`); }; paint.customProgramCacheKey = () => 'garP';
  const glass = new THREE.MeshPhysicalMaterial({ color: spec.screen, roughness: .04, metalness: 0, transparent: true, opacity: .62, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.5 });
  const dashM = new THREE.MeshBasicMaterial({ map: dashTex(), color: new THREE.Color(spec.dash).multiplyScalar(1.6) });
  const add = (geo, m, p = root, cast = true) => { const o = new THREE.Mesh(geo, m); o.castShadow = cast; o.receiveShadow = m !== glass; p.add(o); return o; };
  add(g.paint, paint); add(g.carbon, S.carbon); add(tinted(g.body, pal), S.uber); add(tinted(mechanics(), pal), S.uber); add(g.lens, S.lens, root, false); add(g.red, S.red, root, false); add(g.glass, glass, root, false).renderOrder = 3;
  add(new THREE.PlaneGeometry(.130, .074).rotateX(-.62 + .0).translate(0, 1.0415, -.5555), dashM, root, false);
  const W = WHEELS[f.wheel] ||= [wheel(RF, .060, false, f.wheel), wheel(RR, .098, true, f.wheel)];
  W.forEach((w, i) => { const q = new THREE.Group(); q.position.set(0, i ? RR : RF, i ? WB : -WB); add(tinted(w.rim, pal, false), S.uber, q); add(w.tyre, S.tyre, q); root.add(q); });
  return { root, spec, tick(t, pulse) { paint.emissiveIntensity = C.glow ? pulse : 0; }, dispose() { for (const t of [T.map, T.em, T.orm]) t.dispose(); paint.dispose(); glass.dispose(); dashM.dispose(); root.traverse(o => { if (o.geometry && !W.some(w => o.geometry === w.tyre)) o.geometry.dispose(); }); } };
}
/* ================= bikes on the realistic body (js/realbike.js) ================= */
const KIT = { // per bike: which body, which parts
  vanta: { body: 'race', wing: 'model', pipe: 'model', cover: 0, tape: 1 }, toxin: { body: 'race', wing: 'double', pipe: 'high', cover: 0, tape: 1, kick: .10 }, ember: { body: 'race', wing: 'model', pipe: 'stub', cover: 1, tape: 1 },
  kitsune: { body: 'race', wing: 'swept', pipe: 'high', cover: 0, tape: 1, kick: .13 }, aurum: { body: 'race', wing: 'model', pipe: 'stub', cover: 0, tape: 0 }, glacier: { body: 'race', wing: 'double', pipe: 'model', cover: 1, tape: 1 },
  ronin: { body: 'naked', wing: '', pipe: 'stub', cover: 0, tape: 1 }, monarch: { body: 'cafe', wing: '', pipe: 'mega', cover: 0, tape: 0, wire: 1 }, spectre: { body: 'stealth', wing: '', pipe: 'none', cover: 1, tape: 1 } };
const mid = (q, k) => (q.a[k] + q.b[k]) / 2, FZ = -.735, RZ = .735, RY = .295;
const isRim = q => q.kind === 'metal' && (q.n === 3020 || q.n === 3348), isTyre = q => q.kind === 'rubber' && q.n === 2432;
const role = q => { // what each piece of the model is
  if (q.bar && q.kind !== 'tex' && q.kind !== 'glass') return 'bar'; if (isRim(q)) return 'rim'; if (isTyre(q)) return 'tyre'; if (q.kind === 'rubber' && q.n === 729) return 'seat'; if (q.kind === 'glass') return q.n > 1000 && q.b[1] > 1.1 ? 'glass' : 'drop'; if (q.kind === 'glow') return 'red'; if (q.kind === 'tex') return [514, 256, 34].includes(q.n) ? 'tex' : 'drop'; // discs and sprockets stay, the maker's badges do not
  const y = mid(q, 1), z = mid(q, 2), nosey = z < -.46 && q.a[1] > .66 && q.a[2] < -.60; if (q.n < 300 && q.b[1] < .26 && z < -.28 && q.kind !== 'rubber') return 'belly';
  if (q.kind === 'paint') return q.n > 100 ? 'paint' : nosey ? 'front' : 'mech';
  if (q.kind === 'carbon') { if (q.n === 1255 || q.n === 1371) return 'belly'; if (q.n === 349 || q.n === 336) return 'front'; if (q.n === 4369) return 'fender'; if (q.n === 275 || q.n === 274) return 'nose'; if (q.n === 216 || q.n === 212) return 'wing'; if (q.n === 1670 || q.n === 157) return 'hump'; return nosey ? 'front' : 'carbon'; }
  if (q.kind === 'metal') { if (q.n === 1572 || q.n === 168) return 'frame'; if (q.n === 470) return 'silencer'; if (z > .15 && z < .62 && y > .58 && y < .88 && q.col[0] > .25) return 'frame'; if (q.b[1] - q.a[1] > .4 && z < -.45 && Math.abs(mid(q, 0)) > .07 && q.b[0] - q.a[0] < .1) return 'fork'; }
  if (q.kind === 'plastic') { if (q.n === 1091) return 'tankside'; if (q.n === 809) return 'tail'; if (q.n === 665) return 'arm'; }
  if (nosey) return 'front'; // everything behind the nose: ducts, lamps, brackets
  return 'mech'; };
const flat = g => { g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals(); return g; };
function sideUV(g) { // livery sheet pressed on from the sides, and from above where a panel faces up
  const p = g.attributes.position, N = g.attributes.normal, n = p.count, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i += 3) { const L = p.getX(i) + p.getX(i + 1) + p.getX(i + 2) < 0, up = (N.getY(i) + N.getY(i + 1) + N.getY(i + 2)) / 3 > .80; for (let j = i; j < i + 3; j++) { const x = p.getX(j), y = p.getY(j), z = p.getZ(j); if (up) { uv[j * 2] = (z + 1.1) / SX; uv[j * 2 + 1] = 1 - (1536 + (clamp(x, -.318, .318) + .32) / .64 * 512) / UVW; } else { uv[j * 2] = L ? (z + 1.1) / SX : (1.1 - z) / SX; uv[j * 2 + 1] = 1 - ((L ? 0 : 768) + clamp(1.12 - y, .002, .998) * 768) / UVW; } } }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', p); o.setAttribute('normal', N); o.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return o; }
const bare = g => { g = g.index ? g.toNonIndexed() : g; const o = new THREE.BufferGeometry(); o.setAttribute('position', g.attributes.position); o.setAttribute('normal', g.attributes.normal); return o; };
const SETS = {}; // shared geometry, by body
async function pieces() { if (SETS.role) return SETS.role; const all = await parts(), R = {}; for (const q of all) (R[role(q)] ||= []).push(q); return SETS.role = R; }
const shareGeo = (key, make) => { const g = SETS['g:' + key] ||= make(); g.userData.shared = true; return g; };
function lamps(R) { const P = []; for (const q of [...(R.front || []), ...(R.mech || [])]) { if (q.kind !== 'plastic' && q.kind !== 'metal') continue; for (let t = 0; t < q.n; t++) { let l = 0; const c = [0, 0, 0]; for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) { l += q.col[t * 9 + j * 3 + k]; c[k] += q.pos[t * 9 + j * 3 + k] / 3; } if (l > 4.8 && c[2] < -.72 && c[1] > .69 && c[1] < .77 && Math.abs(c[0]) < .165) for (let j = 0; j < 9; j++) P.push(q.pos[t * 9 + j] + (j % 3 === 2 ? -.001 : 0)); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); return g; }
const silencer = (B, a, b, r, { key = 'ti', tip = 'black', cone = 0 } = {}) => { const A = V(...a), D = V(...b).sub(A), n = 9, R = [], e = V(...b); for (let i = 0; i <= n; i++) { const t = i / n, k = cone ? lerp(.45, 1.05, t) : [.62, .92, 1, 1, 1, 1, 1, .98, .92, .84][i], c = A.clone().addScaledVector(D, t); R.push([...c.toArray(), r * .92 * k, r * 1.05 * k, 2.6]); }
  B.add(sharp(loft(R, { seg: 28, sub: 2, cap: false }), .6), key, .2, 1); const k = cone ? 1.05 : .84; B.add(sharp(loft([[...b, r * .94 * k, r * 1.07 * k, 2.6], [...e.clone().addScaledVector(D, .05).toArray(), r * .90 * k, r * 1.03 * k, 2.6]], { seg: 28, sub: 1, cap: false }), .6), tip, .25, .8); B.add(loft([[...e.clone().addScaledVector(D, -.15).toArray(), r * .74 * k, r * .84 * k, 2.6], [...e.clone().addScaledVector(D, .045).toArray(), r * .78 * k, r * .88 * k, 2.6]], { seg: 28, sub: 1 }), 'soot', 1); };
const paintOf = (spec, T) => { const uShift = { value: new THREE.Color(spec.shift ?? 0) }, uP = { value: spec.shift ? 1 : 0 }, m = new THREE.MeshPhysicalMaterial({ map: T.map, emissiveMap: T.em, emissive: 0xffffff, emissiveIntensity: 0, roughnessMap: T.orm, metalnessMap: T.orm, roughness: 1, metalness: 1, clearcoat: spec.finish === 'matte' ? 0 : 1, clearcoatRoughness: .03, side: THREE.DoubleSide, envMapIntensity: { matte: .8, chrome: 1.55 }[spec.finish] ?? 1.1 });
  m.onBeforeCompile = sh => { Object.assign(sh.uniforms, { uShift, uP }); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uShift; uniform float uP;').replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
    { float pk=texture2D(roughnessMap,vRoughnessMapUv).r*uP, nv=abs(dot(normalize(vNormal),normalize(vViewPosition))); float lu=dot(diffuseColor.rgb,vec3(.3,.5,.2)); diffuseColor.rgb=mix(diffuseColor.rgb,uShift*(.35+lu),pk*smoothstep(.12,.85,1.-nv)*.85); }`); }; m.customProgramCacheKey = () => 'garP'; return m; };

async function realBike(spec) {
  const R = await pieces(), K = KIT[spec.id], C = spec.col, S = shared(), root = new THREE.Group(), T = livery(spec), paint = paintOf(spec, T), own = [paint], body = K.body, race = body === 'race'; await nap();
  const std = o => { const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...o }); own.push(m); return m; };
  const add = (g, m, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = cast; root.add(o); return o; };
  const warp = K.kick ? v => { const t = Math.max(0, v[2] - .42); v[1] += K.kick * t * t * 2.4 / .5; v[2] += t * .06; } : null, wk = K.kick || 0;
  const get = (r, o = {}) => shareGeo(r + (o.warp ? wk : ''), () => glue(R[r] || [], o));
  const metal = S.rmetal ||= Object.assign(R.mech.find(q => q.kind === 'metal').mat, { side: THREE.DoubleSide }), plastic = S.rplastic ||= R.mech.find(q => q.kind === 'plastic').mat;
  /* running gear, the same on every bike */
  add(shareGeo('mm', () => glue(R.mech.filter(q => q.kind === 'metal'))), metal); add(shareGeo('mp', () => glue(R.mech.filter(q => q.kind !== 'metal'))), plastic); add(get('tyre'), S.rtyre ||= new THREE.MeshStandardMaterial({ color: 0x101011, roughness: .78 })); await nap();
  { const up = body === 'naked' ? .055 : 0, m = [add(shareGeo('barm', () => glue(R.bar.filter(q => q.kind === 'metal'))), metal), add(shareGeo('barp', () => glue(R.bar.filter(q => q.kind !== 'metal').map(q => q.kind === 'paint' ? { ...q, col: q.col.map(() => .02) } : q))), plastic)]; for (const o of m) o.position.y = up; } if (body !== 'cafe') add(get('seat'), plastic);
  add(shareGeo('tex', () => glue(R.tex, { uv: true })), R.tex[0].mat); add(shareGeo('carbon', () => carbonUV(glue(R.carbon, { col: false }))), S.carbon);
  const rim = std({ color: C.rim, roughness: spec.finish === 'chrome' ? .16 : .3, metalness: .62 }), anod = std({ color: C.anod, roughness: .28, metalness: .8 }), frame = std({ color: spec.id === 'monarch' ? 0x9ea3a8 : spec.id === 'ronin' ? C.accent : C.glow || spec.id === 'aurum' ? new THREE.Color(C.anod).lerp(new THREE.Color(0x1a1b1e), .62) : 0x2c2e32, roughness: .36, metalness: .75 });
  if (!K.wire) add(get('rim', { col: false }), rim); add(get('frame', { col: false }), frame); add(get('arm', { col: false }), std({ color: spec.id === 'monarch' ? 0x9ea3a8 : 0x24262a, roughness: .34, metalness: .8 })); add(get('fork', { col: false }), std({ color: spec.id === 'vanta' || spec.finish === 'chrome' || spec.id === 'monarch' ? 0xd9a441 : C.anod, roughness: .22, metalness: .85 }));
  /* panels */
  const B = new Bin(), P = [], lens = []; let glassG = null;
  const RACE = ['paint', 'belly', 'fender', 'nose'];
  if (race) {
    P.push(shareGeo('race' + wk, () => sideUV(glue(RACE.flatMap(r => R[r]), { col: false, warp })))); add(shareGeo('dark' + wk, () => glue([...R.front, ...R.tankside, ...R.tail], { warp })), plastic); add(shareGeo('hump' + wk, () => carbonUV(glue(R.hump, { col: false, warp }))), S.carbon);
    glassG = get('glass', { col: false }); add(get('red', { col: false, warp }), S.red, false); lens.push(shareGeo('lamps', () => lamps(R)));
    if (K.wing) add(shareGeo('wing', () => carbonUV(glue(R.wing, { col: false }))), S.carbon);
  } else BODIES[body]?.({ R, B, P, add, std, S, spec, C, own, lens, paint, setGlass(g) { glassG = g; } });
  await nap();
  /* extra wings */
  const wings = []; both(s => { if (K.wing === 'double') for (let i = 0; i < 2; i++) wings.push(blade([[s * (.205 + i * .012), .605 - i * .085, -.50 + i * .05, .15, .014, .16], [s * (.285 + i * .012), .600 - i * .085, -.475 + i * .05, .11, .010, .16], [s * (.300 + i * .012), .625 - i * .085, -.462 + i * .05, .05, .005, .1]])); if (K.wing === 'swept') wings.push(blade([[s * .20, .600, -.48, .20, .016, .14], [s * .275, .598, -.44, .15, .012, .14], [s * .325, .645, -.38, .08, .008, .12], [s * .338, .715, -.33, .016, .004, .1]])); });
  if (wings.length) add(carbonUV(mergeGeometries(wings.map(bare))), S.carbon);
  /* exhaust */
  if (K.pipe === 'model') add(get('silencer', { col: false }), std({ color: spec.id === 'vanta' ? 0x8f8880 : 0x3a3c40, roughness: .24, metalness: 1 }));
  if (K.pipe === 'high') both(s => { B.add(tube([[s * .05, .23, .26], [s * .13, .30, .36], [s * .150, .52, .40], [s * .125, .70, .50], [s * .100, .78, .60]], .021, 14, 40), 'blue', .22, 1); silencer(B, [s * .098, .785, .60], [s * .098, .90, .93], .046, { tip: 'anod' }); });
  if (K.pipe === 'stub') { silencer(B, [.135, .235, .22], [.215, .300, .56], .064, { tip: 'anod' }); silencer(B, [-.135, .235, .24], [-.20, .285, .52], .050, { tip: 'anod' }); }
  if (K.pipe === 'mega') both(s => { B.add(tube([[s * .10, .22, .05], [s * .16, .225, .25], [s * .185, .25, .40]], .023, 14, 20), 'chrome', .1, 1); silencer(B, [s * .185, .25, .38], [s * .215, .345, .98], .050, { key: 'chrome', tip: 'chrome', cone: 1 }); });
  /* wheels: tape line, aero cover, or wire spokes */
  for (const [z, hw, rear] of [[FZ, .050, 0], [RZ, .090, 1]]) {
    if (K.tape) both(s => { const g = lathe([[.2145, s * (hw * .92)], [.2215, s * (hw * .93)], [.2225, s * (hw * .90)]], 72, 0, RY, z); (C.glow ? lens : null)?.push && spec.id === 'spectre' ? P.neon = [...(P.neon || []), bare(g)] : B.add(g, 'pin', .35, .1); });
    if (K.cover && rear) both(s => { B.add(lathe([[.040, s * (hw * .95)], [.10, s * (hw * 1.02)], [.17, s * (hw * .98)], [.209, s * (hw * .84)]], 72, 0, RY, z), 'cover', .34, .55); for (let i = 0; i < 5; i++) { const a = i / 5 * 2 * PI; B.add(sharp(rbox(.004, .115, .012, s * hw * 1.0, 0, 0, 0, 0, 0, .002).translate(0, .125, 0).applyMatrix4(new THREE.Matrix4().makeRotationX(a)).translate(0, RY, z), .5), 'pin', .3, .2); } });
    if (K.wire) { B.add(sharp(lathe([[.226, -hw * .80], [.214, -hw * .78], [.206, -hw * .5], [.200, 0], [.206, hw * .5], [.214, hw * .78], [.226, hw * .80]], 72, 0, RY, z), .5), 'rim', .16, .95); B.add(sharp(lathe([[.012, -hw * .8], [.034, -hw * .8], [.036, -hw * .55], [.024, -hw * .4], [.024, hw * .4], [.036, hw * .55], [.034, hw * .8], [.012, hw * .8]], 36, 0, RY, z), .5), 'chrome', .15, 1); for (let i = 0; i < 40; i++) { const s = i & 1 ? 1 : -1, a = i / 40 * 2 * PI, b = a + (i & 2 ? .42 : -.42); B.add(rod([s * hw * .52, RY + Math.cos(a) * .034, z + Math.sin(a) * .034], [s * hw * .12, RY + Math.cos(b) * .204, z + Math.sin(b) * .204], .0019, .0019, 5), 'chrome', .15, 1); } } }
  /* put it together */
  const pal = { rim: C.rim, pin: C.accent, anod: C.anod, cover: spec.id === 'glacier' ? 0xe8f0f5 : 0x141518, chrome: 0xd4d7da, lens: 0x050608, amber: 0xc85a0c, leather: 0x9a5426, tan: 0x6d3614, cream: 0xf3ead2, brass: 0xc99a4b };
  if (P.length) add(P.length > 1 ? mergeGeometries(P) : P[0], paint); if (B.g.length) add(tinted(B.done(), pal), S.uber);
  if (P.neon) { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(C.glow || C.accent).multiplyScalar(2.6), side: THREE.DoubleSide }); own.push(m); add(mergeGeometries(P.neon), m, false); }
  for (const g of lens) add(g, S.lens, false);
  if (glassG) { const m = new THREE.MeshPhysicalMaterial({ color: spec.screen, roughness: .04, transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.5 }); own.push(m); const o = add(glassG, m, false); o.renderOrder = 3; }
  return { root, spec, tick(t, pulse) { paint.emissiveIntensity = C.glow ? pulse : 0; }, dispose() { for (const t of [T.map, T.em, T.orm]) t.dispose(); for (const m of own) m.dispose(); root.traverse(o => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); }); } };
}
/* bodies of our own on the same frame */
const FACET = pts => (...T) => { const p = new Float32Array(T.length * 18); let i = 0; for (const s of [1, -1]) for (const t of T) for (const k of s > 0 ? t : [t[0], t[2], t[1]]) { const q = pts[k]; p[i++] = q[0] * s; p[i++] = q[1]; p[i++] = q[2]; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.computeVertexNormals(); return g; };
const BODIES = {
  naked({ R, B, P, add, S, C, lens, setGlass, spec }) {
    P.push(shareGeo('naked', () => { const L = [sideUV(glue([...R.paint.filter(q => q.n > 300 && q.n < 1000), ...R.fender], { col: false }))], w = (z, y) => .150 + .062 * smooth(-.52, -.18, z) + .02 * smooth(.92, .74, y);
      both(s => { L.push(sideUV(bare(panel([[-.545, .800, .01], [-.40, .905], [-.235, .885], [-.115, .790, .01], [-.215, .690], [-.365, .610, .01], [-.415, .700]], s, { w, off: 0, thick: .016, r: .016, relief: (z, y) => -.014 * smooth(.0, .05, .80 - y + (z + .3) * .3) })))); L.push(sideUV(bare(panel([[-.36, .235, .01], [-.14, .262], [.10, .215], [.30, .200, .01], [.20, .135], [-.22, .125], [-.34, .165]], s, { w: (z, y) => .10 + .06 * smooth(.12, .24, y), off: 0, thick: .012, r: .014 })))); });
      // lamp housing: a small folded mask between the fork legs
      const Q = [[0, .955, -.560], [.070, .950, -.555], [.118, .900, -.540], [.128, .845, -.545], [.080, .770, -.585], [0, .752, -.600], [0, .925, -.655], [.050, .915, -.655], [.096, .872, -.640], [.092, .842, -.645], [.050, .800, -.665], [0, .790, -.672], [0, .868, -.690], [.085, .862, -.655]];
      L.push(sideUV(FACET(Q)([0, 6, 7], [0, 7, 1], [1, 7, 8], [1, 8, 2], [2, 8, 9], [2, 9, 3], [3, 9, 10], [3, 10, 4], [4, 10, 11], [4, 11, 5], [6, 12, 7], [7, 12, 8], [10, 12, 11]))); return mergeGeometries(L.map(g => g)); }));
    const Q2 = { a: [0, .868, -.6905], b: [.096, .872, -.6405], c: [.092, .842, -.6455], d: [.050, .802, -.6655], e: [0, .820, -.6815] }; lens.push(FACET(Q2)(['a', 'b', 'c'], ['a', 'c', 'e'])); B.add(FACET(Q2)(['e', 'c', 'd']), 'lens', .06, 0);
    add(shareGeo('nakedDark', () => glue([...R.tankside, ...R.tail])), S.rplastic); add(shareGeo('hump0', () => carbonUV(glue(R.hump, { col: false }))), S.carbon); add(shareGeo('red0', () => glue(R.red, { col: false })), S.red, false);
    both(s => { B.add(rod([s * .10, .87, -.50], [s * .10, .87, -.56], .010), 'dark', .4, .7); B.add(tube([[s * .06, .74, -.52], [s * .13, .68, -.44], [s * .15, .60, -.36]], .006, 8), 'wire', .5, .1); B.add(rod([s * .215, .52, -.21], [s * .262, .52, -.21], .020, .017), 'anod', .3, .8); });
    B.add(sharp(rbox(.135, .070, .018, 0, 1.055, -.525, -.6, 0, 0, .008), .5), 'black', .35, .2); B.add(rbox(.118, .054, .003, 0, 1.0605, -.5165, -.6, 0, 0, .001), C.accent, .4, 0); B.add(rod([0, .95, -.50], [0, 1.04, -.53], .009), 'dark', .4, .6);
    const p = V(), g = grid((u, v) => { const a = (u - .5) * 1.9, r = lerp(.080, .105, v); return V(Math.sin(a) * r, lerp(.955, 1.075, v), -.575 - (Math.cos(a) - .55) * .10 + v * .055); }, 18, 8, V(0, 1, -.5)); setGlass(g);
  },
  cafe({ R, B, P, add, S, own, setGlass }) {
    P.push(shareGeo('cafe', () => { const L = [sideUV(glue([...R.paint.filter(q => q.n > 300 && q.n < 1000 && q.b[2] < .4), ...R.tankside, ...R.fender], { col: false, warp: v => { if (v[2] > .20) v[1] = Math.min(v[1], .845); } }))];
      L.push(sideUV(bare(sharp(loft([[0, .872, -.795, .098, .098, 2.1], [0, .882, -.750, .124, .120, 2.1], [0, .898, -.660, .150, .140, 2.2], [0, .908, -.560, .166, .146, 2.3], [0, .912, -.470, .172, .140, 2.4]], { seg: 40, sub: 5, cap: false }), .6))));
      L.push(sideUV(bare(sharp(loft([[0, .905, .600, .098, .040, 2.6], [0, .925, .650, .104, .060, 2.4], [0, .930, .720, .098, .058, 2.3], [0, .925, .790, .076, .046, 2.2], [0, .915, .835, .040, .026, 2.1]], { seg: 32, sub: 5 }), .7)))); return mergeGeometries(L); }));
    // round lamp in a polished ring
    B.add(sharp(new THREE.LatheGeometry([[.088, -.010], [.101, -.006], [.104, .006], [.100, .016], [.090, .018]].map(p => new THREE.Vector2(...p)), 56), .5).rotateX(-PI / 2).translate(0, .872, -.795), 'chrome', .08, 1);
    { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.15, 1.08, .92) }); own.push(m); add(bare(new THREE.SphereGeometry(.092, 36, 10, 0, 2 * PI, 0, .62).scale(1, .55, 1).rotateX(-PI / 2).scale(1.62, 1.62, 1).translate(0, .872, -.757)), m, false); B.add(new THREE.TorusGeometry(.030, .0022, 6, 32).translate(0, .872, -.8125), 'chrome', .1, 1); } B.add(new THREE.TorusGeometry(.050, .003, 6, 40).translate(0, .872, -.812), 'chrome', .1, 1); B.add(rbox(.176, .004, .004, 0, .872, -.809, 0, 0, 0, .001), 'black', .4);
    // tan leather seat with stitched ribs, bum stop, little round tail lamp
    B.add(loft([[0, .826, .185, .070, .024, 2.8], [0, .842, .27, .108, .030, 3], [0, .858, .40, .122, .034, 3], [0, .880, .53, .118, .036, 3], [0, .910, .600, .106, .038, 3], [0, .942, .640, .090, .030, 2.8]], { seg: 32, sub: 6 }), 'leather', .58, 0); for (let i = 0; i < 9; i++) { const z = .26 + i * .037, y = .874 + (z - .26) * .135; B.add(tube([[-.108, y - .017, z], [-.05, y + .0015, z], [0, y + .003, z], [.05, y + .0015, z], [.108, y - .017, z]], .0030, 6), 'tan', .6); }
    B.add(sharp(new THREE.CylinderGeometry(.034, .034, .018, 32).rotateX(PI / 2).translate(0, .915, .842), .5), 'chrome', .1, 1); add(bare(new THREE.CircleGeometry(.028, 28).translate(0, .915, .8525)), S.red, false);
    // leather strap over the tank, filler cap, twin clocks, brass
    { const P1 = [], y = z => z < -.02 ? 1.026 - (z + .02) ** 2 * 1.1 : 1.026 - (z + .02) ** 2 * 2.6; for (let i = 0; i <= 14; i++) { const z = lerp(-.30, .16, i / 14); P1.push([z, y(z)]); } B.add(grid((u, v) => { const i = v * 14, k = Math.min(13, i | 0), t = i - k; return V((u - .5) * .042, lerp(P1[k][1], P1[k + 1][1], t) - Math.abs(u - .5) * .004, lerp(P1[k][0], P1[k + 1][0], t)); }, 4, 28, V(0, .5, -.05)), 'leather', .55, 0); B.add(rbox(.054, .006, .030, 0, 1.031, .03, .12, 0, 0, .002), 'brass', .2, 1); }
    both(s => { B.add(sharp(new THREE.CylinderGeometry(.044, .040, .040, 40), .5).rotateX(.75).translate(s * .052, 1.040, -.500), 'chrome', .1, 1); B.add(new THREE.CylinderGeometry(.038, .038, .002, 40).rotateX(.75).translate(s * .052, 1.0550, -.4860), 'cream', .4, 0); B.add(rbox(.003, .003, .030, 0, 0, -.010, 0, 0, 0, .001).rotateY(s * .8).rotateX(.75).translate(s * .052, 1.0565, -.4845), 0xb01212, .4); });
    const g = grid((u, v) => { const a = (u - .5) * PI * .98, r = lerp(.142, .105, v * v), z0 = lerp(-.66, -.52, v); return V(Math.sin(a) * r, lerp(1.018, 1.135, Math.sin(v * PI / 2)) - (1 - Math.cos(a)) * .035, z0 + (1 - Math.cos(a)) * .11); }, 28, 12, V(0, 1, -.5)); setGlass(g);
  },
  stealth({ R, B, P, add, S, lens, setGlass }) {
    const Q = { N0: [0, .748, -.905], N1: [0, .880, -.790], N2: [0, .985, -.655], C1: [.088, .845, -.805], C2: [.165, .965, -.62], C3: [.190, 1.000, -.455], S1: [.158, .768, -.800], S2: [.262, .815, -.52], S3: [.228, .792, -.20], S4: [.216, .742, .07], L1: [.095, .690, -.835], L2: [.222, .640, -.60], L3: [.288, .600, -.32], L4: [.236, .655, -.02], B1: [.190, .430, -.46], B2: [.275, .350, -.20], B3: [.236, .385, .06], K1: [.120, .165, -.36], K2: [.170, .145, .02], K3: [.120, .215, .36], V1: [.250, .52, .02],
      T0: [0, .960, -.37], T1: [.120, .935, -.37], T2: [.200, .845, -.32], T3: [0, 1.030, -.14], T4: [.125, 1.000, -.15], T5: [.208, .880, -.08], T6: [0, .965, .10], T7: [.090, .940, .10], T8: [.150, .825, .11], T9: [0, .862, .23], T10: [.062, .845, .23], T11: [.095, .775, .21], T12: [.214, .752, -.24], T13: [.186, .735, .06],
      U0: [0, .880, .43], U1: [.105, .872, .42], U2: [.158, .815, .42], U3: [.090, .770, .44], U4: [0, .985, .66], U5: [.085, .965, .66], U6: [.128, .905, .64], U7: [.060, .865, .66], U8: [0, 1.085, 1.02], U9: [.050, 1.075, .98], U10: [.012, 1.050, .99] };
    const F = FACET(Q); P.push(shareGeo('stealth', () => mergeGeometries([sideUV(glue(R.fender, { col: false })), sideUV(F(['N0', 'N1', 'C1'], ['N1', 'N2', 'C2'], ['N1', 'C2', 'C1'], ['N2', 'C3', 'C2'], ['N0', 'C1', 'S1'], ['C1', 'C2', 'S2'], ['C1', 'S2', 'S1'], ['C2', 'C3', 'S2'], ['C3', 'S3', 'S2'], ['S1', 'S2', 'L2'], ['S1', 'L2', 'L1'], ['S2', 'S3', 'L3'], ['S2', 'L3', 'L2'], ['S3', 'S4', 'L4'], ['S3', 'L4', 'L3'], ['L2', 'L3', 'B1'], ['L3', 'B2', 'B1'], ['L3', 'L4', 'V1'], ['L3', 'V1', 'B2'], ['V1', 'B3', 'B2'], ['B1', 'B2', 'K1'], ['B2', 'K2', 'K1'], ['B2', 'B3', 'K2'], ['B3', 'K3', 'K2'],
      ['T0', 'T1', 'T4'], ['T0', 'T4', 'T3'], ['T1', 'T2', 'T5'], ['T1', 'T5', 'T4'], ['T3', 'T4', 'T7'], ['T3', 'T7', 'T6'], ['T4', 'T5', 'T8'], ['T4', 'T8', 'T7'], ['T6', 'T7', 'T10'], ['T6', 'T10', 'T9'], ['T7', 'T8', 'T11'], ['T7', 'T11', 'T10'], ['T2', 'T12', 'T5'], ['T12', 'T13', 'T5'], ['T5', 'T13', 'T8'],
      ['U0', 'U1', 'U5'], ['U0', 'U5', 'U4'], ['U1', 'U2', 'U6'], ['U1', 'U6', 'U5'], ['U2', 'U3', 'U7'], ['U2', 'U7', 'U6'], ['U4', 'U5', 'U9'], ['U4', 'U9', 'U8'], ['U5', 'U6', 'U9'], ['U6', 'U7', 'U10'], ['U6', 'U10', 'U9'], ['U9', 'U10', 'U8']))])));
    B.add(F(['N0', 'S1', 'L1']), 'black', .5, .2); add(shareGeo('stealthDark', () => glue(R.tankside.concat(R.tail), { warp: v => { v[0] *= .90; if (v[2] < .3) v[1] -= .012; else v[1] -= .03; } })), S.rplastic);
    const line = (r, ...k) => both(s => (P.neon ||= []).push(bare(mergeGeometries(k.slice(1).map((e, i) => { const a = Q[k[i]], b = Q[e], o = .003; return rod([s * (a[0] + o), a[1], a[2]], [s * (b[0] + o), b[1], b[2]], r, r, 6); }))))); line(.0024, 'S1', 'S2', 'S3', 'S4'); line(.0020, 'K1', 'K2', 'K3'); line(.0018, 'C1', 'C2', 'C3'); line(.0018, 'T2', 'T5', 'T8'); line(.0024, 'U2', 'U6', 'U9');
    both(s => { lens.push(bare(rod([s * .045, .738, -.892], [s * .150, .764, -.810], .0046, .0042, 6)), bare(rod([s * .094, .708, -.846], [s * .176, .722, -.740], .0028, .0026, 6))); });
    add(FACET({ a: [0, 1.074, 1.018], b: [.046, 1.064, .985], c: [.012, 1.054, .995] })(['a', 'b', 'c']), S.red, false); { const q = []; both(s => q.push(bare(rod([s * .012, 1.070, 1.012], [s * .118, .930, .720], .0035, .0035, 6)))); add(mergeGeometries(q), S.red, false); }
    both(s => { B.add(sharp(blade([[s * .235, .735, -.70, .16, .012, .12], [s * .330, .700, -.62, .10, .008, .12], [s * .352, .620, -.575, .05, .004, .1]]), .3), 'black', .35, .4); B.add(sharp(blade([[s * .205, .28, -.12, .20, .010, 0], [s * .275, .262, -.05, .10, .006, 0], [s * .285, .300, -.02, .03, .003, 0]]), .3), 'black', .35, .4); });
    setGlass(FACET({ a: [0, .992, -.655], b: [.163, .968, -.618], c: [.186, 1.004, -.455], d: [.112, 1.105, -.400], e: [0, 1.135, -.430] })(['a', 'b', 'd'], ['a', 'd', 'e'], ['b', 'c', 'd']));
  },
};
// imported model: spec.model = 'path.glb'. Parts are recognised by material name (paint, carbon, glass, glow); anything else keeps its own look.
async function importBike(spec) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'); const G = await new GLTFLoader().register(p => { p.textureLoader = new THREE.TextureLoader(); return { name: 'img' }; }).loadAsync(new URL('../' + spec.model, import.meta.url).href), root = new THREE.Group(), m = G.scene; m.rotation.y = spec.modelYaw || 0; root.add(m); root.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(m), s = b.getSize(V()); if (s.z < 1.7 || s.z > 2.4 || Math.abs(b.min.y) > .05) { const k = 2.05 / s.z, c = b.getCenter(V()); m.scale.multiplyScalar(k); m.position.multiplyScalar(k).sub(V(c.x * k, b.min.y * k, c.z * k)); root.updateMatrixWorld(true); }
  const own = [], vc = { vertexColors: true }, L = { paint: new THREE.MeshPhysicalMaterial({ ...vc, roughness: .32, metalness: .15, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: 1.1 }), glass: new THREE.MeshPhysicalMaterial({ color: spec.screen, roughness: .04, transparent: true, opacity: .5, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.5 }), glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, .10, .05) }) }; own.push(...Object.values(L));
  const list = []; m.traverse(o => { if (o.isMesh) list.push(o); });
  for (const o of list) { await nap(); const k = o.material.name; let g = o.geometry;
    if (k === 'carbon') { const f = n => { const q = g.attributes[n], a = new Float32Array(q.count * 3); for (let i = 0; i < q.count; i++) { a[i * 3] = q.getX(i); a[i * 3 + 1] = q.getY(i); a[i * 3 + 2] = q.getZ(i); } return new THREE.BufferAttribute(a, 3); }; const h = new THREE.BufferGeometry(); h.setAttribute('position', f('position')); h.setAttribute('normal', f('normal')); h.setIndex(g.index); h.applyMatrix4(o.matrixWorld); g = carbonUV(h); }
    const q = new THREE.Mesh(g, k === 'carbon' ? shared().carbon : L[k] || o.material); if (k !== 'carbon') q.applyMatrix4(o.matrixWorld); if (!L[k] && k !== 'carbon') { own.push(o.material); if (o.material.map) o.material.map.anisotropy = 8; } q.castShadow = q.receiveShadow = k !== 'glass'; if (k === 'glass') q.renderOrder = 3; root.add(q); }
  // light the headlights: the pale parts low in the nose
  const hp = [], c = V(), a = V(); for (const o of list) { const p = o.geometry.attributes.position, k = o.geometry.attributes.color, I = o.geometry.index; if (!k || (o.material.name !== 'plastic' && o.material.name !== 'metal')) continue; for (let i = 0, n = I ? I.count : p.count; i < n; i += 3) { const t = [0, 1, 2].map(j => I ? I.getX(i + j) : i + j); c.set(0, 0, 0); let l = 0; const P = t.map(j => { const v = V().fromBufferAttribute(p, j).applyMatrix4(o.matrixWorld); c.addScaledVector(v, 1 / 3); l += k.getX(j) + k.getY(j) + k.getZ(j); return v; }); if (l > 4.8 && c.z < -.72 && c.y > .69 && c.y < .77 && Math.abs(c.x) < .165) { a.subVectors(P[1], P[0]).cross(V().subVectors(P[2], P[0])).normalize(); for (const v of P) v.addScaledVector(a, .0008).toArray(hp, hp.length); } } }
  if (hp.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); root.add(new THREE.Mesh(g, shared().lens)); }
  root.remove(m); return { root, spec, tick() {}, dispose() { root.traverse(o => o.geometry?.dispose()); for (const q of own) { q.map?.dispose(); q.dispose(); } } };
}

/* ================= workshop ================= */
const HEX = []; for (let r = -1; r <= 1; r++) for (let c = -3; c <= 3; c++) HEX.push([c * 1.04 + (r & 1 ? .52 : 0), r * .9]);
function hexLights(w, mat) { // honeycomb of LED tubes under the ceiling
  const a = [], seen = new Set(), R = .60; for (const [x, z] of HEX) for (let i = 0; i < 6; i++) { const p = k => [x + Math.sin(k * PI / 3) * R, z + Math.cos(k * PI / 3) * R], [x0, z0] = p(i), [x1, z1] = p(i + 1), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, key = Math.round(mx * 20) + ',' + Math.round(mz * 20); if (seen.has(key)) continue; seen.add(key); const g = new THREE.BoxGeometry(Math.hypot(x1 - x0, z1 - z0) * .93, .03, w); g.rotateY(-Math.atan2(z1 - z0, x1 - x0)); g.translate(mx, 3.45, mz); a.push(g); } return new THREE.Mesh(mergeGeometries(a), mat);
}
function environment(renderer) { // what the bodywork mirrors: the honeycomb, two long softboxes, coloured kickers
  const s = new THREE.Scene(), box = (w, h, d, x, y, z, r, g, b) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide })); m.position.set(x, y, z); s.add(m); return m; };
  box(13, 4.6, 10, 0, 2, 0, .058, .061, .070); box(13, .02, 10, 0, -.2, 0, .060, .058, .058); for (const [x, w, k] of [[-2.1, .34, 6.5], [0, .16, 9], [2.1, .34, 7.5]]) box(w, .05, 7.4, x, 3.0, 0, k, k * 1.03, k * 1.08); for (const z of [-3.2, 3.2]) box(5.5, .05, .10, 0, 3.05, z, 5, 5.2, 5.5);
  box(.10, .34, 6.5, 4.4, 1.9, .3, 5.5, 5.2, 4.8); box(.10, .34, 6.5, -4.4, 1.6, .3, 3.6, 4.2, 5.2); box(4.5, .22, .1, 0, 1.0, 4.6, 2.6, 2.6, 2.7); box(5, .16, .1, .5, 2.5, -4.4, 3.2, 3.2, 3.4); box(.1, 2.6, .16, -4.2, 1.2, -3.4, 4, 4, 4.3); box(.1, 2.6, .16, 4.2, 1.2, -3.4, 4, 4, 4.3); box(.1, 2.2, .14, 3.8, 1.1, 4.0, 4, 3.8, 3.6);
  const p = new THREE.PMREMGenerator(renderer), rt = p.fromScene(s, 0, .1, 40); p.dispose(); s.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); return rt.texture;
}
function workshop(scene) {
  const B = new Bin(), bx = (w, h, d, x, y, z, k, r = .6, m = 0, ry = 0) => B.add(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z), k, r, m), ZB = -3.6;
  /* structure: side walls, ceiling, beams, skirting */
  bx(.2, 4.4, 9, -5.8, 2.0, 0, 0x2b2d31, .9); bx(.2, 4.4, 9, 5.8, 2.0, 0, 0x2b2d31, .9); bx(12, .2, 9, 0, 4.1, 0, 0x121316, .95); for (const x of [-3.9, 0, 3.9]) { bx(.16, .30, 9, x, 3.86, 0, 0x1b1c20, .5, .6); } for (const x of [-5.55, -1.98, 5.55]) { bx(.22, 4.2, .26, x, 2.0, ZB + .13, 0x24262a, .5, .6); bx(.34, .03, .30, x, .02, ZB + .15, 0x24262a, .5, .6); }
  const duct = new THREE.CylinderGeometry(.21, .21, 11, 28).rotateZ(PI / 2).translate(0, 3.62, ZB + .55); B.add(duct, 0x83888d, .3, .85); for (let x = -5; x < 5.2; x += 1.25) B.add(new THREE.CylinderGeometry(.228, .228, .05, 28).rotateZ(PI / 2).translate(x, 3.62, ZB + .55), 0x6d7277, .35, .85);
  /* bench and tool chest */
  bx(3.0, .07, .70, 3.35, .92, ZB + .42, 0x6e4a2a, .55); bx(3.0, .10, .66, 3.35, .82, ZB + .42, 0x1b1c1f, .5, .5); for (const x of [1.92, 4.78]) for (const z of [.14, .70]) bx(.07, .80, .07, x, .40, ZB + z, 0x1b1c1f, .5, .5); bx(2.86, .04, .58, 3.35, .25, ZB + .42, 0x24262a, .5, .4);
  for (let c = 0; c < 2; c++) { const x = 2.35 + c * .98; bx(.92, .52, .56, x, .54, ZB + .40, 0x8c0f14, .32, .35); for (let i = 0; i < 4; i++) { bx(.86, .108, .02, x, .345 + i * .125, ZB + .69, 0xb0141a, .28, .35); bx(.60, .014, .022, x, .385 + i * .125, ZB + .705, 0xc9ccd0, .25, 1); } }
  const chest = (x, z, ry) => { const g = new THREE.Group(); }; bx(.62, .92, .50, -4.75, .52, ZB + .45, 0x15161a, .35, .4); for (let i = 0; i < 6; i++) { bx(.57, .125, .02, -4.75, .16 + i * .145, ZB + .71, 0x202227, .3, .5); bx(.42, .014, .024, -4.75, .205 + i * .145, ZB + .725, 0xb0141a, .3, .4); }
  /* small things on the bench */
  bx(.34, .20, .20, 4.35, 1.055, ZB + .42, 0x2456a8, .4, .2); bx(.30, .02, .16, 4.35, 1.165, ZB + .42, 0x15161a, .5); B.add(new THREE.CylinderGeometry(.05, .05, .20, 20).translate(2.15, 1.055, ZB + .36), 0xd8a017, .35, .1); B.add(new THREE.CylinderGeometry(.045, .045, .16, 20).translate(2.30, 1.035, ZB + .42), 0xb0141a, .35, .1); B.add(new THREE.CylinderGeometry(.05, .05, .22, 20).translate(2.45, 1.065, ZB + .34), 0xd9dcdf, .3, .1); bx(.10, .13, .22, 3.35, 1.02, ZB + .50, 0x3e6f9e, .4, .5); bx(.20, .05, .10, 3.35, 1.10, ZB + .50, 0x3e6f9e, .4, .5); B.add(new THREE.CylinderGeometry(.012, .012, .26, 10).rotateZ(PI / 2).translate(3.35, 1.02, ZB + .64), 0xc9ccd0, .2, 1);
  B.add(new THREE.SphereGeometry(.125, 28, 18).scale(.95, 1, 1.15).translate(3.85, 1.075, ZB + .42), 0xeceef0, .12, .1); B.add(new THREE.SphereGeometry(.127, 24, 12, PI * .25, PI * .5, PI * .36, PI * .24).scale(.95, 1, 1.15).translate(3.85, 1.075, ZB + .425), 0x101114, .05, .8);
  /* tool board */
  bx(2.7, 1.15, .04, 3.35, 1.85, ZB + .05, 0x17181b, .7); bx(2.78, .04, .06, 3.35, 2.44, ZB + .06, 0x8a8e92, .3, .9); bx(2.78, .04, .06, 3.35, 1.26, ZB + .06, 0x8a8e92, .3, .9); const st = 0xb9bdc1, zt = ZB + .09;
  for (let i = 0; i < 9; i++) { const x = 2.18 + i * .105, L = .42 - i * .032; bx(.020 + .001 * i, L, .012, x, 2.32 - L / 2, zt, st, .25, 1); B.add(new THREE.TorusGeometry(.024 - i * .0012, .008, 8, 16).translate(x, 2.32 - L - .012, zt), st, .25, 1); B.add(new THREE.TorusGeometry(.022, .008, 8, 16, PI * 1.4).translate(x, 2.335, zt), st, .25, 1); }
  for (let i = 0; i < 6; i++) { const x = 3.28 + i * .115; bx(.010, .20, .010, x, 2.08, zt, st, .2, 1); B.add(new THREE.CylinderGeometry(.018, .015, .12, 12).translate(x, 2.24, zt), [0xb0141a, 0xd8a017, 0x1b5fb0][i % 3], .35); } for (let i = 0; i < 3; i++) { const x = 4.12 + i * .20; bx(.024, .30, .024, x, 2.05, zt, i & 1 ? 0x6a4526 : 0x1c1d20, .5); bx(.13, .06, .05, x, 2.24, zt, st, .3, .9); } for (let i = 0; i < 12; i++) B.add(new THREE.CylinderGeometry(.016 + (i % 6) * .003, .016 + (i % 6) * .003, .045, 12).rotateX(PI / 2).translate(2.16 + i * .075, 1.42, zt + .01), st, .22, 1); bx(.42, .05, .012, 3.75, 1.52, zt, st, .25, 1); bx(.30, .22, .03, 4.45, 1.52, zt, 0xb0141a, .4, .1);
  /* tyre rack */
  for (const x of [-4.15, -2.55]) { for (const z of [.18, .72]) bx(.045, 2.0, .045, x, 1.0, ZB + z, 0x1c1d20, .45, .6); } for (const y of [.42, 1.12, 1.82]) for (const z of [.27, .60]) B.add(new THREE.CylinderGeometry(.018, .018, 1.6, 10).rotateZ(PI / 2).translate(-3.35, y, ZB + z), 0x8a8e92, .3, .9);
  scene.add(new THREE.Mesh(tinted(B.done(), {}, false), uber()));
  { const t = [], T = shared().tyre; for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) t.push([-4.0 + i * .255 + (r & 1) * .03, .735 + r * .70, ZB + .435]); const g = wheelTyre(), m = new THREE.InstancedMesh(g, T, t.length + 4), M = new THREE.Matrix4(), q = new THREE.Quaternion(); t.forEach(([x, y, z], i) => m.setMatrixAt(i, M.compose(V(x, y, z), q.setFromEuler(new THREE.Euler(i * 1.7, 0, 0)), V(1, 1, 1)))); for (let i = 0; i < 4; i++) m.setMatrixAt(t.length + i, M.compose(V(5.0 + (i % 2) * .02, .10 + i * .195, -1.4 + (i & 1) * .02), q.setFromEuler(new THREE.Euler(0, i, PI / 2)), V(1, 1, 1))); scene.add(m); }
  /* back wall: brick over a painted concrete base */
  const brick = canvasTex(1024, 1024, (g, w, h) => { const r = rng(12); g.fillStyle = '#1a1a1c'; g.fillRect(0, 0, w, h); const bh = h / 16, bw = w / 6; for (let y = 0; y < 16; y++) for (let x = -1; x < 7; x++) { const l = 44 + r() * 34, X = (x + (y & 1) * .5) * bw + 3, Y = y * bh + 3; g.fillStyle = `rgb(${l * 1.12 | 0},${l * .98 | 0},${l * .92 | 0})`; g.fillRect(X, Y, bw - 7, bh - 7); g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(X, Y, bw - 7, 3); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(X, Y + bh - 11, bw - 7, 4); } for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${r() < .5 ? '0,0,0' : '200,195,190'},${r() * .10})`; const s = 1 + r() * 5; g.fillRect(r() * w, r() * h, s, s); } }, { repeat: true }); brick.repeat.set(9, 3.4);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 4.4), new THREE.MeshStandardMaterial({ map: brick, bumpMap: brick, bumpScale: 1.6, roughness: .85 })); wall.position.set(0, 2.0, ZB); scene.add(wall);
  /* neon sign and coloured light bars */
  const signT = canvasTex(1024, 512, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; const n = (t, x, y, s, c, core) => { g.font = `italic 900 ${s}px "Arial Narrow","Helvetica Neue",Arial,sans-serif`; for (const [lw, a] of [[34, .05], [22, .08], [13, .14]]) { g.strokeStyle = c; g.globalAlpha = a; g.lineWidth = lw; g.strokeText(t, x, y); } g.globalAlpha = 1; g.strokeStyle = c; g.lineWidth = 7; g.strokeText(t, x, y); g.strokeStyle = core; g.lineWidth = 2.5; g.strokeText(t, x, y); }; n('REDLINE', w / 2, 170, 230, '#ff1a22', '#ffd0c8'); n('BOYS', w / 2 + 60, 368, 190, '#ffffff', '#ffffff'); g.strokeStyle = '#ff1a22'; g.lineWidth = 7; g.beginPath(); g.moveTo(110, 372); g.lineTo(300, 372); g.moveTo(136, 398); g.lineTo(284, 398); g.stroke(); });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.56, .78), new THREE.MeshBasicMaterial({ map: signT, color: new THREE.Color(2.2, 2.2, 2.2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); sign.position.set(-.35, 1.75, ZB + .07); scene.add(sign);
  const barM = new THREE.MeshBasicMaterial({ color: 0xffffff }), bars = []; for (const [w, h, x, y] of [[.05, 2.9, -2.22, 1.62], [.05, 2.9, 1.72, 1.62], [3.94, .05, -.25, 3.07], [3.94, .05, -.25, .17]]) bars.push(new THREE.BoxGeometry(w, h, .05).translate(x, y, ZB + .10)); scene.add(new THREE.Mesh(mergeGeometries(bars), barM));
  const hexM = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.4, 6) }); scene.add(hexLights(.045, hexM));
  /* wash of the light bars on the bricks */
  const washM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color() } }, vertexShader: 'varying vec2 u;void main(){u=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform vec3 c;varying vec2 u;float s(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));}void main(){vec2 p=u+vec2(0.,2.);float d=min(min(s(p,vec2(-2.22,.17),vec2(-2.22,3.07)),s(p,vec2(1.72,.17),vec2(1.72,3.07))),min(s(p,vec2(-2.22,3.07),vec2(1.72,3.07)),s(p,vec2(-2.22,.17),vec2(1.72,.17))));gl_FragColor=vec4(c*(.30*exp(-d*3.4)+.06*exp(-d*.9)),1.);}' });
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 4.4), washM); wash.position.set(0, 2.0, ZB + .012); scene.add(wash);
  return { barM, washM, hexM, sign };
}
const wheelTyre = () => { WHEELS[0] ||= [wheel(RF, .060, false, 0), wheel(RR, .098, true, 0)]; return WHEELS[0][1].tyre; };

/* polished concrete with the turntable let into it, mirrored by a second camera */
function floorMesh() {
  const conc = canvasTex(1024, 1024, (g, w, h) => { const r = rng(3); g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1500; i++) { const s = 20 + r() * 140, x = r() * w, y = r() * h, l = r() < .5 ? 0 : 255, a = r() * .045; for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { if (x + ox < -s || x + ox > w + s || y + oy < -s || y + oy > h + s) continue; const q = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, s); q.addColorStop(0, `rgba(${l},${l},${l},${a})`); q.addColorStop(1, `rgba(${l},${l},${l},0)`); g.fillStyle = q; g.fillRect(x + ox - s, y + oy - s, 2 * s, 2 * s); } } for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() < .5 ? '0,0,0' : '255,255,255'},${r() * .10})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); } g.strokeStyle = 'rgba(0,0,0,.10)'; for (let i = 0; i < 26; i++) { g.lineWidth = .6 + r(); g.beginPath(); let x = r() * w, y = r() * h; g.moveTo(x, y); for (let k = 0; k < 9; k++) g.lineTo(x += (r() - .5) * 60, y += (r() - .5) * 60); g.stroke(); } }, { srgb: false, repeat: true });
  const U = { tC: { value: conc }, tR: { value: null }, uM: { value: new THREE.Matrix4() }, uYaw: { value: 0 }, uAcc: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uLit: { value: 1 } };
  const m = new THREE.ShaderMaterial({ uniforms: U, vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}', fragmentShader: `
    uniform sampler2D tC,tR;uniform mat4 uM;uniform float uYaw,uLit;uniform vec3 uAcc,uGlow;varying vec3 w;
    float sg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));}
    void main(){ vec2 p=w.xz; float r=length(p),c=cos(uYaw),s=sin(uYaw); vec2 q=vec2(c*p.x-s*p.y,s*p.x+c*p.y); // q: bike frame
      vec4 n=texture2D(tC,p*.21),n2=texture2D(tC,p*1.3+.3); float k=n.r*.65+n2.r*.35, disc=1.-smoothstep(1.330,1.336,r), aa=fwidth(r)+1e-4;
      vec3 al=vec3(.115,.112,.108)*(.55+.9*k); float jt=min(abs(fract(p.x/2.4+.5)-.5)*2.4,abs(fract(p.y/2.4+.12)-.5)*2.4); al*=1.-.7*(1.-smoothstep(.004,.004+aa*1.5,jt))*(1.-disc);
      float rough=mix(.10,.42,smoothstep(.40,.62,k))+.02;
      if(disc>0.){ float an=atan(q.y,q.x), br=texture2D(tC,vec2(r*3.,an*.05)).r; vec3 d=vec3(.040,.041,.045)*(.7+.6*br); float tk=abs(fract(an/6.28318*72.)-.5); d=mix(d,vec3(.55),(1.-smoothstep(.06,.10,tk))*smoothstep(1.215,1.22,r)*(1.-smoothstep(1.262,1.267,r))*.8); d=mix(d,vec3(.20),1.-smoothstep(.0025,.0025+aa,abs(r-1.19))); al=mix(al,d,disc); rough=mix(rough,.14+.10*br,disc); }
      vec4 h=uM*vec4(w,1.); vec2 uv=h.xy/h.w; vec3 V=normalize(cameraPosition-w); float fr=.045+.955*pow(1.-max(V.y,0.),5.); fr=mix(fr,1.,.10);
      vec3 rf=vec3(0.); float lod=rough*7.; vec2 jx=vec2(1.,1.)*(rough*.010); rf+=textureLod(tR,uv,lod).rgb*.4; rf+=textureLod(tR,uv+vec2(0.,jx.y),lod).rgb*.2; rf+=textureLod(tR,uv-vec2(0.,jx.y),lod).rgb*.2; rf+=textureLod(tR,uv+vec2(0.,jx.y*2.4),lod+1.).rgb*.2;
      float pool=exp(-r*r*.16)*1.05+.10; vec3 L=vec3(.92,.97,1.05)*pool*uLit*1.9; float wz=max(0.,w.z+3.6); L+=uAcc*.55*exp(-wz*1.3)*exp(-pow(max(0.,abs(p.x+.25)-1.9),2.)*.7);
      // contact shadow in the bike's frame
      float sh=1.; vec2 a=vec2(q.x/.20,(q.y+.70)/.17), b=vec2(q.x/.23,(q.y-.72)/.19); sh*=1.-.86*exp(-dot(a,a)*1.1); sh*=1.-.86*exp(-dot(b,b)*1.1); float bd=sg(q,vec2(0.,-.55),vec2(0.,.75)); sh*=1.-.62*exp(-bd*bd*9.); 
      vec3 col=al*L*sh; float gd=sg(q,vec2(0.,-.42),vec2(0.,.42)); col+=uGlow*al*(7.5*exp(-gd*gd*5.5)+1.2*exp(-gd*1.8));
      col+=rf*fr*mix(1.,.72,disc)*(1.25-rough); col+=uAcc*1.9*(1.-smoothstep(.012,.012+aa,abs(r-1.362))); col+=uAcc*al*1.6*exp(-abs(r-1.362)*9.);
      float gr=smoothstep(1.300,1.336,r)*(1.-smoothstep(1.336,1.40,r)); gl_FragColor=vec4(max(col,0.),1.); }` });
  const f = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 9).rotateX(-PI / 2), m); return { f, U };
}

/* ================= post ================= */
function chain(renderer) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))); quad.frustumCulled = false; const sc = new THREE.Scene(); sc.add(quad);
  const vs = 'varying vec2 u;void main(){u=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}', mk = (fs, U) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: U, depthTest: false, depthWrite: false, toneMapped: false });
  const H = { type: THREE.HalfFloatType, depthBuffer: false }, rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }), mir = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), B = [0, 1, 2, 3].map(() => [new THREE.WebGLRenderTarget(4, 4, H), new THREE.WebGLRenderTarget(4, 4, H)]);
  const down = mk('uniform sampler2D t;uniform vec2 p;uniform float k;varying vec2 u;void main(){vec3 c=vec3(0.);for(int i=-1;i<2;i+=2)for(int j=-1;j<2;j+=2){vec3 s=min(texture2D(t,u+p*vec2(i,j)).rgb,vec3(12.));if(k>0.){float l=max(s.r,max(s.g,s.b));s*=smoothstep(k,k*2.2,l)/(1.+l*.12);}c+=s;}gl_FragColor=vec4(c*.25,1.);}', { t: { value: null }, p: { value: new THREE.Vector2() }, k: { value: 0 } });
  const blur = mk('uniform sampler2D t;uniform vec2 d;varying vec2 u;void main(){vec3 c=texture2D(t,u).rgb*.227;c+=(texture2D(t,u+d*1.385).rgb+texture2D(t,u-d*1.385).rgb)*.316;c+=(texture2D(t,u+d*3.231).rgb+texture2D(t,u-d*3.231).rgb)*.0703;gl_FragColor=vec4(c,1.);}', { t: { value: null }, d: { value: new THREE.Vector2() } });
  const last = mk(`uniform sampler2D t,b0,b1,b2,b3;uniform float ex,time,asp;varying vec2 u;
    vec3 aces(vec3 v){v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;vec3 a=v*(v+.0245786)-.000090537,b=v*(.983729*v+.4329510)+.238081;return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.);}
    void main(){vec3 c=texture2D(t,u).rgb+(texture2D(b0,u).rgb*.30+texture2D(b1,u).rgb*.28+texture2D(b2,u).rgb*.24+texture2D(b3,u).rgb*.24)*.62; vec2 q=(u-.5)*vec2(min(asp,1.4),1.);c*=1.-.62*smoothstep(.35,1.05,length(q));c=aces(c*ex);c=mix(c*12.92,1.055*pow(c,vec3(.41666))-.055,step(.0031308,c));float n=fract(sin(dot(gl_FragCoord.xy+fract(time)*61.,vec2(12.9898,78.233)))*43758.5453);gl_FragColor=vec4(c+(n-.5)*.012,1.);}`, { t: { value: rt.texture }, b0: { value: B[0][0].texture }, b1: { value: B[1][0].texture }, b2: { value: B[2][0].texture }, b3: { value: B[3][0].texture }, ex: { value: 1.15 }, time: { value: 0 }, asp: { value: 1.6 } });
  let w = 0, h = 0; const pass = (m, to) => { quad.material = m; renderer.setRenderTarget(to); renderer.render(sc, cam); };
  return {
    rt, mir, last,
    size(W, Hh) { if (W === w && Hh === h) return; w = W; h = Hh; rt.setSize(w, h); mir.setSize(w >> 1, h >> 1); B.forEach((b, i) => b.forEach(q => q.setSize(Math.max(2, w >> (i + 2)), Math.max(2, h >> (i + 2))))); last.uniforms.asp.value = w / h; },
    draw(t) { let src = rt; B.forEach(([a, b], i) => { down.uniforms.t.value = src.texture; down.uniforms.p.value.set(.5 / (w >> (i + 1)), .5 / (h >> (i + 1))); down.uniforms.k.value = i ? 0 : .95; pass(down, a); blur.uniforms.t.value = a.texture; blur.uniforms.d.value.set(1 / a.width, 0); pass(blur, b); blur.uniforms.t.value = b.texture; blur.uniforms.d.value.set(0, 1 / a.height); pass(blur, a); src = a; }); last.uniforms.time.value = t; pass(last, null); },
    free() { rt.dispose(); mir.dispose(); B.flat().forEach(q => q.dispose()); w = h = 0; },
  };
}

/* ================= module ================= */
export async function create(ctx) {
  const { renderer, state } = ctx, canvas = renderer.domElement; SMALL = !!ctx.mobile; let G = null, isOpen = false, cur = null, want = null, tr = 1, swapped = true, yaw = 2.32, yv = .16, drag = null, pitch = .13, pitchV = .13, zoom = 1, T = 0, busy = null, saved = null; const cache = new Map();
  const ready = async b => { // compile an imported bike's materials off the main thread, so showing it does not freeze the picture
    const rt = renderer.getRenderTarget(), tm = renderer.toneMapping; renderer.setRenderTarget(G.post.rt); renderer.toneMapping = THREE.NoToneMapping; const p = renderer.compileAsync(b.root, G.cam, G.scene); renderer.setRenderTarget(rt); renderer.toneMapping = tm; await p; await nap(); b.root.traverse(o => { if (o.material?.map) renderer.initTexture(o.material.map); }); await nap(); };
  const get = async spec => { let b = cache.get(spec.id); if (!b) { if (spec.model) { try { b = await importBike(spec); await ready(b); } catch (e) { console.error('[garage] model', spec.model, e); b = buildBike(spec); } } else try { b = await realBike(spec); } catch (e) { console.error('[garage]', spec.id, e); b = buildBike(spec); } cache.set(spec.id, b); } return b; };
  async function setup() {
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1.6, .1, 40), table = new THREE.Group(); scene.add(table); scene.background = new THREE.Color(0x07080a); scene.fog = new THREE.FogExp2(0x0b0d11, .035);
    scene.environment = environment(renderer); await nap(); const room = workshop(scene); await nap(); const { f, U } = floorMesh(); scene.add(f);
    const key = new THREE.SpotLight(0xfff4e8, 95, 12, .52, .7, 2); key.position.set(2.2, 4.0, 3.0); key.target.position.set(0, .5, 0); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 2; key.shadow.camera.far = 8; key.shadow.bias = -.0004; key.shadow.normalBias = .006; key.shadow.radius = 3; scene.add(key, key.target);
    const rimL = new THREE.PointLight(0xffffff, 12, 9, 2), rimR = new THREE.PointLight(0xffffff, 9, 9, 2), wallL = new THREE.PointLight(0xfff0e0, 9, 6, 2), under = new THREE.PointLight(0xffffff, 0, 2.2, 2); rimL.position.set(-2.4, 1.7, -2.2); rimR.position.set(2.5, 1.4, -2.3); wallL.position.set(3.3, 2.9, -2.3); under.position.set(0, .13, 0); scene.add(rimL, rimR, wallL); table.add(under);
    G = { scene, cam, table, room, U, floor: f, key, rimL, rimR, under, post: chain(renderer), vcam: new THREE.PerspectiveCamera(), acc: new THREE.Color(), accT: new THREE.Color() };
  }
  const accent = s => new THREE.Color(s.col.glow || s.col.base).lerp(new THREE.Color(0xffffff), s.col.glow ? .0 : .05);
  function show(b) { if (cur) G.table.remove(cur.root); cur = b; G.table.add(b.root); G.accT.copy(accent(b.spec)); const g = b.spec.col.glow; G.under.color.set(g || 0xffffff); G.under.intensity = g ? 2.6 : 0; G.glowT = g ? new THREE.Color(g) : new THREE.Color(0); }
  async function select(spec) { want = spec; if (!G || busy) return; if (cur?.spec === spec && tr >= 1) return; if (tr >= .42) tr = .36 * (1 - clamp((tr - .42) / .53, 0, 1)); swapped = false; G.next = null; busy = true; if (spec.model && !cache.has(spec.id)) api.on?.('load', spec); const b = await get(spec); busy = null; api.on?.('shown', spec); if (!isOpen) return; if (want !== spec) return select(want); G.next = b; if (SMALL) for (const [k, o] of cache) if (cache.size > 3 && o !== b && o !== cur) { o.dispose(); cache.delete(k); } }
  const upload = b => { const seen = new Set(); b.root.traverse(o => { for (const t of ['map', 'emissiveMap', 'roughnessMap']) { const q = o.material?.[t]; if (q && !seen.has(q)) { seen.add(q); renderer.initTexture(q); } } }); };

  const at = e => ctx.view?.rot ? [e.clientY, -e.clientX] : [e.clientX, e.clientY]; // along the picture, also when it lies on its side
  const down = e => { if (!isOpen || e.target !== canvas) return; drag = [...at(e), e.pointerId]; }, move = e => { if (!drag || e.pointerId !== drag[2]) return; const [px, py] = at(e), dx = px - drag[0], dy = py - drag[1]; drag[0] = px; drag[1] = py; yaw += dx * .0075; yv = clamp(dx * .45, -6, 6); pitch = clamp(pitch + dy * .0022, .02, .62); }, up = () => { drag = null; }, wheelE = e => { if (isOpen && e.target === canvas) zoom = clamp(zoom * Math.exp(e.deltaY * .0008), .72, 1.18); };
  addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('wheel', wheelE, { passive: true });

  function render(dt, st) {
    if (!isOpen || !cur) return; const w = canvas.width, h = canvas.height, { cam, scene, U, room, post } = G, asp = w / h, port = asp < .95; T += dt; post.size(w, h);
    /* switch: lights drop, bike changes in the dark, light sweeps back over it */
    if (tr < 1) { if (tr < .42 || swapped) tr = Math.min(1, tr + dt / .95); if (!swapped && tr >= .42 && G.next) { show(G.next); G.next = null; swapped = true; } if (!swapped) tr = Math.min(tr, .42); }
    const dark = tr < .42 ? 1 - smooth(0, .36, tr) : smooth(.42, .95, tr), sweep = tr < .42 ? 0 : (1 - smooth(.42, 1, tr));
    if (!drag) { yv = damp(yv, .16, 1.6, dt); yaw += yv * dt; } G.table.rotation.y = yaw; pitchV = damp(pitchV, pitch, 7, dt);
    scene.environmentIntensity = .95 * (.05 + .95 * dark); scene.environmentRotation.y = sweep * 2.4; G.key.intensity = 95 * dark; G.key.position.x = 2.2 - sweep * 5; G.acc.lerp(G.accT, 1 - Math.exp(-6 * dt)); const A = G.acc; room.barM.color.copy(A).multiplyScalar(3.4).addScalar(.35); room.washM.uniforms.c.value.copy(A); G.rimL.color.copy(A).lerp(WHITE, .35); G.rimR.color.copy(G.rimL.color); G.rimL.intensity = 13 * (.2 + .8 * dark); G.rimR.intensity = 9 * (.2 + .8 * dark); room.hexM.color.setRGB(5, 5.4, 6).multiplyScalar(.12 + .88 * dark); room.sign.material.color.setScalar(2.1 + .10 * Math.sin(T * 13) * Math.sin(T * 2.3));
    const pulse = cur.spec.pattern === 'lava' ? 1.7 + 1.0 * Math.sin(T * 2.1) + .25 * Math.sin(T * 7.3) : 1.9; cur.tick(T, pulse * (.25 + .75 * dark)); const gk = cur.spec.col.glow ? (.55 + .13 * (cur.spec.pattern === 'lava' ? pulse : 2)) * (.3 + .7 * dark) : 0; G.under.intensity = 2.6 * gk; U.uGlow.value.copy(G.glowT).multiplyScalar(gk); U.uAcc.value.copy(A); U.uYaw.value = yaw; U.uLit.value = .15 + .85 * dark;
    /* frame: leave room for the panel (left on wide screens, below on tall ones) */
    const sx = port ? 0 : clamp((asp - .95) * .5, 0, .30), sy = port ? .17 : asp < 1.2 ? .05 : .02, wide = port ? 2.5 : 2.35 / (1 - sx * .9), tn = Math.tan(15 * PI / 180), D = Math.max(4.1, wide / (2 * tn * asp), port ? 4.6 : 0) * zoom + sweep * .5, a = -.02 + sweep * .16, ty = .56;
    cam.fov = 30; cam.aspect = asp; cam.position.set(Math.sin(a) * Math.cos(pitchV) * D, ty + Math.sin(pitchV) * D, Math.cos(a) * Math.cos(pitchV) * D); const over = cam.position.z - 6.6; cam.lookAt(0, ty, 0); cam.updateProjectionMatrix(); cam.projectionMatrix.elements[8] = -sx; cam.projectionMatrix.elements[9] = -sy; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateMatrixWorld();
    room.sign.visible = !port; const old = { ac: renderer.autoClear, tm: renderer.toneMapping, rt: renderer.getRenderTarget() }; renderer.autoClear = true; renderer.toneMapping = THREE.NoToneMapping; renderer.info.reset();
    /* mirror image */
    const v = G.vcam; v.up.set(0, -1, 0); v.position.set(cam.position.x, -cam.position.y, cam.position.z); v.lookAt(0, -ty, 0); v.updateMatrixWorld(); v.near = cam.near; v.far = cam.far; v.projectionMatrix.copy(cam.projectionMatrix); v.projectionMatrix.elements[8] = sx; v.projectionMatrix.elements[9] = sy; v.projectionMatrixInverse.copy(v.projectionMatrix).invert(); U.uM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    G.floor.visible = false; U.tR.value = null; renderer.setRenderTarget(post.mir); renderer.render(scene, v); G.floor.visible = true; U.tR.value = post.mir.texture; const su = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(post.rt); renderer.render(scene, cam); renderer.shadowMap.autoUpdate = su; post.draw(T); renderer.setRenderTarget(old.rt); renderer.autoClear = old.ac; renderer.toneMapping = old.tm;
    const au = ctx.modules.audio; if (au?.update) { st.phase = 'menu'; au.update(dt, st); st.phase = 'garage'; } // engine idles quietly, as in the menu
  }
  const api = {
    render, on: null,
    async open() { const t0 = performance.now(); canvas.style.cursor = 'grab'; await new Promise(r => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 120); }); if (!G) await setup(); // all painted bikes are made now, behind the loading screen, so looking through them never stutters; an imported model waits until it is picked
      if (!SMALL) for (const q of ctx.bikes.BIKES) if (!q.model && !cache.has(q.id)) { await nap(); upload(await get(q)); }
      const b = await get(state.bike); if (state.phase !== 'garage') return; want = state.bike; upload(b); for (const k of cache.values()) if (k !== b) { show(k); isOpen = true; tr = 1; G.U.uLit.value = 0; render(0, state); isOpen = false; await nap(); if (state.phase !== 'garage') return; } show(b); G.acc.copy(G.accT); tr = .42; swapped = true; yaw = 2.32; yv = .16; zoom = 1; isOpen = true; render(1 / 60, state); G.ms = Math.round(performance.now() - t0); api.on?.('open', state.bike); },
    close() { isOpen = false; canvas.style.cursor = ''; drag = null; G?.post.free(); for (const [k, b] of cache) if (b !== cur) { b.dispose(); cache.delete(k); } },
    select, info: () => ({ ms: G?.ms, tris: renderer.info.render.triangles, calls: renderer.info.render.calls, cached: [...cache.keys()] }), debug(o) { if (o.G) return G; if (o.yaw !== undefined) { yaw = o.yaw; yv = .16; } if (o.pitch !== undefined) pitch = pitchV = o.pitch; if (o.zoom) zoom = o.zoom; tr = 1; },
  };
  return api;
}
const WHITE = new THREE.Color(1, 1, 1);
