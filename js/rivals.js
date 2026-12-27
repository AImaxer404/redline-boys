// "The boys": three rival superbikes with riders. One shared set of geometry, per-bike colours/materials.
// In a shared ride (ctx.net.live) the same bikes carry the friends instead: up to five, painted from the bike each friend chose.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp, lerp, smooth, rng, canvasTex, setBlur } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const AUTO = new URLSearchParams(location.search).has('auto');
const WB = .72, RF = .30, RR = .325; // half wheelbase, wheel radii

/* ---------- lofting: control rows [x,y,z, halfW, halfH, exponent=2.4, taper=0] ---------- */
function sections(rows, { flat = false, hint = [1, 0, 0] } = {}) {
  const n = rows.length, H = V(...hint), R = rows.map(r => [r[0], r[1], r[2], r[3], r[4], r[5] ?? 2.4, r[6] ?? 0]);
  const cr = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const at = v => { const f = clamp(v, 0, 1) * (n - 1), i = Math.min(n - 2, f | 0), t = f - i, o = []; for (let k = 0; k < 7; k++) o.push(cr(R[Math.max(0, i - 1)][k], R[i][k], R[i + 1][k], R[Math.min(n - 1, i + 2)][k], t)); return o; };
  return (v, a, inflate = 0, scale = 1, push = 0) => {
    const c = at(v), p0 = at(v - .01), p1 = at(v + .01), t = flat ? V(0, 0, 1) : V(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize();
    const r = H.clone().addScaledVector(t, -t.dot(H)).normalize(), u = t.clone().cross(r), ca = Math.cos(a), sa = Math.sin(a), e = 2 / c[5];
    const yy = Math.sign(sa) * Math.abs(sa) ** e, xx = Math.sign(ca) * Math.abs(ca) ** e * (1 + c[6] * yy);
    return V(c[0], c[1], c[2]).addScaledVector(r, xx * (Math.max(.001, c[3]) + inflate) * scale).addScaledVector(u, yy * (Math.max(.001, c[4]) + inflate) * scale).addScaledVector(t, push * Math.min(c[3], c[4]));
  };
}
function build(pos, idx, outwardFrom) { // fix winding by signed volume (closed) or by a centre point (open)
  let vol = 0; const a = V(), b = V(), c = V();
  for (let i = 0; i < idx.length; i += 3) {
    a.fromArray(pos, idx[i] * 3); b.fromArray(pos, idx[i + 1] * 3); c.fromArray(pos, idx[i + 2] * 3);
    if (outwardFrom) { a.sub(outwardFrom); b.sub(outwardFrom); c.sub(outwardFrom); } vol += a.dot(b.cross(c));
  }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function loft(rows, { seg = 14, sub = 3, cap = .5, ...o } = {}) {
  seg = Math.max(6, Math.round(seg * .37) * 2); if (sub > 1) sub = sub > 3 ? 3 : 2; // tri budget
  const P = sections(rows, o), pos = [], idx = [], rings = [], N = (rows.length - 1) * sub;
  if (cap) rings.push([0, .0, -cap], [0, .7, -cap * .72]); else rings.push([0, 0, 0]);
  for (let i = 0; i <= N; i++) rings.push([i / N, 1, 0]);
  if (cap) rings.push([1, .7, cap * .72], [1, 0, cap]); else rings.push([1, 0, 0]);
  for (const [v, sc, ps] of rings) for (let j = 0; j < seg; j++) P(v, j / seg * Math.PI * 2, 0, sc, ps).toArray(pos, pos.length);
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + (j + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg); }
  const g = build(pos, idx); g.userData.quads = true; return g;
}
function grid(fn, nu, nv, centre) { // fn(u,v)->Vector3, u,v in 0..1
  const pos = [], idx = [], uv = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { fn(i / nu, j / nv).toArray(pos, pos.length); uv.push(i / nu, j / nv); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); }
  const g = build(pos, idx, centre); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g;
}
const lathe = (pts, seg = 40) => { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); g.rotateZ(-Math.PI / 2); return g; }; // axis = X

/* ---------- part collector ---------- */
const zero = () => 0;
function collector() {
  const parts = [];
  const add = (g, color, rough = .5, metal = 0, w = zero, knee = zero) => {
    const uvKeep = g.userData.uv, st = g.userData.quads ? 6 : 3; g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, n = p.count;
    const o = new THREE.BufferGeometry(); o.setAttribute('position', p); o.setAttribute('normal', g.attributes.normal);
    const W = new Float32Array(n * 2), RM = new Float32Array(n * 2), UV = new Float32Array(n * 2), key = [];
    for (let i = 0; i < n; i += st) { // colour per quad so panel edges follow the mesh, not a zigzag
      let cx = 0, cy = 0, cz = 0; for (let j = i; j < i + st; j++) { cx += p.getX(j) / st; cy += p.getY(j) / st; cz += p.getZ(j) / st; }
      const k = typeof color === 'function' ? color(cx, cy, cz) : color;
      for (let j = i; j < i + st; j++) {
        const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
        W[j * 2] = w(x, y, z); W[j * 2 + 1] = knee(x, y, z); RM[j * 2] = rough; RM[j * 2 + 1] = metal; key.push(k);
        // paint: planar side projection, left half of the bike uses the top of the atlas, right half the bottom
        if (uvKeep) { UV[j * 2] = g.attributes.uv.getX(j); UV[j * 2 + 1] = g.attributes.uv.getY(j); }
        else { UV[j * 2] = cx < 0 ? (z + 1.1) / 2.2 : (1.1 - z) / 2.2; UV[j * 2 + 1] = (cx < 0 ? .5 : 0) + clamp(y / 1.5, .002, .998) * .5; }
      }
    }
    o.setAttribute('aW', new THREE.BufferAttribute(W, 2)); o.setAttribute('aRM', new THREE.BufferAttribute(RM, 2)); o.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    o.userData.key = key; parts.push(o);
  };
  const done = () => { const keys = parts.flatMap(p => p.userData.key); for (const p of parts) p.userData = {}; const g = mergeGeometries(parts); g.userData.key = keys; return g; };
  return { add, done };
}
const both = f => { f(-1); f(1); };
const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
const cyl = (r0, r1, len, x, y, z, seg = 16) => { const g = new THREE.CylinderGeometry(r1, r0, len, seg); g.rotateZ(Math.PI / 2); g.translate(x, y, z); return g; }; // axis X
const rod = (a, b, r, r2 = r, seg = 10) => loft([[...a, r, r, 2], [...b, r2, r2, 2]], { seg, sub: 1, cap: .3, hint: Math.abs(b[0] - a[0]) > Math.hypot(b[1] - a[1], b[2] - a[2]) ? [0, 0, 1] : [1, 0, 0] });

/* ---------- wheels ---------- */
function wheel(R, halfW, rear) {
  const c = collector(), rim = .222, pts = [];
  for (let i = 0; i <= 10; i++) { const a = -1 + i / 5, k = Math.abs(a), drop = 1 - Math.sqrt(1 - Math.min(.985, k) ** 2 * .93); pts.push([i === 0 || i === 10 ? rim : R - drop * (R - rim) * .92, a * halfW * (k > .95 ? .86 : 1)]); }
  c.add(lathe(pts, 36), 'tyre', .82, 0);
  const b = halfW * .8; c.add(lathe([[rim + .004, -b], [rim - .012, -b * .96], [rim - .03, -b * .55], [rim - .03, b * .55], [rim - .012, b * .96], [rim + .004, b]], 32), 'rim', .32, .75);
  c.add(lathe([[rim + .006, -b - .002], [rim + .001, -b - .004]], 32), 'pin', .4, .2); c.add(lathe([[rim + .001, b + .004], [rim + .006, b + .002]], 32), 'pin', .4, .2);
  for (let i = 0; i < 5; i++) both(s => {
    const a = i / 5 * Math.PI * 2, a2 = a + s * .2, y = (r, t) => Math.cos(t) * r, z = (r, t) => Math.sin(t) * r;
    c.add(loft([[0, y(.03, a), z(.03, a), .02, .018, 3], [s * .006, y(.12, a + s * .07), z(.12, a + s * .07), .015, .012, 3], [s * .01, y(rim - .026, a2), z(rim - .026, a2), .017, .013, 3]], { seg: 6, sub: 1, cap: 0 }), 'rim', .32, .75);
  });
  c.add(cyl(.04, .04, halfW * 1.5, 0, 0, 0, 18), 'rim', .35, .8);
  if (rear) {
    c.add(lathe([[.075, .078], [.11, .078], [.11, .083], [.075, .083]], 24), 'steel', .3, 1);
    c.add(lathe([[.05, -.088], [.108, -.088], [.108, -.081], [.05, -.081]], 24), 'gold', .4, .9);
  } else both(s => c.add(lathe([[.095, s * .066], [.16, s * .066], [.16, s * .071], [.095, s * .071], [.095, s * .066]], 28), 'steel', .26, 1));
  return c.done();
}

/* ---------- body + rider ---------- */
const HEAD = V(0, 1.375, -.225);
function buildBike() {
  const P = collector(), U = collector(), G = [], T = [], L = [];
  /* painted panels */
  P.add(loft([[0, .865, -1.03, .03, .025, 2.1], [0, .895, -.96, .11, .075, 2.1, -.1], [0, .94, -.83, .19, .125, 2.3, -.05], [0, .955, -.64, .25, .135, 2.7, .1], [0, .93, -.46, .262, .14, 2.8, .15], [0, .89, -.3, .235, .12, 2.7, .2]], { flat: true, seg: 26, sub: 3 }), 0); // nose cowl
  P.add(loft([[0, .845, -.70, .19, .06, 2.8, .1], [0, .79, -.60, .235, .13, 2.9, .1], [0, .71, -.47, .25, .215, 2.9, .12], [0, .585, -.3, .245, .31, 3, .2], [0, .53, -.08, .238, .345, 3, .24], [0, .47, .1, .2, .28, 2.8, .3], [0, .37, .25, .14, .16, 2.6, .3], [0, .30, .38, .075, .075, 2.4, .2]], { flat: true, seg: 26, sub: 3, cap: .3 }), 0); // side fairing + belly
  P.add(loft([[0, .9, -.36, .10, .055, 2.4], [0, .905, -.26, .155, .09, 2.5], [0, .905, -.12, .178, .1, 2.6, -.1], [0, .885, .04, .158, .1, 2.6, -.12], [0, .85, .2, .095, .07, 2.4], [0, .835, .28, .07, .045, 2.4]], { flat: true, seg: 22, sub: 3 }), 0); // tank
  P.add(loft([[0, .86, .46, .118, .05, 2.8, -.1], [0, .9, .62, .128, .062, 2.8, -.15], [0, .945, .78, .115, .058, 2.7, -.2], [0, .985, .92, .088, .042, 2.6, -.2], [0, 1.012, 1.02, .055, .022, 2.5, -.1]], { flat: true, seg: 22, sub: 3, cap: .35 }), 0); // tail cowl
  both(s => {
    P.add(loft([[s * .215, 1.0, -.86, .012, .01], [s * .27, .985, -.8, .013, .035], [s * .3, .95, -.7, .012, .055], [s * .285, .9, -.6, .01, .04]], { seg: 10, sub: 2, flat: true }), 0); // aero winglet
    P.add(loft([[s * .395, 1.075, -.76, .035, .018], [s * .43, 1.085, -.70, .062, .036, 2.6], [s * .435, 1.085, -.655, .06, .035, 2.8]], { seg: 12, sub: 2, flat: true, cap: .2 }), 0); // mirror pod
  });
  { // front mudguard: arc shell hugging the tyre
    const fn = off => (u, v) => { const a = lerp(-.75, 1.35, v), w = (u - .5) * 2, r = RF + .022 + off - Math.abs(w) ** 2.4 * .055; return V(w * .078 * (1 - .25 * Math.abs(v - .45) ** 2 * 3), RF + Math.cos(a) * r, -WB - Math.sin(a) * r * -1); };
    P.add(grid(fn(.006), 10, 16, V(0, RF, -WB)), 0);
  }
  /* helmet (painted) */
  const wHead = () => 1.12, helm = new THREE.SphereGeometry(1, 22, 12), hp = helm.attributes.position;
  for (let i = 0; i < hp.count; i++) { let x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i); const chin = Math.max(0, -y) * Math.max(0, -z); hp.setXYZ(i, x * .127 * (1 - .12 * Math.max(0, -y)), y * .142, z * .16 - chin * .06); }
  helm.rotateX(-.12); helm.translate(HEAD.x, HEAD.y, HEAD.z); helm.computeVertexNormals(); P.add(helm, 0, 0, 0, wHead);
  P.add(loft([[0, HEAD.y + .095, HEAD.z + .09, .075, .02], [0, HEAD.y + .085, HEAD.z + .16, .07, .014], [0, HEAD.y + .07, HEAD.z + .205, .055, .005]], { seg: 12, sub: 2 }), 0, 0, 0, wHead); // helmet spoiler
  /* rider torso: used for the mesh and for the name patch on the back */
  const torso = [[0, .945, .455, .13, .10, 2.4], [0, 1.0, .385, .172, .135, 2.4], [0, 1.105, .25, .16, .118, 2.4], [0, 1.2, .1, .185, .118, 2.5], [0, 1.255, -.03, .205, .1, 2.5], [0, 1.28, -.12, .13, .075, 2.3], [0, 1.29, -.17, .07, .06, 2]];
  const wT = (x, y, z) => .35 + .75 * smooth(.42, -.05, z) || 0, wTorso = (x, y, z) => lerp(.3, 1, clamp((.45 - z) / .5, 0, 1));
  const back = sections(torso);
  { const g = grid((u, v) => back(lerp(.4, .56, v), -Math.PI / 2 + (u - .5) * 1.35, .006), 12, 6, V(0, 1.0, .1)), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, lerp(.72, .99, uv.getX(i)), lerp(.875, .985, uv.getY(i))); g.userData.uv = true; P.add(g, 0, 0, 0, wTorso); }

  /* rider leathers */
  const halfW = z => { for (let i = 1; i < 6; i++) { const p = torso[i - 1], q = torso[i]; if (z >= q[2]) return lerp(q[3], p[3], clamp((z - q[2]) / (p[2] - q[2]), 0, 1)); } return .16; };
  const suit = (x, y, z) => { const k = Math.abs(x) / halfW(z); return z > .1 && z < .16 ? 'suit2' : z > .16 && k > .56 && k < .875 ? 'accent' : k >= .875 ? 'suit2' : 'suit'; };
  U.add(loft(torso, { seg: 32, sub: 5, cap: .6 }), suit, .52, 0, wTorso);
  U.add(loft([[0, 1.225, .205, .035, .012], [0, 1.31, .11, .07, .045, 2.3], [0, 1.365, .0, .078, .058, 2.3], [0, 1.385, -.085, .06, .042, 2.3]], { seg: 16, sub: 3 }), (x) => Math.abs(x) < .022 ? 'accent' : 'suit2', .45, 0, wTorso); // speed hump
  U.add(loft([[0, 1.27, -.1, .07, .065, 2], [0, 1.33, -.2, .068, .065, 2]], { seg: 14, sub: 1 }), 'black', .8, 0, () => 1.05);
  both(s => {
    const wArm = (x, y, z) => clamp((z + .40) / .34, 0, 1) ** 1.3, wLeg = (x, y, z) => .3 * smooth(.05, .4, z) * smooth(.75, .95, y), kn = (x, y, z) => s * Math.exp(-((y - .8) ** 2 + (z + .0) ** 2) / .05);
    U.add(loft([[s * .165, 1.255, .0, .06, .075], [s * .232, 1.205, -.045, .068, .072], [s * .315, 1.09, -.075, .056, .058], [s * .375, .995, -.105, .053, .056], [s * .372, .955, -.19, .053, .052], [s * .35, .935, -.29, .041, .04]], { seg: 16, sub: 3, hint: [0, 0, 1] }), (x, y, z) => y > 1.16 ? 'accent' : (y < 1.09 && y > 1.06) || (z < -.2 && z > -.225) ? 'accent' : Math.abs(x) > .37 ? 'suit2' : 'suit', .5, 0, wArm);
    U.add(loft([[s * .236, 1.245, -.05, .05, .03], [s * .262, 1.2, -.055, .054, .026], [s * .285, 1.15, -.06, .035, .015]], { seg: 12, sub: 2, hint: [0, 0, 1] }), 'steel', .28, .8, wArm); // shoulder slider
    U.add(loft([[s * .352, .935, -.265, .05, .047], [s * .347, .932, -.32, .046, .043], [s * .335, .93, -.375, .05, .037, 2.6], [s * .325, .915, -.425, .046, .03, 2.6], [s * .32, .885, -.435, .04, .024]], { seg: 14, sub: 2 }), (x, y, z) => z > -.31 ? 'accent' : 'glove', .55, 0); // glove
    U.add(loft([[s * .105, .985, .4, .1, .11], [s * .165, .93, .28, .095, .098], [s * .222, .845, .1, .08, .083], [s * .25, .79, -.035, .066, .07], [s * .245, .74, -.05, .058, .062]], { seg: 18, sub: 3 }), (x, y, z) => Math.abs(x) > .235 && z < .2 ? 'suit2' : z > .16 && z < .19 ? 'accent' : 'suit', .52, 0, wLeg, kn); // thigh
    U.add(loft([[s * .25, .80, -.045, .06, .062], [s * .243, .72, .03, .06, .064], [s * .225, .62, .15, .06, .068], [s * .205, .53, .27, .049, .052], [s * .19, .475, .36, .042, .046]], { seg: 16, sub: 3 }), (x, y, z) => y < .66 ? 'boot' : 'suit', .5, 0, zero, kn); // shin
    U.add(loft([[s * .292, .80, -.055, .018, .035], [s * .305, .765, -.03, .022, .042], [s * .29, .72, .01, .014, .03]], { seg: 10, sub: 2 }), 'accent', .4, 0, zero, kn); // knee slider
    U.add(loft([[s * .188, .50, .385, .036, .042], [s * .185, .435, .395, .038, .045, 2.6], [s * .185, .405, .31, .042, .034, 2.7], [s * .188, .395, .2, .038, .026, 2.5]], { seg: 14, sub: 3 }), (x, y, z) => y < .392 ? 'black' : 'boot', .42, 0); // boot
    U.add(box(.012, .075, .05, s * .232, .46, .36), 'accent', .35, 0);
    U.add(cyl(.011, .011, .1, s * .2, .372, .27, 8), 'steel', .35, .9); U.add(box(.012, .09, .13, s * .148, .41, .34, .3), 'dark', .4, .7); // peg, hanger
    /* frame, forks, bars, swingarm */
    U.add(loft([[s * .105, .86, -.36, .03, .05], [s * .165, .76, -.1, .026, .07, 3], [s * .16, .6, .16, .026, .065, 3], [s * .13, .42, .29, .028, .06, 3]], { seg: 12, sub: 2 }), 'frame', .42, .85);
    U.add(rod([s * .105, .95, -.43], [s * .105, .56, -.605], .027), 'gold', .28, .9); U.add(rod([s * .105, .6, -.587], [s * .105, .28, -.728], .024, .028), 'dark', .35, .7);
    U.add(loft([[s * .098, .375, -.6, .018, .024], [s * .098, .29, -.565, .02, .028]], { seg: 10, sub: 1 }), 'accent', .4, .3); // caliper
    U.add(rod([s * .11, .925, -.415], [s * .4, .905, -.42], .0135), 'dark', .4, .6); U.add(cyl(.02, .02, .025, s * .412, .904, -.42, 12), 'steel', .3, .9);
    U.add(rod([s * .24, .93, -.455], [s * .4, .915, -.475], .006, .005, 6), 'accent', .35, .6); // lever
    U.add(loft([[s * .09, .43, .24, .035, .055, 3], [s * .118, .425, .42, .024, .06, 3.2], [s * .135, .37, .6, .02, .038, 3.2], [s * .137, .325, .74, .018, .032, 3], [s * .137, .322, .8, .014, .022, 3]], { seg: 14, sub: 3, flat: true }), 'arm', .38, .85); // swingarm
    U.add(cyl(.02, .02, .03, s * .155, RR, WB, 12), 'steel', .3, .9);
    U.add(rod([s * .235, 1.0, -.70], [s * .405, 1.078, -.71], .012, .009, 8), 'black', .5); // mirror stalk
    U.add(box(.1, .05, .004, s * .435, 1.085, -.640), 'mirror', .05, 1);
    U.add(rod([s * .05, .845, .87], [s * .135, .84, .93], .007, .006, 6), 'black', .6); U.add(loft([[s * .13, .84, .915, .018, .012], [s * .18, .84, .955, .01, .009]], { seg: 8, sub: 1, hint: [0, 0, 1] }), 'amber', .3); // indicators
    U.add(cyl(.085, .078, .05, s * .195, .47, .08, 24), 'dark', .35, .7); U.add(cyl(.05, .046, .02, s * .225, .47, .08, 20), 'arm', .35, .8); // engine covers
  });
  U.add(box(.24, .035, .07, 0, .955, -.42, -.35), 'dark', .4, .7); // top clamp
  U.add(loft([[0, .66, -.2, .15, .12, 3], [0, .56, .05, .165, .2, 3], [0, .55, .25, .13, .16, 3], [0, .62, .4, .07, .08, 3]], { flat: true, seg: 14, sub: 2 }), 'black', .6, .4); // engine mass
  U.add(loft([[0, .80, .2, .08, .04], [0, .845, .34, .135, .038, 2.8], [0, .855, .5, .14, .03, 2.8], [0, .90, .585, .11, .03, 2.6]], { flat: true, seg: 16, sub: 3 }), 'black', .85); // seat
  U.add(loft([[0, .74, .3, .07, .07, 3], [0, .8, .5, .085, .06, 3], [0, .865, .72, .085, .045, 3], [0, .93, .92, .06, .03, 3]], { flat: true, seg: 14, sub: 2 }), 'black', .55, .2); // subframe / undertail
  U.add(loft([[0, .9, .84, .035, .012], [0, .80, .95, .03, .01], [0, .70, 1.02, .034, .008]], { seg: 10, sub: 2 }), 'black', .6); U.add(box(.19, .115, .005, 0, .735, 1.022, -.32), 'plate', .5); // plate hanger, plate
  U.add(box(.13, .018, .004, 0, .745, 1.0245, -.32), 'black', .6); U.add(box(.09, .03, .012, 0, .655, 1.05, -.2), 'refl', .3);
  { // rear hugger
    const g = grid((u, v) => { const a = lerp(-1.25, .55, v), w = (u - .5) * 2, r = RR + .024 - Math.abs(w) ** 3 * .06; return V(w * .112, RR + Math.cos(a) * r, WB + Math.sin(a) * r); }, 10, 14, V(0, RR, WB)); U.add(g, 'black', .45, .1);
  }
  /* exhaust: collector pipe, titanium can, dark core */
  U.add(loft([[.05, .27, -.1, .035, .035, 2], [.08, .25, .15, .036, .036, 2], [.14, .3, .34, .034, .034, 2], [.185, .38, .45, .035, .038, 2]], { seg: 12, sub: 3 }), 'steel', .35, 1);
  U.add(loft([[.178, .37, .43, .034, .038, 2.4], [.2, .41, .5, .054, .068, 2.8], [.217, .47, .64, .058, .076, 3], [.227, .515, .76, .054, .07, 3]], { seg: 18, sub: 3, cap: 0 }), 'ti', .3, .95);
  U.add(loft([[.2275, .515, .752, .057, .073, 3], [.2285, .519, .772, .055, .071, 3]], { seg: 18, sub: 1, cap: 0 }), 'dark', .35, .8); U.add(loft([[.2285, .519, .771, .036, .05, 2.6], [.2285, .519, .774, .035, .049, 2.6]], { seg: 14, sub: 1, cap: 0 }), 'soot', 1, 0);
  U.add(rod([.145, .52, .5], [.2, .5, .6], .01, .01, 6), 'dark', .5, .5);
  U.add(loft([[-.105, .42, .3, .01, .035, 3], [-.1, .33, .72, .008, .045, 3]], { seg: 8, sub: 1 }), 'black', .6, .3); // chain guard
  /* visor: mirror tint */
  { const g = grid((u, v) => { const a = (u - .5) * 2.5, e = lerp(-.2, .56, v); return V(Math.sin(a) * Math.cos(e) * .1335, Math.sin(e) * .1475, -Math.cos(a) * Math.cos(e) * .1705); }, 16, 8, V(0, 0, 0)); g.rotateX(-.12); g.translate(HEAD.x, HEAD.y, HEAD.z); U.add(g, 'visor', .06, .9, wHead); }

  /* windscreen */
  G.push(grid((u, v) => { const a = (u - .5) * 2.9, w = lerp(.215, .15, v ** 1.4), k = 1 - Math.cos(a); return V(Math.sin(a) * w, lerp(1.035, 1.24, v ** .9) - k * (.035 + .13 * v), lerp(-.86, -.60, v) + k * lerp(.36, .2, v) - .045 * Math.sin(v * 2.6)); }, 16, 7, V(0, 1.05, -.5)));
  /* LED tail: V-shaped light blades + centre bar, plus plate light glow */
  both(s => { T.push(loft([[s * .012, .955, 1.018, .008, .009, 3], [s * .05, .968, 1.012, .01, .009, 3], [s * .088, .99, .965, .008, .007, 3]], { seg: 8, sub: 2, hint: [0, 1, 0] })); T.push(loft([[s * .02, .932, 1.0, .006, .006, 3], [s * .066, .945, .985, .007, .005, 3]], { seg: 6, sub: 1, hint: [0, 1, 0] })); });
  both(s => { L.push(loft([[s * .05, .905, -1.005, .009, .008, 3], [s * .11, .925, -.965, .012, .011, 3], [s * .175, .955, -.885, .012, .008, 3]], { seg: 8, sub: 2, hint: [0, 1, 0] })); });
  const strip = a => mergeGeometries(a.map(g => { g.deleteAttribute('uv'); return g; }));
  return { paint: P.done(), body: U.done(), glass: strip(G), tail: strip(T), head: strip(L) };
}

/* ---------- liveries ---------- */
const COMMON = { tyre: 0x0b0b0c, steel: 0xb9bcc0, gold: 0xc08a2e, dark: 0x24262a, black: 0x0d0e10, frame: 0x2c2f34, arm: 0x3a3d42, ti: 0x9a8f86, soot: 0x050505, mirror: 0xaab4c0, amber: 0xd86a10, plate: 0xd9dbd6, refl: 0x9a0d0d, boot: 0x111215, glove: 0x121316 };
const RIDERS = [
  { name: 'Kaz', color: '#2f7dff', pal: { suit: 0x14181f, suit2: 0xe6e9ee, accent: 0x1149b4, rim: 0x1149b4, pin: 0xf2f4f7, visor: 0x3f7fe0 }, rough: .28, coat: 1, num: '27',
    a: '#f3f5f8', b: '#1148b8', c: '#0a1226', helmet: '#f5f6f8', ink: '#1148b8', back: ['#e6e9ee', '#1148b8'], base: 61, launch: 10.3, weave: .9, wheel: .75, seed: 3 },
  { name: 'Dre', color: '#39e64a', pal: { suit: 0x0c0d0f, suit2: 0x1d2023, accent: 0x33d63f, rim: 0x101113, pin: 0x35e043, visor: 0x6fd08a }, rough: .22, coat: 1, num: '08',
    a: '#0b0c0e', b: '#30dc3e', c: '#1c1f22', helmet: '#0c0d0f', ink: '#e9ffe9', back: ['#131517', '#35e043'], base: 64, launch: 10.9, weave: 1.25, wheel: .45, seed: 11 },
  { name: 'Milo', color: '#ff7a1c', pal: { suit: 0x2c2e32, suit2: 0x15161a, accent: 0xf2660f, rim: 0xe85f0c, pin: 0x15161a, visor: 0xe0752a }, rough: .55, coat: .18, num: '64',
    a: '#5d6167', b: '#f5670e', c: '#1a1c1f', helmet: '#4b4f55', ink: '#ffffff', back: ['#15161a', '#ff7a1c'], base: 58, launch: 9.8, weave: .7, wheel: .9, seed: 23 },
];
const livery = L => canvasTex(1024, 1024, g => { paintSide(g, L, 0); paintSide(g, L, 1); paintPatch(g, L); });
function paintSide(g, L, side) {
    { // 0 = left (top half of canvas), 1 = right
      g.save(); g.beginPath(); g.rect(0, side * 512, 1024, 512); g.clip();
      const kx = 1024 / 2.2, ky = 512 / 1.5, base = side * 512 + 512, M = () => side ? g.setTransform(-kx, 0, 0, -ky, 1.1 * kx, base) : g.setTransform(kx, 0, 0, -ky, 1.1 * kx, base);
      const poly = (c, ...p) => { M(); g.fillStyle = c; g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[i], p[i + 1]); g.fill(); };
      const text = (t, z, y, size, c, it = true, w = 900, sk = 0) => { g.setTransform(1, 0, 0, ky / kx, side ? (1.1 - z) * kx : (z + 1.1) * kx, base - y * ky); g.rotate(sk * (side ? -1 : 1)); g.fillStyle = c; g.font = `${it ? 'italic ' : ''}${w} ${size * kx}px "Arial Narrow",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 0, 0); };
      poly(L.a, -1.2, 0, 1.2, 0, 1.2, 1.5, -1.2, 1.5);
      // belly + sweeping blades
      poly(L.c, -.7, 0, .5, 0, .5, .36, .1, .3, -.3, .38, -.7, .52);
      poly(L.b, -.62, .74, -.36, .5, .02, .34, .34, .33, .3, .42, .02, .46, -.26, .62, -.5, .86);
      poly(L.b, -1.1, .84, -.86, .9, -.6, 1.02, -.36, 1.1, -.52, 1.12, -.9, 1.0, -1.1, .9);
      poly(L.b, -.36, .82, -.05, .80, .3, .83, .3, .86, -.05, .88, -.3, .95);
      poly(L.b, .44, .8, .9, .92, 1.1, .98, 1.1, 1.05, .84, .965, .44, .87);
      poly(L.a, .5, .845, .86, .945, .84, .955, .5, .865);
      // gills / vents
      for (let i = 0; i < 4; i++) poly('#050607', -.34 + i * .055, .70 - i * .012, -.30 + i * .055, .70 - i * .012, -.255 + i * .055, .56 - i * .012, -.285 + i * .055, .56 - i * .012);
      poly('#050607', -.48, .88, -.36, .86, -.4, .83, -.52, .845);
      M(); g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = .005; for (const p of [[-.62, .8, -.2, .79, .02, .7], [-.1, .7, .06, .42, .3, .28], [-.86, .84, -.8, 1.06]]) { g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); }
      // headlamp eye: black gloss
      poly('#07080a', -1.02, .885, -.86, .905, -.8, .97, -.9, .965, -1.0, .925);
      text(L.word || 'VANTA', -.14, .435, .105 * Math.min(1, 6 / (L.word || '').length || 1), L.wordInk || (L.a === '#0b0c0e' ? '#eafbea' : L.a), true, 900, -.12); text('RR', .13, .37, .07, L.b, true);
      text(L.num, -.73, .985, .095, L.ink, true); text('RR', .7, .925, .05, L.ink);
      // helmet
      poly(L.helmet, -.5, 1.2, .1, 1.2, .1, 1.5, -.5, 1.5);
      poly(L.b, -.36, 1.27, -.12, 1.33, .02, 1.42, .02, 1.36, -.1, 1.26, -.3, 1.21); poly(L.c, -.3, 1.45, -.05, 1.43, .02, 1.37, -.05, 1.46, -.2, 1.5); poly(L.b, -.32, 1.475, -.12, 1.47, -.05, 1.5, -.3, 1.5);
      if (L.tail) { poly(L.tail, .56, .868, .98, .985, .98, 1.003, .56, .89); } // friends: a flash of the helmet colour on the tail
      g.restore();
    }
}
function paintPatch(g, L) {
    // back patch: uv x .72-.99, v .875-.985
    g.setTransform(1, 0, 0, 1, 0, 0); const X = .715 * 1024, Y = (1 - .99) * 1024, W = .28 * 1024, H = .12 * 1024;
    g.fillStyle = L.back[0]; g.fillRect(X, Y, W, H); g.fillStyle = L.back[1]; if (!L.fit) g.fillRect(X, Y + H - 14, W, 6); g.font = '900 italic 92px "Arial Narrow",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (L.fit) { // any name: sized to the patch, low enough to clear the speed hump
      g.font = '900 italic 76px "Arial Narrow",Arial,sans-serif'; const k = Math.min(1, (W - 76) / Math.max(1, g.measureText(L.name.toUpperCase()).width)); g.translate(X + W / 2, Y + H * .66); g.scale(k, Math.min(1, k * 1.45)); g.fillText(L.name.toUpperCase(), 0, 0); g.setTransform(1, 0, 0, 1, 0, 0); return;
    }
    g.fillText(L.name.toUpperCase(), X + W / 2, Y + H * .47);
}

/* ---------- friends: paint from the bike they chose ---------- */
export const SLOT = ['#f4f6f8', '#ffd21f', '#19d3ff', '#ff4fb8', '#7dff3a', '#ff7a1c']; // helmet, back patch and tail flash: one per place in the room
const css = h => '#' + (h & 0xffffff).toString(16).padStart(6, '0');
const lum = h => (.30 * (h >> 16 & 255) + .59 * (h >> 8 & 255) + .11 * (h & 255)) / 255;
const far3 = (a, b) => Math.abs((a >> 16 & 255) - (b >> 16 & 255)) + Math.abs((a >> 8 & 255) - (b >> 8 & 255)) + Math.abs((a & 255) - (b & 255));
const FINISH = { gloss: [.25, .05, 1, .04], pearl: [.24, .22, 1, .05], chrome: [.2, .72, 1, .04], matte: [.55, .3, .18, .4] }; // roughness, metalness, clearcoat (never 0: that would be another shader), its roughness
// names come from other people: visible letters, digits and a little punctuation, at most 12
export const cleanName = n => [...String(n ?? '').slice(0, 64).normalize('NFC').replace(/[^\p{L}\p{M}\p{N} _.!?'&+-]/gu, '').replace(/\p{M}{3,}/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 12).join('').trim() || 'Rider';
function friendLook(B, name, slot) {
  const c = B.col, tag = SLOT[slot % SLOT.length], tagN = parseInt(tag.slice(1), 16), blade = far3(c.second, c.base) > 150 ? c.second : c.accent, dark = lum(c.base) < .3;
  return {
    name, fit: true, word: B.name.split(' ')[0], num: B.num, a: css(c.base), b: css(blade), c: dark ? '#26282c' : '#101114', helmet: tag, tail: tag, wordInk: dark ? css(c.accent) : lum(blade) > .3 && lum(c.base) > .3 ? '#0c0d10' : css(c.base), ink: dark ? '#f4f6f8' : lum(c.base) > .45 ? '#0c0d10' : '#f4f6f8',
    back: [tag, lum(tagN) > .4 ? '#0c0d10' : '#ffffff'], finish: FINISH[B.finish] || FINISH.gloss,
    pal: { suit: 0x16181c, suit2: lum(c.second) < .12 ? 0x2b2e34 : c.second, accent: lum(c.base) < .12 ? c.accent : c.base, rim: c.rim, pin: c.accent, visor: B.dash },
  };
}

/* ---------- materials ---------- */
function poseHook(mat, pose, uber) { // rider hang-off/tuck deformation, per-vertex roughness/metalness
  mat.onBeforeCompile = sh => {
    sh.uniforms.uPose = { value: pose };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 aW; uniform vec4 uPose;${uber ? 'attribute vec2 aRM; varying vec2 vRM;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += aW.x * uPose.xyz; transformed.x += aW.y * max(0., aW.y * uPose.w);${uber ? ' vRM = aRM;' : ''}`);
    if (uber) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRM;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;');
  };
  mat.customProgramCacheKey = () => 'rival' + (uber ? 'U' : 'P'); return setBlur(mat);
}
function colours(geo, pal, out = new Float32Array(geo.userData.key.length * 3)) { // palette keys -> vertex colours with a little baked occlusion
  const key = geo.userData.key, n = key.length, c = new THREE.Color(), p = geo.attributes.position, nr = geo.attributes.normal, cache = {};
  for (let i = 0; i < n; i++) {
    const k = key[i], q = cache[k] ||= c.setHex(pal[k] ?? COMMON[k] ?? 0xff00ff).toArray(), y = p.getY(i), ao = lerp(.5, 1, smooth(.15, .85, y)) * (1 - .3 * Math.max(0, -nr.getY(i)));
    out[i * 3] = q[0] * ao; out[i * 3 + 1] = q[1] * ao; out[i * 3 + 2] = q[2] * ao;
  }
  return out;
}
const withColours = (geo, pal) => { const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'aW', 'aRM']) g.setAttribute(k, geo.attributes[k]); g.setAttribute('color', new THREE.BufferAttribute(colours(geo, pal), 3)); g.boundingSphere = geo.boundingSphere; return g; };

/* ================================================================== */
export async function create(ctx) {
  const { scene, path, ROAD, state } = ctx;
  const geo = buildBike(), gF = wheel(RF, .06, false), gR = wheel(RR, .098, true);
  for (const g of [geo.paint, geo.body, gF, gR]) g.computeBoundingSphere();
  const glassM = setBlur(new THREE.MeshPhysicalMaterial({ color: 0x0b0e12, roughness: .06, metalness: 0, transparent: true, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.4 }), .5);
  Object.assign(glassM, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  const headM = setBlur(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  // contact shadow: multiplies the road, leaves the blur mask alone
  const blobTex = canvasTex(64, 128, (g, w, h) => { const im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = (x / w - .5) * 2, v = (y / h - .5) * 2, wheelK = Math.exp(-((Math.abs(v) - .62) ** 2) / .012 - u * u / .05) * .5, d = clamp(Math.exp(-(u * u * 2.6 + v ** 4 * 4)) * .8 + wheelK, 0, .9) * smooth(1, .75, Math.abs(v)) * smooth(1, .7, Math.abs(u)); const c = 255 * (1 - d); im.data.set([c, c, c, 255], (y * w + x) * 4); } g.putImageData(im, 0, 0); }, { srgb: false });
  const blobM = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const blobG = new THREE.PlaneGeometry(1.3, 2.4); blobG.rotateX(-Math.PI / 2);
  const TAIL = new THREE.Color(1, .035, .02);

  /* a rig is one bike body in the scene. the boys use the first three; friends may use all five */
  const rigs = [];
  function makeRig(name) {
    const pose = new THREE.Vector4(), root = new THREE.Group(), body = new THREE.Group(); root.add(body); root.name = 'rival-' + name;
    const paintM = poseHook(new THREE.MeshPhysicalMaterial({ map: rigs[0]?.paintM.map || null, clearcoat: 1 }), pose, false);
    const bodyM = poseHook(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), pose, true);
    const tailM = setBlur(new THREE.MeshBasicMaterial({ color: TAIL.clone().multiplyScalar(2.5) }));
    const mesh = (g, m, parent = body, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = cast; parent.add(o); return o; };
    mesh(geo.paint, paintM); const bm = mesh(geo.body, bodyM); mesh(geo.tail, tailM, body, false); mesh(geo.head, headM, body, false);
    const glass = mesh(geo.glass, glassM, body, false); glass.renderOrder = 3;
    const fw = mesh(gF, bodyM, root), rw = mesh(gR, bodyM, root); fw.position.set(0, RF, -WB); rw.position.set(0, RR, WB);
    const blob = mesh(blobG, blobM, scene, false); blob.renderOrder = 1; scene.add(root); const casters = []; root.traverse(o => { if (o.castShadow) casters.push(o); });
    const rig = { root, body, casters, blob, fw, rw, pose, tailM, paintM, bm, skin: null }; rigs.push(rig); return rig;
  }
  const makeSkin = (map, pal, f) => ({ map, f, body: withColours(geo.body, pal), fw: withColours(gF, pal), rw: withColours(gR, pal) });
  function wear(rig, k) { // pointers and numbers only: never a new shader
    if (rig.skin === k) return; rig.skin = k; const m = rig.paintM; m.map = k.map; [m.roughness, m.metalness, m.clearcoat, m.clearcoatRoughness] = k.f; rig.bm.geometry = k.body; rig.fw.geometry = k.fw; rig.rw.geometry = k.rw;
  }
  const entry = (rig, o) => ({
    s: 22, x: 0, speed: 0, len: 2.05, width: .8, lean: 0, wheelie: 0, throttle: 0, brake: 0, rpm: 1300,
    xv: 0, tx: 0, think: 0, wob: 0, wobT: 0, wheelT: 0, delay: 0, acc: 0, tuck: 0, slow: 0, spin: 0, home: 0, fall: 0, down: 0, yaw: 0, hang: 0, side: 1, rig, root: rig.root, body: rig.body, casters: rig.casters, blob: rig.blob, fw: rig.fw, rw: rig.rw, pose: rig.pose, tailM: rig.tailM, ...o,
  });
  const boys = RIDERS.map((L, i) => {
    const rig = makeRig(L.name), r = entry(rig, { name: L.name, color: L.color, L, i, rand: rng(L.seed), bump(dir) { r.xv += dir * 2.4; r.wob = 1; r.wobT = 0; r.think = .5; } });
    r.skin = makeSkin(livery(L), L.pal, [L.rough, L.coat < .5 ? .35 : .05, L.coat, L.coat < .5 ? .4 : .04]); wear(rig, r.skin); return r;
  });
  const riders = boys.slice(); // the same array for ever: other modules hold on to it

  let tailK = 1; // tail-lights burn brighter at night
  /* ---------- placement ---------- */
  const cruise = () => AUTO || state.phase === 'menu';
  const AHEAD = [17, 31, 52, 23, 40], AX = [-1.85, 5.55, 1.85, -5.55, -1.85], CREW = [13, 27, 42];
  function reset(st) {
    tend(st); if (mode === 'live') { for (const r of friends) if (r.player) { calm(r); follow(r, 0); pose(r, 0, st); if (!r.ready) hide(r); } return; }
    if (mode === 'lobby') { for (const r of friends) if (r.player) { ahead(r, st); if (!r.ready) hide(r); } return; }
    const c = cruise();
    boys.forEach((r, i) => {
      r.x = r.tx = c ? AX[i] : [-1.85, 5.55, -5.55][i]; r.s = c ? st.s + AHEAD[i] : [22.4, 21, 24.2][i]; r.speed = c ? st.speed : 0;
      r.xv = r.lean = r.wheelie = r.wheelT = r.wob = r.acc = r.brake = r.slow = r.tuck = 0; r.throttle = c ? .5 : 0; r.think = i * .1; r.delay = 0; r.done = false; r.home = r.tx; r.rand = rng(r.L.seed + ((st.t * 10) | 0));
      pose(r, 0, st);
    });
  }
  function event(n) {
    if (mode !== 'solo') return;
    if (n === 'go') { if (AUTO) riders.forEach((r, i) => { r.speed = state.speed; r.s = state.s + AHEAD[i]; settle(r); }); else riders.forEach(r => { r.delay = .08 + r.rand() * .28; if (r.rand() < r.L.wheel) r.wheelT = 1.1 + r.rand() * 1.1; }); }
  }
  // never start inside a car
  function settle(r) { const cars = ctx.modules.traffic?.vehicles; if (!cars) return; let best = -1, bx = r.x; for (const l of ROAD.LANES) { let g = 60; for (const c of cars) if (Math.abs(c.x - l) < 2.3) { const d = Math.abs(c.s - r.s); if (d < g) g = d; } for (const o of riders) if (o !== r && Math.abs(o.x - l) < 1.5) g = Math.min(g, Math.abs(o.s - r.s)); g -= Math.abs(l - r.x) * 2; if (g > best) { best = g; bx = l; } } r.x = r.tx = bx; }

  /* ---------- driving ---------- */
  // race difficulty, m/s and metres (player tops out at about 82 m/s)
  const DIFF = { pace: 9, push: 5, lead: 100, ease: 8, wait: 250, chase: 8, reel: 6, vmax: 84, defend: 16 };
  const CAND = []; for (let x = -6.475; x <= 6.5; x += .925) CAND.push(x);
  // clear distance along the corridor between x0 and x1 ; blockV gets the blocker's speed
  let blockV = 0, minDs = -99; // minDs: when following, ignore whatever is level with or behind us
  const hit = (r, c, x0, x1, pad, far) => {
    if (c === r) return far; const ds = c.s - r.s, hl = c.len / 2 + 1.05; if (ds < -hl - 1 || ds < minDs || ds - hl > far) return far;
    const half = c.width / 2 + pad; if (c.x + half < Math.min(x0, x1) || c.x - half > Math.max(x0, x1)) return far;
    blockV = c.speed; return Math.max(-1, ds - hl);
  };
  const me = { s: 0, x: 0, speed: 0, len: 2.05, width: .8 };
  function scan(r, cars, x0, x1, pad, far) { let d = far; blockV = 99; for (let i = 0; i < cars.length; i++) d = Math.min(d, hit(r, cars[i], x0, x1, pad, d)); for (let i = 0; i < riders.length; i++) d = Math.min(d, hit(r, riders[i], x0, x1, pad - .1, d)); return Math.min(d, hit(r, me, x0, x1, pad, d)); }
  const NONE = [];
  const L_def = r => .5 + r.L.weave * .5;
  function choose(r, cars, st) {
    let best = -1e9, bx = r.x; const look = 40 + r.speed * 2.2;
    const kv = path.curv(r.s + 60);
    for (let i = 0; i < CAND.length; i++) {
      const cx = CAND[i], split = Math.abs(((cx + 7.4) % 3.7) - 1.85) > .6;
      const t = Math.abs(cx - r.x) / (2.4 + r.speed * .07), near = scan(r, cars, r.x, cx, .55, 90); // must cross without touching anything alongside
      if (Math.abs(cx - r.x) > .5 && near < Math.max(1.5, (r.speed - blockV) * t * .9)) continue;
      const free = scan(r, cars, cx, cx, .5, look), bv = blockV;
      let sc = Math.min(free, look) + (free < look ? bv * .6 : 40) - Math.abs(cx - r.x) * (split ? 5 : 3.2) - (split ? 26 : 0) + r.rand() * 9 * r.L.weave + (Math.abs(cx - r.tx) < .3 ? 9 : 0) + cx * Math.sign(kv) * Math.min(1, Math.abs(kv) * 900) * 1.1;
      if (cruise() || st.mode === 'free') sc -= Math.abs(cx - r.home) * 1.5;
      else if (r.s > st.s + 3 && r.s < st.s + 32) sc += DIFF.defend * L_def(r) * Math.max(0, 1 - Math.abs(cx - st.x) / 1.6); // shut the door on you
      if (sc > best) { best = sc; bx = cx; }
    }
    r.tx = bx + (r.rand() - .5) * .35;
  }
  function rejoin(r, st, cars) { const s = st.s - 38 - r.i * 7; for (const l of ROAD.LANES) { let ok = true; for (const c of cars) if (Math.abs(c.x - l) < 2.3 && Math.abs(c.s - s) < 22) ok = false; for (const o of riders) if (o !== r && Math.abs(o.x - l) < 1.2 && Math.abs(o.s - s) < 5) ok = false; if (ok) { r.s = s; r.x = r.tx = l; r.xv = 0; r.speed = st.speed + 4; return; } } }
  function wanted(r, st) {
    const gap = r.s - st.s, L = r.L, wave = Math.sin(st.t * .21 + r.i * 2.1) * 3 + Math.sin(st.t * .083 + r.i * 4) * 2.5;
    if (cruise()) return clamp(st.speed + (AHEAD[r.i] + Math.sin(st.t * .33 + r.i * 2) * 5 - gap) * .35, st.speed * .6, st.speed + 14);
    if (st.mode === 'free') return clamp(st.speed + (CREW[r.i] + Math.sin(st.t * .17 + r.i * 2.3) * 17 - gap) * .3, Math.max(6, st.speed * .55), Math.max(20, Math.min(80, st.speed + 16)));
    if (st.phase === 'finish' || r.s > 20 + st.raceLen + 40) return st.phase === 'finish' ? Math.max(17, 36 - (st.t - (r.finT ||= st.t)) * 3) : 40;
    r.finT = 0;
    const left = 20 + st.raceLen - r.s, D = DIFF;
    let v = L.base + D.pace + wave + 13 * smooth(18, 8, st.raceTime || 0); // hard charge off the line
    v += D.push * smooth(1500, 700, left);                                  // everything they have in the last kilometre
    if (gap > D.lead) v -= Math.min(D.ease, (gap - D.lead) * .06);          // a small lead is theirs to keep
    if (gap > D.wait) v = Math.max(34, Math.min(v, st.speed * .95));        // only a huge one makes them sit up
    if (gap < -12) v += Math.min(D.chase, (-gap - 12) * .12);               // slipstream and chase
    if (gap < -90) v = Math.max(v, Math.min(D.vmax, st.speed + D.reel + (-gap - 90) * .05));
    return Math.min(v, D.vmax);
  }
  function drive(r, dt, st, cars) {
    if (st.phase === 'countdown') { r.speed = 0; r.throttle = damp(r.throttle, Math.sin(st.t * 5 + r.i * 2) > .2 ? .7 : 0, 8, dt); r.rpm = damp(r.rpm, 1500 + r.throttle * 9000, 7, dt); return; }
    if (r.delay > 0) { r.delay -= dt; return; }
    r.think -= dt; const v = r.speed;
    minDs = .4; let ahead = scan(r, cars, r.x, r.tx, .5, 30 + v * 2.4), bv = blockV; minDs = -99;
    if (r.think <= 0 || (ahead < v * 1.1 && r.think < .3)) { r.think = .45 + r.rand() * .5; choose(r, cars, st); minDs = .4; ahead = scan(r, cars, r.x, r.tx, .5, 30 + v * 2.4); bv = blockV; minDs = -99; }
    if (r.s < st.s - 170 && st.mode === 'free' || cruise() && r.s < st.s - 60) rejoin(r, st, cars); // crew never gets lost; happens out of sight behind you
    let tgt = wanted(r, st);
    if (ahead < 30 + v * 2.4) tgt = Math.min(tgt, Math.sqrt(bv * bv + 2 * (r.s < st.s - 60 ? 9.5 : 8.5) * Math.max(0, ahead - 2.5)) - (ahead < 2.5 ? 2 : 0));
    const err = tgt - v, pull = Math.min(r.L.launch, 560 / Math.max(v, 8)); let a = err > 0 ? Math.min(pull, err * 2.2) : Math.max(-11, err * (err < -3 ? 2.6 : 1.1));
    r.acc = damp(r.acc, a, 9, dt); r.speed = Math.max(0, v + r.acc * dt); r.throttle = damp(r.throttle, clamp(.35 + a * .12, 0, 1), 8, dt);
    r.brake = damp(r.brake, a < -3 ? 1 : 0, 14, dt);
    // out of slow sections: loft the front
    if (v < 30) r.slow = 1; if (r.slow && v > 31 && r.acc > 4) { r.slow = 0; if (r.rand() < r.L.wheel) r.wheelT = 1 + r.rand() * 1.4; }
    r.wheelT -= dt; r.wheelie = damp(r.wheelie, r.wheelT > 0 && r.acc > 1.5 ? .3 + Math.sin(st.t * 2 + r.i) * .04 : clamp(r.acc * .002, 0, .02), r.wheelT > 0 ? 2.4 : 4, dt);
    // lateral
    const auth = smooth(0, 9, v), vm = (2.2 + v * .06) * auth, want = clamp((r.tx - r.x) * 1.7, -vm, vm), ax = (want - r.xv) * 3.6;
    r.xv += ax * dt; let nx = clamp(r.x + r.xv * dt, ROAD.LEFT_WALL + .7, ROAD.RIGHT_WALL - .7), ns = r.s + r.speed * dt;
    // hard guarantee: never overlap a vehicle
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i], hl = c.len / 2 + 1.0, hw = c.width / 2 + .42, ds = c.s - ns, dx = nx - c.x; if (Math.abs(ds) >= hl || Math.abs(dx) >= hw) continue;
      const wasBeside = Math.abs(r.x - c.x) >= hw - .12 || hl - Math.abs(ds) > 1.2;
      if (wasBeside) { const sd = Math.sign(r.x - c.x) || 1; nx = c.x + sd * hw; r.xv = sd * Math.max(0, sd * r.xv); r.think = Math.min(r.think, .1); }
      else if (ds > 0) { ns = c.s - hl; r.speed = Math.min(r.speed, c.speed); r.think = Math.min(r.think, .1); }
      else ns = c.s + hl;
    }
    r.x = nx; r.s = ns;
    const k = path.curv(r.s); r.lean = damp(r.lean, clamp(Math.atan((v * v * k + ax * .85) / 9.81) + r.xv * .018 * auth, -.88, .88), 7, dt);
    const ratio = [36, 48, 59, 68, 77, 88], sp = r.speed; let gr = 0; while (gr < 5 && sp / ratio[gr] > .9) gr++; r.rpm = damp(r.rpm, Math.max(1500, sp / ratio[gr] * 14000), 16, dt);
  }

  /* ---------- pose ---------- */
  const eul = new THREE.Euler(), qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), v3 = V(), piv = V(0, 0, WB);
  function pose(r, dt, st) {
    const v = r.speed, t = st.t; r.wobT += dt; r.wob = Math.max(0, r.wob - dt * 1.1); const wob = r.wob * r.wob * Math.sin(r.wobT * 24), buzz = Math.sin(t * 83 + r.i) * .0006 + (Math.sin(t * 15.1 + r.i * 2) + Math.sin(t * 27.3 + r.i)) * v * .00004;
    path.pos(r.s, r.x, 0, r.root.position);
    eul.set(Math.atan(path.grade(r.s)), -path.heading(r.s) - Math.atan2(r.xv, Math.max(v, 6)) * .8 + wob * .05 + r.yaw, 0, 'YXZ'); qA.setFromEuler(eul);
    r.blob.position.copy(r.root.position); r.blob.position.y += .025; r.blob.quaternion.copy(qA);
    const lean = r.lean + wob * .13; eul.set(Math.max(0, r.wheelie), 0, -lean, 'ZYX'); qB.setFromEuler(eul); r.root.quaternion.copy(qA).multiply(qB);
    v3.copy(piv).applyQuaternion(qB); v3.set(-v3.x, -v3.y, WB - v3.z).applyQuaternion(qA); r.root.position.add(v3); r.root.position.y += .21 * r.down;
    r.body.position.y = buzz - .004; r.body.rotation.x = clamp(r.acc * .0022, -.018, .014);
    r.spin += v * dt * (1 - r.down); r.fw.rotation.x = -(r.spin / RF) % (Math.PI * 2); r.rw.rotation.x = -(r.spin / RR) % (Math.PI * 2);
    r.tuck = damp(r.tuck, st.phase === 'countdown' ? -.9 : clamp(smooth(22, 55, v) * 1.1 - r.brake * .8 - r.wheelie * 1.2 - .1, -1, 1), 3, dt || 1);
    // rider: slides off to the inside, tucks behind the screen, sits up under braking
    const hang = r.down ? r.hang : lean; r.pose.set(hang * .16 + wob * .03, -.085 * r.tuck + buzz * 1.5 + Math.sin(t * 1.3 + r.i) * .003, -.06 * r.tuck, hang * .22);
    const flash = r.brake > .3 ? 9.5 + 2.5 * Math.sign(Math.sin(t * 50)) * (r.brake < .95 ? 1 : 0) : 2.6 * tailK; r.tailM.color.copy(TAIL).multiplyScalar(flash);
    const d = r.s - st.s; r.root.visible = d > -9 && d < 900; r.blob.visible = d > -9 && d < 170; const sh = d < 75; if (r.casters[0].castShadow !== sh) for (const c of r.casters) c.castShadow = sh;
  }

  /* ---------- friends ---------- */
  const friends = [], jobs = []; let mode = 'solo', cv = null; // solo | lobby (friends cruise in the menu) | live (shared ride)
  const fin = (v, d) => (Number.isFinite(v) ? v : d);
  function makeFriend(i) { // the body exists from the moment we enter a room; its paint is made when somebody takes it
    const rig = rigs[i] || makeRig('friend-' + i), r = entry(rig, { name: '', color: SLOT[i], player: null, i, slot: -1, L: { ...RIDERS[i % 3], seed: 41 + i * 13 }, rand: rng(41 + i * 13), skin: makeSkin(null, {}, FINISH.gloss), ready: false, pName: null, pBike: null, voice: null, step: 0, look: null, bump() { r.wob = 1; r.wobT = 0; } });
    if (!boys[i]) { rig.root.visible = rig.blob.visible = false; } friends.push(r);
  }
  function calm(r) { r.xv = r.lean = r.wheelie = r.wheelT = r.wob = r.acc = r.brake = r.slow = r.tuck = r.fall = r.down = r.yaw = r.hang = r.delay = 0; r.finT = 0; }
  function ahead(r, st) { calm(r); r.x = r.tx = r.home = AX[r.i]; r.s = st.s + AHEAD[r.i]; r.speed = st.speed; r.throttle = .5; r.think = r.i * .1; settle(r); pose(r, 0, st); }
  // one small step per frame, so painting a late guest does not cost a frame while others ride
  function paint(r) {
    const k = r.look, g = cv ||= document.createElement('canvas').getContext('2d'); if (g.canvas.width !== 1024) g.canvas.width = g.canvas.height = 1024;
    switch (r.step++) {
      case 0: g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 1024, 1024); paintSide(g, k, 0); return false;
      case 1: paintSide(g, k, 1); paintPatch(g, k); return false;
      case 2: { // the canvas is shared, so the old picture is only replaced on the card; nothing piles up
        if (!r.skin.map) { const t = r.skin.map = new THREE.CanvasTexture(g.canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; }
        r.skin.map.needsUpdate = true; ctx.renderer.initTexture(r.skin.map); return false; }
      case 3: colours(geo.body, k.pal, r.skin.body.attributes.color.array); r.skin.body.attributes.color.needsUpdate = true; return false;
      default: for (const [q, w] of [[gF, 'fw'], [gR, 'rw']]) { colours(q, k.pal, r.skin[w].attributes.color.array); r.skin[w].attributes.color.needsUpdate = true; }
        if (r.rig.skin === r.skin) r.rig.skin = null; r.skin.f = k.finish; r.ready = true; r.look = null; return true;
    }
  }
  function freeSlot(p, net) { const at = Math.max(0, net.players?.indexOf(p) ?? 0); for (let j = 0; j < SLOT.length; j++) { const q = (at + j) % SLOT.length; let used = false; for (const o of friends) if (o.player && o.slot === q) used = true; if (!used) return q; } return at % SLOT.length; }
  const hide = r => { r.root.visible = r.blob.visible = false; }; // never drawn without its paint: a missing map would be another shader
  function drop(r) { r.player = null; r.slot = -1; r.ready = false; r.pName = r.pBike = null; const j = jobs.indexOf(r); if (j >= 0) jobs.splice(j, 1); if (r.rig.skin === r.skin) r.root.visible = r.blob.visible = false; }
  function tend(st) { // who is here, who rides, who needs paint. runs every frame, allocates only when something changed
    const net = ctx.net, on = !!net && net.status === 'on', live = !!net?.live, rem = net?.remotes;
    for (let i = 0; i < friends.length; i++) { const r = friends[i]; if (r.player && (!on && !live || rem.indexOf(r.player) < 0)) drop(r); }
    if (on || live) {
      if (friends.length < 5 && (!live || st.phase !== 'ride' || friends.length < rem.length)) makeFriend(friends.length);
      for (let i = 0; i < rem.length; i++) {
        const p = rem[i]; let r = null; for (let j = 0; j < friends.length; j++) if (friends[j].player === p) r = friends[j];
        if (!r) { for (let j = friends.length - 1; j >= 0; j--) if (!friends[j].player) r = friends[j]; if (!r) continue; r.slot = freeSlot(p, net); r.player = p; r.color = SLOT[r.slot]; calm(r); if (mode === 'lobby') ahead(r, st); }
        if (p.name !== r.pName || p.bike !== r.pBike) {
          r.pName = p.name; r.pBike = p.bike; const B = ctx.bikes.byId(p.bike); r.name = cleanName(p.name); r.voice = { pitch: B.sound.pitch, growl: B.sound.growl }; r.look = friendLook(B, r.name, r.slot); r.step = 0;
          if (jobs.indexOf(r) < 0) jobs.push(r);
        }
      }
      if (jobs.length && paint(jobs[0])) jobs.shift();
    } else if (cv && cv.canvas.width > 1 && mode === 'solo') { for (const r of friends) r.skin.map?.dispose(); cv.canvas.width = cv.canvas.height = 1; } // left the room: give the memory back
    let any = false; for (let i = 0; i < friends.length; i++) if (friends[i].player && friends[i].ready) any = true;
    const want = live ? 'live' : on && any && (st.phase === 'menu' || st.phase === 'garage') ? 'lobby' : 'solo', was = mode; mode = want;
    let n = 0;
    if (mode === 'solo') { for (; n < 3; n++) riders[n] = boys[n]; }
    else for (let i = 0; i < friends.length; i++) { const r = friends[i], p = r.player; if (p && (mode === 'live' ? p.in === true && p.phase !== 'paused' : r.ready)) riders[n++] = r; }
    if (riders.length !== n) riders.length = n;
    for (let i = 0; i < rigs.length; i++) { // dress every body for whoever sits on it, hide the empty ones
      const rig = rigs[i]; let r = null; for (let j = 0; j < n; j++) if (riders[j].rig === rig) r = riders[j];
      if (r && (!r.player || r.ready)) wear(rig, r.skin); else rig.root.visible = rig.blob.visible = false;
    }
    return was !== mode;
  }
  function follow(r, dt) { // net.js has already smoothed these
    const p = r.player, crash = p.phase === 'crash'; r.s = fin(p.s, r.s); r.x = clamp(fin(p.x, r.x), ROAD.LEFT_WALL, ROAD.RIGHT_WALL); r.xv = clamp(fin(p.xv, 0), -30, 30); r.speed = clamp(fin(p.speed, 0), 0, 130);
    r.wheelie = clamp(fin(p.wheelie, 0), -.1, .8); r.throttle = crash ? 0 : clamp(fin(p.throttle, 0), 0, 1); r.brake = clamp(fin(p.brake, 0), 0, 1); r.rpm = clamp(fin(p.rpm, 1300), 900, 14500); r.tx = r.x;
    r.acc = damp(r.acc, crash ? 0 : r.throttle * 6 - r.brake * 11, 9, dt); const lean = clamp(fin(p.lean, 0), -.9, .9);
    if (crash) { if (!r.fall) { r.side = Math.sign(Math.abs(lean) > .04 ? lean : r.xv) || (r.x > 1.85 ? 1 : -1); r.hang = lean; } r.fall = Math.min(1, r.fall + dt / .42); r.down = r.fall * r.fall; r.yaw -= r.side * dt * 1.15 * Math.min(1, r.speed / 14); }
    else if (r.fall) { r.fall = Math.max(0, r.fall - dt / .6); r.down = smooth(0, 1, r.fall); r.yaw = r.fall ? damp(r.yaw, 0, 7, dt) : 0; }
    r.lean = lerp(lean, r.side * 1.36, r.down); if (r.down) r.wheelie *= 1 - r.down; // r.lean is the true angle, so the night glow stays on the tail lamp
  }
  function update(dt, st) {
    if (!(dt > 0)) dt = 0; // the first animation frame can carry a negative step
    const cars = ctx.modules.traffic?.vehicles || NONE; me.s = st.s; me.x = st.x; me.speed = st.speed;
    if (ctx.net || mode !== 'solo') { if (tend(st)) { reset(st); if (mode === 'solo' && (st.phase === 'ride' || st.phase === 'crash')) for (const r of boys) { r.s = st.s + AHEAD[r.i]; r.speed = st.speed; settle(r); } } } // the room closed under us: the boys take over
    if (mode === 'live') { for (let i = 0; i < riders.length; i++) { const r = riders[i]; follow(r, dt); pose(r, dt, st); if (!r.ready) hide(r); } return; }
    for (let i = 0; i < riders.length; i++) { drive(riders[i], dt, st, cars); pose(riders[i], dt, st); }
  }
  function setTheme(t) { headM.color.setRGB(1, .97, .9).multiplyScalar(t === 'night' ? 9 : t !== 'day' ? 6 : 2.4); tailK = t === 'night' ? 1.8 : 1; }
  setTheme(state.theme); reset(state);
  const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const info = { drawCalls: 8, tris: Math.round(tris(geo.paint) + tris(geo.body) + tris(geo.glass) + tris(geo.tail) + tris(geo.head) + tris(gF) + tris(gR) + 2) };
  return { riders, info, update, reset, event, setTheme };
}
