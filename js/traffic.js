// Highway traffic: procedural lofted cars, one instanced uber-material, lane simulation.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, damp, lerp, smooth, rng, canvasTex } from './util.js';

/* ============================== geometry kit ============================== */
// piecewise monotone curve through [[x,y],...]
function curve(pts) {
  const n = pts.length, m = [], d = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return x => {
    if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}
// surface descriptors: c = linear albedo, m = [paint mask, roughness, metalness, type]
// type 0 plain, 1 body (atlas detail projected), 2 plate, 3 red lamp, 4 white lamp, 5 amber lamp
const S = (r, g, b, rough, metal = 0, type = 0, paint = 0) => ({ c: [r, g, b], m: [paint, rough, metal, type] });
const BODY = S(.5, .5, .5, .35, 0, 1, 1), PAINT = S(.5, .5, .5, .35, 0, 0, 1), WELL = S(.004, .004, .004, 1), PLASTIC = S(.018, .018, .019, .55), RUBBER = S(.016, .016, .017, .82),
  CHROME = S(.7, .71, .73, .16, 1), RIM = S(.5, .51, .53, .3, .85), RIMD = S(.15, .15, .16, .32, .75), DISC = S(.22, .21, .2, .45, .8), STEEL = S(.09, .09, .095, .6, .5), PLATE = S(.8, .8, .8, .5, 0, 2),
  CARGO = S(.5, .5, .5, .42, 0, 6, 1), RED = S(.2, .006, .008, .1, 0, 3), WHITE = S(.6, .6, .62, .1, 0, 4), AMBER = S(.4, .12, .01, .1, 0, 5), ALU = S(.55, .56, .57, .42, .75), BIN = S(.6, .6, .6, .5);

class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.w = []; this.u = []; this.i = []; this.wh = [0, 0]; }
  get nv() { return this.p.length / 3; }
  // grids: [{nu,nv,pts:Float array of vec3 (nv rows of nu),mat | mat(u,v)}]; normals are welded across all of them
  group(grids) {
    const acc = new Map(), key = (x, y, z) => ((x * 2000 + 40000) | 0) + '_' + ((y * 2000 + 20) | 0) + '_' + ((z * 2000 + 40000) | 0);
    const base = this.nv, keys = [];
    for (const g of grids) {
      const b = this.nv, P = g.pts, nU = g.closed ? g.nu : g.nu - 1;
      for (let j = 0; j < P.length; j += 3) { this.p.push(P[j], P[j + 1], P[j + 2]); this.n.push(0, 0, 0); this.c.push(...g.mat.c); this.m.push(...g.mat.m); this.w.push(...this.wh); this.u.push(0, 0); const k = key(P[j], P[j + 1], P[j + 2]); keys.push(k); if (!acc.has(k)) acc.set(k, [0, 0, 0]); }
      for (let v = 0; v < g.nv - 1; v++) for (let u = 0; u < nU; u++) {
        const a = v * g.nu + u, c = v * g.nu + (u + 1) % g.nu, d = a + g.nu, e = c + g.nu;
        for (const [q, r, s] of [[a, d, c], [c, d, e]]) {
          const X = q * 3, Y = r * 3, Z = s * 3, ux = P[Y] - P[X], uy = P[Y + 1] - P[X + 1], uz = P[Y + 2] - P[X + 2], vx = P[Z] - P[X], vy = P[Z + 1] - P[X + 1], vz = P[Z + 2] - P[X + 2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (nx * nx + ny * ny + nz * nz < 1e-14) continue;
          this.i.push(b + q, b + r, b + s);
          for (const t of [q, r, s]) { const A = acc.get(keys[b - base + t]); A[0] += nx; A[1] += ny; A[2] += nz; }
        }
      }
    }
    for (let j = 0; j < keys.length; j++) { const A = acc.get(keys[j]), l = Math.hypot(...A) || 1; const o = (base + j) * 3; this.n[o] = A[0] / l; this.n[o + 1] = A[1] / l; this.n[o + 2] = A[2] / l; }
  }
  add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    M4.compose(V1.set(x, y, z), Q1.setFromEuler(E1.set(rx, ry, rz)), V2.set(sx, sy, sz)); N3.getNormalMatrix(M4);
    const b = this.nv, P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv;
    for (let j = 0; j < P.count; j++) {
      V1.fromBufferAttribute(P, j).applyMatrix4(M4); V2.fromBufferAttribute(N, j).applyMatrix3(N3).normalize();
      this.p.push(V1.x, V1.y, V1.z); this.n.push(V2.x, V2.y, V2.z); this.c.push(...mat.c); this.m.push(...mat.m); this.w.push(...this.wh); this.u.push(U ? U.getX(j) : 0, U ? U.getY(j) : 0);
    }
    if (geo.index) for (let j = 0; j < geo.index.count; j++) this.i.push(b + geo.index.getX(j)); else for (let j = 0; j < P.count; j++) this.i.push(b + j);
  }
  box(w, h, d, mat, x, y, z, r = 0, rx = 0, ry = 0, rz = 0) { if (!this.hi && Math.max(w, h, d) < .28 && mat.m[3] < 1) return; this.add(r && this.hi && mat !== STEEL && mat !== RUBBER ? new RoundedBoxGeometry(w, h, d, r > .03 ? 2 : 1, r) : new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz); }
  cyl(r, len, mat, x, y, z, axis = 'z', seg = 12, r2 = r, open = false) { this.add(new THREE.CylinderGeometry(r2, r, len, seg, 1, open), mat, x, y, z, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? -Math.PI / 2 : 0); }
  build() {
    const g = new THREE.BufferGeometry(), f = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    f('position', this.p, 3); f('normal', this.n, 3); f('aCo', this.c, 3); f('aMt', this.m, 4); f('aWh', this.w, 2); f('aUv', this.u, 2); g.setIndex(this.i); return g;
  }
}
const M4 = new THREE.Matrix4(), N3 = new THREE.Matrix3(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E1 = new THREE.Euler();

// rounded-rectangle plan outline (closed loop, starts front centre, goes via +x). Returns [{x,z,nx,nz}] with loop.half = index of the rear centre
function outline(W, zF, zR, rF, rR, bF, bR, st, nE, nC) {
  const h = [], push = (x, z) => h.push({ x, z });
  for (let i = 0; i < nE; i++) { const x = (W - rF[0]) * i / nE; push(x, zF + bF * (x / (W - rF[0])) ** 2); }
  for (let i = 0; i <= nC; i++) { const a = i / nC * Math.PI / 2; push(W - rF[0] + rF[0] * Math.sin(a), zF + bF + rF[1] * (1 - Math.cos(a))); }
  const a = zF + bF + rF[1], b = zR - bR - rR[1];
  if (typeof st === 'number') for (let i = 1; i < st; i++) push(W, lerp(a, b, i / st)); else for (const z of st) if (z > a + .02 && z < b - .02) push(W, z);
  for (let i = 0; i <= nC; i++) { const q = i / nC * Math.PI / 2; push(W - rR[0] + rR[0] * Math.cos(q), zR - bR - rR[1] * (1 - Math.sin(q))); }
  for (let i = nE - 1; i >= 0; i--) { const x = (W - rR[0]) * i / nE; push(x, zR - bR * (x / (W - rR[0])) ** 2); }
  const H = h.length - 1, L = h.slice(); for (let i = H - 1; i > 0; i--) L.push({ x: -h[i].x, z: h[i].z });
  for (let i = 0; i < L.length; i++) { const p = L[(i + L.length - 1) % L.length], n = L[(i + 1) % L.length], tx = n.x - p.x, tz = n.z - p.z, l = Math.hypot(tx, tz) || 1; L[i].nx = tz / l; L[i].nz = -tx / l; }
  L.half = H; return L;
}
// cap a ring (array of xyz for a loop) with a crowned surface
function cap(ring, half, nx, crown, mat) {
  const N = ring.length / 3, pts = [];
  for (let k = 0; k <= half; k++) {
    const r = k * 3, l = ((N - k) % N) * 3;
    for (let j = 0; j <= nx; j++) { const t = j / nx, u = 2 * t - 1, x = lerp(ring[l], ring[r], t), z = lerp(ring[l + 2], ring[r + 2], t); pts.push(x, lerp(ring[l + 1], ring[r + 1], t) + crown(z) * (1 - u * u) * Math.min(1, Math.abs(ring[r]) * 3), z); }
  }
  return { nu: nx + 1, nv: half + 1, pts, mat };
}

// lower body: rounded plan outline pulled through vertical width / front / rear profiles, wheel arches cut from the bottom edge
function hull(G, s, hi) {
  const Ra = s.ra, st = [], top = curve(s.top), wid = curve(s.wid), fi = curve(s.front), ri = curve(s.rear), nA = hi ? 10 : 3;
  for (const za of s.arch) { st.push(za - Ra - .012, za + Ra + .012); for (let i = 0; i <= nA; i++) st.push(za - Ra * Math.cos(Math.PI * i / nA)); }
  st.sort((a, b) => a - b); const gap = hi ? .4 : 1.2, all = [], ends = [s.zF + s.bF + s.rF[1], ...st, s.zR - s.bR - s.rR[1]];
  for (let i = 0; i < ends.length - 1; i++) { if (i) all.push(ends[i]); const n = Math.floor((ends[i + 1] - ends[i]) / gap); for (let j = 1; j <= n; j++) all.push(lerp(ends[i], ends[i + 1], j / (n + 1))); }
  const O = outline(s.W, s.zF, s.zR, s.rF, s.rR, s.bF, s.bR, all, hi ? 4 : 1, hi ? 5 : 2), N = O.length;
  const zA = s.arch.length ? s.arch[0] - Ra : s.zF + .9, zB = s.arch.length ? s.arch[s.arch.length - 1] + Ra : s.zR - .9;
  const bot = o => { const f = 1 - smooth(s.zF, s.zF + .5, o.z), r = smooth(s.zR - .5, s.zR, o.z); let y = lerp(lerp(s.sill, s.sillF ?? s.sill, f), s.sillR ?? s.sill, r); for (const za of s.arch) { const d = Math.abs(o.z - za); if (d <= Ra + 1e-4) y = Math.max(y, s.wr + Math.sqrt(Math.max(0, Ra * Ra - d * d))); } return y; };
  const at = (o, y, inset, out) => {
    const wf = 1 - smooth(s.zF, zA, o.z), wr = smooth(zB, s.zR, o.z); let w = wid(y) * (1 - (s.taper ?? .05) * (o.z < (s.zF + s.zR) / 2 ? smooth((s.zF + s.zR) / 2, s.zF, o.z) : smooth((s.zF + s.zR) / 2, s.zR, o.z)) ** 2), x = o.x * w, z = o.z + fi(y) * wf - ri(y) * wr;
    if (Math.abs(o.nx) > .9) for (const za of s.arch) { const d = Math.hypot(o.z - za, y - s.wr) - Ra; if (d < .15) x += Math.sign(o.x) * (s.flare ?? .02) * (1 - Math.max(0, d) / .15) ** 2; }
    out.push(x - o.nx * inset, y, z - o.nz * inset);
  };
  const lev = hi ? [0, .06, .15, .25, .35, .45, .55, .64, .73, .82, .91, 1] : [0, .25, .5, .75, 1], rd = s.rnd ?? .05, pts = [], last = [];
  for (const v of lev) for (const o of O) { const b = bot(o), t = top(o.z) - rd; at(o, lerp(b, t, v), 0, pts); }
  const nr = hi ? 3 : 1; for (let i = 1; i <= nr; i++) { const a = i / nr * Math.PI / 2; for (const o of O) { const t = top(o.z); at(o, t - rd * (1 - Math.sin(a)), rd * (1 - Math.cos(a)), i === nr ? last : pts); } }
  pts.push(...last); const cr = curve(s.crown || [[s.zF, .015], [s.zF + 1, .05], [s.zR, .02]]), sk = { nu: N, nv: lev.length + nr, pts, mat: BODY, closed: true };
  const lid = cap(last, O.half, hi ? 6 : 2, cr, s.lid || BODY); if (s.lid) { G.group([sk]); G.group([lid]); } else G.group([sk, lid]);
  // dark wheel-well / underside return
  const w = [], w2 = []; for (const o of O) { const b = bot(o); at(o, b, .004, w); at(o, b + .004, .3, w2); }
  G.group([{ nu: N, nv: 2, pts: [...w2, ...w], mat: WELL, closed: true }]);
  const bz = s.nose ?? s.zF + .25; G.box(s.W * 2 - .62, s.wr * 2 + .05 - s.sill, s.zR - .25 - bz, WELL, 0, s.sill + .02 + (s.wr * 2 + .05 - s.sill) / 2, (bz + s.zR - .25) / 2);
  if (s.nose) G.box(s.W * 2 - .62, .24, s.nose - s.zF - .5, WELL, 0, s.sill + .14, (s.nose + s.zF + .5) / 2);
  s.hullTop = top; s.hullW = y => wid(y) * s.W;
}
// greenhouse: base outline lofted to the roof outline, rounded into a crowned roof
function cabin(G, c, hi) {
  const nl = hi ? 6 : 2, nr = hi ? 4 : 1, pts = [], rd = c.rnd ?? .08; let O, last = [];
  const ring = (t, inset, y, out) => {
    const q = Math.sin(Math.PI * t), W = lerp(c.wb, c.wt, t) + (c.bulge ?? .03) * q;
    O = outline(W, lerp(c.z0b, c.z0t, t) - (c.bz0 ?? .03) * q, lerp(c.z1b, c.z1t, t) + (c.bz1 ?? .03) * q, c.rF || [.3, .22], c.rR || [.2, .2], c.bF ?? .1, c.bR ?? .06, hi ? 6 : 1, hi ? 3 : 1, hi ? 4 : 1);
    for (const o of O) out.push(o.x - o.nx * inset, y, o.z - o.nz * inset);
  };
  for (let i = 0; i <= nl; i++) ring(i / nl, 0, lerp(c.yb, c.yr - rd, i / nl), pts);
  for (let i = 1; i <= nr; i++) { const a = i / nr * Math.PI / 2; ring(1, rd * 1.5 * (1 - Math.cos(a)), c.yr - rd * (1 - Math.sin(a)), i === nr ? last : pts); }
  pts.push(...last); const zm = (c.z0t + c.z1t) / 2, hl = Math.abs(c.z1t - c.z0t) / 2;
  G.group([{ nu: O.length, nv: nl + 1 + nr, pts, mat: BODY, closed: true }, cap(last, O.half, hi ? 6 : 2, z => (c.crown ?? .045) * (1 - Math.min(1, Math.abs(z - zm) / hl) ** 2 * .75), BODY)]);
}
function wheel(G, x, r, z, w, hi, style = 0) {
  const sd = Math.sign(x), seg = hi ? 18 : 8, rr = r * (style === 2 ? .6 : .69), lathe = (prof, mat) => {
    const pts = [], n = prof.length, g = []; const P = sd > 0 ? prof : prof;
    for (const [dx, rad] of P) for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; pts.push(x + sd * dx, r + Math.sin(a) * rad, z + Math.cos(a) * rad * sd); }
    G.group([{ nu: seg, nv: n, pts, mat, closed: true }]);
  };
  const v0 = G.nv, done = () => { for (let i = v0; i < G.nv; i++) { G.u[i * 2] = Math.max(0, (Math.abs(x) + w / 2 - Math.abs(G.p[i * 3])) / .12); G.u[i * 2 + 1] = Math.hypot(G.p[i * 3 + 1] - r, G.p[i * 3 + 2] - z) / r; } };
  G.wh = [r, z];
  const h = w / 2;
  if (!hi) { lathe([[-h, r * .8], [-h + .02, r], [h - .02, r], [h, rr]], RUBBER); lathe([[h - .005, rr], [h - .03, .01]], style === 1 ? RIMD : S(.2, .2, .21, .4, .6)); G.wh = [0, 0]; done(); return; }
  lathe([[-h, r * .7], [-h, r * .93], [-h + .035, r], [h - .035, r], [h - .008, r * .955], [h, r * .86], [h - .012, rr]], RUBBER);
  if (style === 2) { // commercial steel wheel, deep dish
    lathe([[h - .012, rr], [h - .03, rr * .95], [h - .1, rr * .86], [h - .12, rr * .5], [h - .02, rr * .42], [h - .01, .01]], ALU);
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; G.cyl(.02, .02, WELL, x + sd * (h - .1), r + Math.sin(a) * rr * .68, z + Math.cos(a) * rr * .68, 'x', 6); }
  } else {
    lathe([[h - .012, rr], [h - .004, rr * .975], [h - .03, rr * .93], [h - .1, rr * .9]], style === 1 ? RIMD : RIM);
    lathe([[h - .1, rr * .92], [h - .11, .02]], WELL); lathe([[h - .092, rr * .72], [h - .09, rr * .3]], DISC);
    const n = style === 3 ? 7 : 5, m = style === 1 ? RIMD : RIM;
    for (let i = 0; i < n; i++) for (const o of (style === 3 ? [0] : [-.17, .17])) { const a = i / n * 6.283 + o, L = rr * .8; G.add(new THREE.BoxGeometry(.028, L, style === 3 ? .07 : .034), m, x + sd * (h - .035), r + Math.cos(a) * rr * .55, z + Math.sin(a) * rr * .55, a, 0, sd * -.05); }
    G.cyl(rr * .2, .05, m, x + sd * (h - .04), r, z, 'x', 10); G.cyl(rr * .1, .01, PLASTIC, x + sd * (h - .012), r, z, 'x', 8);
  }
  G.wh = [0, 0]; done();
}

/* ============================== vehicle designs ============================== */
// atlas painter colours. detail: R seam/shade, G glass, B black trim, G+B chrome. lights: R tail (128 lens, 255 LED), G amber, B white, R+B brake only
const SEAM = 'rgb(215,0,0)', SOFT = 'rgb(80,0,0)', GLASS = 'rgb(0,255,0)', TRIM = 'rgb(0,0,255)', CHR = 'rgb(0,255,255)', PNT = 'rgb(0,0,0)';
const LENS = 'rgb(128,0,0)', LED = 'rgb(255,0,0)', AMB = 'rgb(0,255,0)', HOUS = 'rgb(0,0,120)', LAMP = 'rgb(0,0,255)', BRK = 'rgb(255,0,255)';
function path2(c, pts, r) { // rounded polygon
  c.beginPath(); const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[(i + n - 1) % n], q = pts[i], s = pts[(i + 1) % n], a = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1, b = Math.hypot(s[0] - q[0], s[1] - q[1]) || 1, k = Math.min(r, a / 2, b / 2);
    c.lineTo(q[0] + (p[0] - q[0]) / a * k, q[1] + (p[1] - q[1]) / a * k); c.quadraticCurveTo(q[0], q[1], q[0] + (s[0] - q[0]) / b * k, q[1] + (s[1] - q[1]) / b * k);
  } c.closePath();
}
function painter(c) {
  const T = {
    poly(pts, col, r = .03) { path2(c, pts, r); c.fillStyle = col; c.fill(); return T; },
    ring(pts, col, w = .012, r = .03) { path2(c, pts, r); c.strokeStyle = col; c.lineWidth = w; c.stroke(); return T; },
    line(pts, col = SEAM, w = .011) { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.strokeStyle = col; c.lineWidth = w; c.lineJoin = 'round'; c.stroke(); return T; },
    box(x0, y0, x1, y1, col, r = .02) { return T.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], col, r); },
    circ(x, y, r, col) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = col; c.fill(); return T; },
    arc(x, y, r, col, w) { c.beginPath(); c.arc(x, y, r, 0, 7); c.strokeStyle = col; c.lineWidth = w; c.stroke(); return T; },
    both(fn) { c.save(); fn(T); c.scale(-1, 1); fn(T); c.restore(); return T; },
    text(t, x, y, h, col, font = '700') { c.save(); c.translate(x, y); c.scale(h / 100, -h / 100); c.font = `${font} 100px Arial,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(t, 0, 0); c.restore(); return T; },
    win(pts, r = .05, trim = TRIM, w = .035) { T.poly(pts, trim, r); T.ring(pts, trim, w, r); return T.poly(pts, GLASS, r); },
  }; return T;
}
const kinds = {};
function car(name, o) { kinds[name] = o; }

car('sedan', {
  len: 4.86, width: 1.87, height: 1.45, wr: .338, ax: [-1.44, 1.42], tw: .225, style: 0, lane: [1, 1, 1, .8], n: 5,
  lamp: { t: [.74, .88, 2.33], h: [.68, .68, -2.25] },
  geo(G, hi) {
    hull(G, { W: .935, zF: -2.43, zR: 2.43, rF: [.34, .36], rR: [.26, .24], bF: .16, bR: .09, arch: [-1.44, 1.42], ra: .385, wr: .338, sill: .2, sillF: .17, sillR: .24, rnd: .045,
      top: [[-2.43, .71], [-2.1, .8], [-1.5, .88], [-.95, .935], [0, .915], [1, .935], [1.75, .985], [2.2, 1.02], [2.43, 1.03]],
      wid: [[.2, .95], [.3, .975], [.42, .978], [.62, .972], [.74, .985], [.785, 1], [.82, .996], [.92, .972], [1.05, .93]],
      front: [[.17, .1], [.3, .02], [.45, 0], [.6, .03], [.72, .12], [.85, .22]], rear: [[.2, .16], [.32, .04], [.5, 0], [.63, .01], [.69, .055], [.85, .1], [.98, .06], [1.06, .04]],
      crown: [[-2.43, .02], [-1.6, .06], [-.9, .05], [1.7, .02], [2.4, .012]] }, hi);
    cabin(G, { yb: .87, yr: 1.43, z0b: -1.16, z0t: -.3, z1t: .92, z1b: 1.86, wb: .83, wt: .6, bulge: .05, bF: .16, bR: .1, rF: [.24, .2], rR: [.2, .3], rnd: .1, bz1: .11, bz0: .09, crown: .035 }, hi);
    trimBits(G, hi, { mir: [.93, .97, -.78], handles: [[-.0, .845], [.98, .865]], hw: .94, plate: [.79, 2.375], fin: [1.44, .62], ex: hi && [[.56, .27, 2.36]] });
  },
  side(d, l) {
    d.box(-3, 0, 3, .215, TRIM, 0);
    d.win([[-.92, .94], [-.24, 1.305], [.2, 1.345], [.8, 1.32], [1.48, 1.035], [1.38, .972]], .06, CHR, .028);
    d.ring([[-.92, .94], [-.24, 1.305], [.2, 1.345], [.8, 1.32], [1.48, 1.035], [1.38, .972]], TRIM, .016, .06);
    d.line([[.235, .94], [.19, 1.39]], TRIM, .075).line([[1.08, .96], [1.02, 1.3]], TRIM, .03);
    d.line([[-.86, .95], [-.93, .8], [-.9, .33], [-.8, .27], [.16, .27], [.24, .5], [.24, .95]]).line([[.24, .27], [.95, .27], [1.02, .5], [1.12, .74], [1.34, .97]]);
    d.line([[-.92, .62], [-1.05, .64], [-1.3, .8]], SOFT, .012).line([[-2.25, .76], [-1.5, .87], [-.9, .93]], SEAM, .01).line([[1.86, .99], [2.12, .955], [2.2, .75], [1.83, .62]], SEAM, .009).line([[-1.85, .62], [-1.98, .78]], SEAM, .009);
    d.ring([[1.45, .8], [1.62, .82], [1.62, .95], [1.45, .94]], SEAM, .008, .03);
    l.poly([[2.02, .885], [2.6, .77], [2.6, .965], [2.05, .945]], LENS, .02); l.line([[2.08, .915], [2.6, .87]], LED, .028);
    l.poly([[-2.6, .6], [-2.6, .74], [-1.98, .8], [-1.92, .78], [-2.1, .67]], HOUS, .03); l.line([[-2.5, .725], [-1.99, .785]], LAMP, .018); l.box(-2.14, .7, -2.04, .73, AMB, .005);
  },
  rear(d, l) {
    d.win([[-.62, 1.045], [.62, 1.045], [.49, 1.335], [-.49, 1.335]], .06, TRIM, .02);
    d.box(-1, 0, 1, .3, TRIM, 0).poly([[-.62, .2], [.62, .2], [.7, .36], [-.7, .36]], TRIM, .03);
    d.line([[-.7, 1.1], [-.71, .985], [-.66, .7], [.66, .7], [.71, .985], [.7, 1.1]], SEAM, .011).line([[-1, .635], [1, .635]], SOFT, .014).box(-.29, .7, .29, .84, SOFT, .03);
    d.line([[-.32, .875], [.32, .875]], CHR, .014);
    l.both(t => { t.poly([[.34, .885], [1, .79], [1, .965], [.36, .945]], LENS, .025).line([[.36, .92], [1, .875]], LED, .026).line([[.6, .885], [1, .825]], LED, .014).box(.5, .872, .59, .9, HOUS, .01).box(.66, .89, .9, .912, AMB, .005).box(.62, .4, .84, .43, LENS, .01); });
    l.line([[-.36, .925], [.36, .925]], LENS, .03).line([[-.36, .925], [.36, .925]], LED, .012).box(-.13, 1.3, .13, 1.315, BRK, .004);
    headrests(d, 1.06, .38, .14);
  },
  front(d, l) {
    d.win([[-.74, .95], [.74, .95], [.52, 1.385], [-.52, 1.385]], .05, TRIM, .02);
    d.poly([[-.5, .66], [.5, .66], [.42, .42], [-.42, .42]], TRIM, .04).poly([[-.78, .36], [.78, .36], [.62, .2], [-.62, .2]], TRIM, .03); d.line([[-.52, .66], [.52, .66]], CHR, .02);
    for (let y = .46; y < .65; y += .04) d.line([[-.42, y], [.42, y]], SOFT, .01);
    l.both(t => t.poly([[.5, .64], [1, .6], [1, .77], [.56, .725]], HOUS, .03).line([[.55, .715], [1, .765]], LAMP, .018).box(.62, .65, .7, .7, LAMP, .01).box(.74, .655, .82, .71, LAMP, .01).line([[.6, .635], [.85, .62]], AMB, .012));
  },
});
car('crossover', {
  len: 4.66, width: 1.89, height: 1.68, wr: .365, ax: [-1.36, 1.34], tw: .235, style: 1, lane: [1, 1, 1, .8], n: 5,
  lamp: { t: [.74, 1.05, 2.2], h: [.7, .85, -2.12] },
  geo(G, hi) {
    hull(G, { W: .945, zF: -2.33, zR: 2.33, rF: [.32, .34], rR: [.24, .24], bF: .13, bR: .09, arch: [-1.36, 1.34], ra: .425, wr: .365, sill: .27, sillF: .23, sillR: .32, rnd: .05, flare: .03,
      top: [[-2.33, .92], [-2.05, 1.0], [-1.4, 1.06], [-.9, 1.1], [0, 1.09], [1.2, 1.13], [2.33, 1.16]],
      wid: [[.27, .95], [.42, .98], [.6, .985], [.72, .98], [.88, 1], [1, .985], [1.16, .94]],
      front: [[.23, .12], [.35, .02], [.5, 0], [.75, .02], [.9, .08], [1.05, .22]], rear: [[.3, .14], [.42, .03], [.6, 0], [.72, .01], [.79, .06], [.95, .08], [1.16, .1]] }, hi);
    cabin(G, { yb: 1.0, yr: 1.64, z0b: -1.12, z0t: -.28, z1t: 1.78, z1b: 2.24, wb: .845, wt: .61, bulge: .045, bF: .15, bR: .08, rF: [.24, .2], rR: [.2, .22], rnd: .075, bz1: .06, crown: .035 }, hi);
    trimBits(G, hi, { mir: [.94, 1.14, -.72], handles: [[.0, .98], [.95, 1.0]], hw: .95, plate: [.86, 2.265], fin: [1.66, 1.45], rails: [.545, 1.655, -.1, 1.65], ex: hi && [[.55, .36, 2.27], [-.55, .36, 2.27]] });
    G.box(.92, .04, .2, PAINT, 0, 1.6, 1.82, .018, .2);
  },
  side(d, l) {
    const w = [[-.84, 1.13], [-.2, 1.525], [.3, 1.575], [1.5, 1.52], [1.93, 1.27], [1.86, 1.205]];
    d.box(-3, 0, 3, .36, TRIM, 0); for (const a of [-1.36, 1.34]) d.arc(a, .365, .45, TRIM, .12);
    d.win(w, .06, TRIM, .03); d.line([[.2, 1.1], [.15, 1.6]], TRIM, .08).line([[1.13, 1.1], [1.18, 1.6]], TRIM, .1).line([[-.84, 1.12], [.5, 1.155], [1.86, 1.195]], CHR, .014);
    d.line([[-.84, 1.1], [-.87, .9], [-.83, .4], [.12, .4], [.2, .65], [.2, 1.12]]).line([[.2, .4], [.84, .4], [.95, .65], [1.12, .88], [1.2, 1.15]]).line([[-2.2, .93], [-1.4, 1.03], [-.86, 1.07]], SEAM, .01).line([[-.8, .58], [.85, .6]], SOFT, .03);
    d.ring([[1.45, .92], [1.62, .93], [1.62, 1.07], [1.45, 1.06]], SEAM, .008, .03);
    l.poly([[1.9, 1.1], [2.5, .92], [2.5, 1.13], [1.95, 1.16]], LENS, .03).line([[1.98, 1.13], [2.5, 1.04]], LED, .025);
    l.poly([[-2.5, .8], [-2.5, .93], [-1.88, .98], [-1.95, .9]], HOUS, .02).line([[-2.5, .915], [-1.93, .965]], LAMP, .016).box(-1.98, .92, -1.9, .945, AMB, .004);
  },
  rear(d, l) {
    d.win([[-.64, 1.19], [.64, 1.19], [.53, 1.55], [-.53, 1.55]], .07, TRIM, .02); headrests(d, 1.2, .4, .13); d.line([[0, 1.2], [.36, 1.235]], TRIM, .016);
    d.box(-1, 0, 1, .56, TRIM, 0).box(-.5, .3, .5, .42, 'rgb(0,0,190)', .03).line([[-.72, 1.55], [-.76, 1.17], [-.72, .74], [.72, .74], [.76, 1.17], [.72, 1.55]]).box(-.3, .78, .3, .94, SOFT, .03);
    l.both(t => t.poly([[.42, 1.1], [1, .93], [1, 1.13], [.44, 1.155]], LENS, .025).line([[.44, 1.13], [.99, 1.095], [.99, .96], [.72, 1.03]], LED, .022).box(.52, 1.075, .62, 1.105, HOUS, .008).box(.66, 1.06, .84, 1.085, AMB, .004).box(.62, .5, .82, .53, LENS, .01));
    l.line([[-.44, 1.13], [.44, 1.13]], LENS, .035).line([[-.44, 1.13], [.44, 1.13]], LED, .01).box(-.16, 1.575, .16, 1.592, BRK, .004);
  },
  front(d, l) {
    d.win([[-.75, 1.1], [.75, 1.1], [.55, 1.56], [-.55, 1.56]], .05, TRIM, .02);
    d.box(-1, 0, 1, .4, TRIM, 0).poly([[-.46, .88], [.46, .88], [.56, .7], [.4, .5], [-.4, .5], [-.56, .7]], TRIM, .05).ring([[-.46, .88], [.46, .88], [.56, .7], [.4, .5], [-.4, .5], [-.56, .7]], CHR, .018, .05);
    l.both(t => t.poly([[.58, .84], [1, .82], [1, .97], [.6, .905]], HOUS, .02).line([[.6, .895], [1, .945]], LAMP, .015).box(.66, .845, .74, .88, LAMP, .008).box(.78, .85, .86, .89, LAMP, .008).poly([[.68, .55], [.84, .55], [.84, .64], [.72, .64]], HOUS, .02).box(.72, .57, .8, .62, LAMP, .01));
  },
});
car('bigsuv', {
  len: 5.36, width: 2.05, height: 1.91, wr: .41, ax: [-1.62, 1.5], tw: .27, style: 3, lane: [1, 1, 1, .8], n: 4,
  lamp: { t: [.95, 1.2, 2.58], h: [.8, .98, -2.6] },
  geo(G, hi) {
    hull(G, { W: 1.025, zF: -2.68, zR: 2.68, rF: [.22, .24], rR: [.17, .16], bF: .09, bR: .05, arch: [-1.62, 1.5], ra: .475, wr: .41, sill: .33, sillF: .3, sillR: .4, rnd: .06, flare: .028, taper: .03,
      top: [[-2.68, 1.1], [-2.4, 1.16], [-1.5, 1.2], [0, 1.2], [2.68, 1.2]], wid: [[.33, .955], [.45, .985], [.7, .99], [.9, .985], [1.05, 1], [1.2, .97]],
      front: [[.3, .1], [.42, .01], [.6, 0], [.72, .03], [1.0, .05], [1.2, .14]], rear: [[.35, .1], [.45, 0], [.66, 0], [.72, .015], [.77, .08], [1.0, .085], [1.2, .09]] }, hi);
    cabin(G, { yb: 1.1, yr: 1.87, z0b: -1.3, z0t: -.62, z1t: 2.36, z1b: 2.6, wb: .955, wt: .73, bulge: .04, bF: .12, bR: .05, rF: [.2, .18], rR: [.16, .16], rnd: .08, bz1: .035, crown: .035 }, hi);
    trimBits(G, hi, { mir: [1.03, 1.28, -.86], big: 1, handles: [[-.02, 1.08], [1.0, 1.08]], hw: 1.03, plate: [.9, 2.595], fin: [1.89, 1.9], rails: [.66, 1.885, -.35, 2.1], ex: hi && [[.78, .4, 2.5]] });
    G.box(1.14, .045, .2, PAINT, 0, 1.822, 2.38, .02, .16); G.box(.12, .1, .14, STEEL, 0, .42, 2.62, .01);
  },
  side(d, l) {
    d.box(-3, 0, 3, .4, TRIM, 0); d.box(-1.1, .4, 1.0, .46, CHR, .01);
    d.win([[-1.0, 1.245], [-.5, 1.72], [-.2, 1.765], [2.15, 1.765], [2.3, 1.25]], .06, TRIM, .03);
    d.line([[-.02, 1.2], [-.02, 1.8]], TRIM, .09).line([[1.02, 1.2], [1.08, 1.8]], TRIM, .1).line([[-1.02, 1.215], [2.35, 1.22]], CHR, .016);
    d.line([[-.98, 1.2], [-1.0, .95], [-.97, .48], [-.1, .48], [-.02, .6], [-.02, 1.22]]).line([[-.02, .48], [.92, .48], [1.03, .75], [1.05, 1.22]]).line([[-2.55, 1.1], [-1.5, 1.165], [-1.0, 1.17]], SEAM, .01).line([[-.95, .72], [.95, .72]], SOFT, .025).line([[2.42, .72], [2.1, .72]], SEAM, .01);
    d.ring([[1.75, .98], [1.95, .98], [1.95, 1.14], [1.75, 1.14]], SEAM, .008, .03);
    l.poly([[2.44, .9], [2.8, .9], [2.8, 1.5], [2.5, 1.5]], LENS, .03).line([[2.56, .95], [2.56, 1.45]], LED, .03);
    l.poly([[-2.8, .86], [-2.8, 1.09], [-2.32, 1.1], [-2.36, .9]], HOUS, .03).line([[-2.4, .9], [-2.36, 1.07]], LAMP, .02).box(-2.5, .88, -2.42, 1.0, AMB, .01);
  },
  rear(d, l) {
    d.win([[-.78, 1.245], [.78, 1.245], [.66, 1.75], [-.66, 1.75]], .06, TRIM, .02); headrests(d, 1.25, .46, .16); d.line([[.05, 1.25], [.42, 1.3]], TRIM, .016);
    d.box(-1.1, 0, 1.1, .5, TRIM, 0).line([[-.86, 1.78], [-.85, .78], [.85, .78], [.86, 1.78]]).line([[-1.1, .745], [1.1, .745]], SEAM, .02).box(-.32, .8, .32, 1.0, SOFT, .03).box(-.42, 1.045, .42, 1.085, TRIM, .012).line([[-.7, .62], [.7, .62]], SOFT, .03);
    l.both(t => t.poly([[.815, .9], [1.1, .9], [1.1, 1.5], [.83, 1.5]], LENS, .03).line([[.86, 1.44], [.86, .96], [1.05, .96]], LED, .03).line([[.95, 1.44], [.95, 1.1]], LED, .022).box(.88, 1.0, 1.0, 1.06, HOUS, .01).box(.9, .915, 1.02, .94, AMB, .006).box(.72, .54, .9, .58, LENS, .01));
    l.box(-.18, 1.79, .18, 1.806, BRK, .004);
  },
  front(d, l) {
    d.win([[-.86, 1.2], [.86, 1.2], [.68, 1.78], [-.68, 1.78]], .05, TRIM, .02);
    d.box(-1.1, 0, 1.1, .46, TRIM, 0).box(-.62, .68, .62, 1.08, TRIM, .05).ring([[-.62, .68], [.62, .68], [.62, 1.08], [-.62, 1.08]], CHR, .03, .05); for (const y of [.78, .88, .98]) d.line([[-.6, y], [.6, y]], CHR, .022);
    l.both(t => t.box(.67, .86, 1.1, 1.09, HOUS, .03).line([[.7, .885], [.7, 1.065], [1.05, 1.065]], LAMP, .02).box(.76, .92, .85, 1.01, LAMP, .01).box(.88, .92, .97, 1.01, LAMP, .01).box(.72, .52, .9, .6, HOUS, .02));
  },
});
car('pickup', {
  len: 5.86, width: 2.04, height: 1.93, wr: .415, ax: [-1.96, 1.78], tw: .28, style: 3, lane: [.8, 1, 1, 1], n: 4,
  lamp: { t: [.95, 1.06, 2.85], h: [.8, .98, -2.84] },
  geo(G, hi) {
    hull(G, { W: 1.02, zF: -2.93, zR: 2.93, rF: [.22, .24], rR: [.09, .09], bF: .08, bR: .015, arch: [-1.96, 1.78], ra: .49, wr: .415, sill: .38, sillF: .33, sillR: .46, rnd: .035, flare: .03, taper: .025,
      top: [[-2.93, 1.12], [-2.6, 1.18], [-1.8, 1.21], [-1, 1.22], [.98, 1.22], [1.12, 1.33], [2.93, 1.34]], wid: [[.38, .96], [.5, .985], [.8, .985], [1.02, 1], [1.2, .985], [1.34, .975]],
      front: [[.33, .1], [.45, .01], [.6, 0], [.74, .03], [1.0, .04], [1.2, .12]], rear: [[.4, .16], [.44, .1], [.47, 0], [.68, 0], [.7, .02], [.74, .1], [1.0, .1], [1.34, .1]],
      crown: [[-2.93, .02], [-2, .05], [-1.2, .04], [1.0, .012], [2.93, .008]] }, hi);
    cabin(G, { yb: 1.12, yr: 1.89, z0b: -1.52, z0t: -.82, z1t: .74, z1b: .98, wb: .95, wt: .74, bulge: .04, bF: .12, bR: .02, rF: [.2, .18], rR: [.1, .1], rnd: .08, bz1: .01, crown: .035 }, hi);
    G.box(1.72, .035, 1.76, PLASTIC, 0, 1.345, 1.94, .012); for (const z of [1.5, 2.05, 2.55]) G.box(1.7, .008, .012, WELL, 0, 1.364, z);
    G.box(1.84, .16, .2, CHROME, 0, .57, 2.87, .03); G.box(.5, .1, .12, PLASTIC, 0, .6, 2.93, .02); G.box(.12, .1, .2, STEEL, 0, .43, 2.86, .01); G.box(.3, .06, .02, CHROME, 0, 1.17, 2.838, .008);
    trimBits(G, hi, { mir: [1.03, 1.31, -1.06], big: 1, handles: [[-.22, 1.1], [.76, 1.1]], hw: 1.02, plate: [.6, 2.995], ex: hi && [[.72, .4, 2.62]] });
  },
  side(d, l) {
    d.box(-4, 0, 4, .43, TRIM, 0); d.box(-1.4, .43, .95, .475, TRIM, .01); for (const a of [-1.96, 1.78]) d.arc(a, .415, .51, TRIM, .07);
    d.win([[-1.22, 1.265], [-.7, 1.74], [-.45, 1.785], [.66, 1.785], [.8, 1.27]], .06, TRIM, .03); d.line([[-.2, 1.22], [-.18, 1.82]], TRIM, .09);
    d.line([[-1.22, 1.22], [-1.26, .95], [-1.22, .5], [-.24, .5], [-.2, .6], [-.2, 1.24]]).line([[-.2, .5], [.8, .5], [.84, 1.24], [.78, 1.7]]).line([[.99, .46], [.99, 1.3]], 'rgb(255,0,0)', .022).line([[-2.8, 1.12], [-1.8, 1.17], [-1.22, 1.185]], SEAM, .01).line([[-1.2, .74], [2.75, .74]], SOFT, .02);
    d.ring([[1.15, 1.02], [1.34, 1.02], [1.34, 1.2], [1.15, 1.2]], SEAM, .008, .03);
    l.box(2.68, .84, 3.1, 1.28, LENS, .02).line([[2.74, .9], [2.74, 1.22]], LED, .03); l.poly([[-3.1, .86], [-3.1, 1.1], [-2.56, 1.12], [-2.6, .9]], HOUS, .03).box(-2.74, .9, -2.66, 1.06, AMB, .01).line([[-2.64, .92], [-2.6, 1.09]], LAMP, .02);
  },
  rear(d, l) {
    d.win([[-.76, 1.35], [.76, 1.35], [.66, 1.76], [-.66, 1.76]], .05, TRIM, .02); headrests(d, 1.35, .45, .12); d.line([[-.25, 1.35], [-.25, 1.76]], TRIM, .03).line([[.25, 1.35], [.25, 1.76]], TRIM, .03);
    d.box(-1.1, 0, 1.1, .46, TRIM, 0).box(-.84, .73, .84, 1.36, SEAM, .02).box(-.828, .742, .828, 1.4, PNT, .02).ring([[-.7, .84], [.7, .84], [.7, 1.04], [-.7, 1.04]], SOFT, .02, .04).box(-.2, 1.1, .2, 1.24, TRIM, .02).line([[-1.1, 1.3], [1.1, 1.3]], SOFT, .015);
    l.both(t => t.box(.86, .84, 1.1, 1.28, LENS, .025).line([[.9, .88], [.9, 1.24], [1.02, 1.24]], LED, .028).box(.93, .98, 1.02, 1.06, HOUS, .01).box(.93, .87, 1.03, .93, AMB, .006)); l.box(-.16, 1.81, .16, 1.83, BRK, .004);
  },
  front(d, l) {
    d.win([[-.86, 1.24], [.86, 1.24], [.68, 1.8], [-.68, 1.8]], .05, TRIM, .02);
    d.box(-1.1, 0, 1.1, .46, TRIM, 0).box(-.66, .7, .66, 1.12, TRIM, .06).box(-1.05, .52, 1.05, .66, CHR, .03).ring([[-.66, .7], [.66, .7], [.66, 1.12], [-.66, 1.12]], CHR, .035, .06).line([[-.64, .91], [.64, .91]], CHR, .05);
    l.both(t => t.box(.7, .84, 1.1, 1.1, HOUS, .03).line([[.73, 1.08], [.73, .87], [1.05, .87]], LAMP, .022).box(.8, .93, .92, 1.03, LAMP, .01).box(.95, .92, 1.0, 1.05, AMB, .006));
  },
});
car('hatch', {
  len: 4.18, width: 1.79, height: 1.49, wr: .32, ax: [-1.26, 1.3], tw: .21, style: 0, lane: [.6, 1, 1, 1], n: 4,
  lamp: { t: [.68, .95, 1.98], h: [.64, .74, -1.95] },
  geo(G, hi) {
    hull(G, { W: .895, zF: -2.09, zR: 2.09, rF: [.34, .34], rR: [.26, .24], bF: .15, bR: .09, arch: [-1.26, 1.3], ra: .37, wr: .32, sill: .2, sillF: .18, sillR: .25, rnd: .05,
      top: [[-2.09, .78], [-1.85, .87], [-1.3, .96], [-.9, 1.0], [0, .98], [1.2, 1.02], [2.09, 1.06]], wid: [[.2, .945], [.34, .98], [.55, .992], [.7, .985], [.82, 1], [.92, .985], [1.06, .93]],
      front: [[.18, .1], [.3, .02], [.45, 0], [.64, .03], [.78, .1], [.95, .22]], rear: [[.22, .14], [.34, .03], [.5, 0], [.64, .01], [.7, .06], [.9, .08], [1.06, .1]] }, hi);
    cabin(G, { yb: .92, yr: 1.455, z0b: -1.1, z0t: -.24, z1t: 1.42, z1b: 1.98, wb: .79, wt: .575, bulge: .05, bF: .15, bR: .09, rF: [.24, .2], rR: [.22, .22], rnd: .07, bz1: .07, crown: .035 }, hi);
    trimBits(G, hi, { mir: [.89, 1.03, -.72], handles: [[.08, .88], [.92, .9]], hw: .895, plate: [.42, 2.09], fin: [1.475, 1.1], ex: hi && [[.5, .28, 2.03]] }); G.box(.84, .035, .18, PAINT, 0, 1.415, 1.45, .016, .24);
  },
  side(d, l) {
    d.box(-3, 0, 3, .225, TRIM, 0); d.win([[-.84, 1.02], [-.16, 1.37], [.3, 1.41], [1.05, 1.35], [1.42, 1.16], [1.36, 1.075]], .06, TRIM, .03); d.line([[.3, 1.0], [.25, 1.42]], TRIM, .08);
    d.line([[-.84, 1.0], [-.88, .82], [-.85, .34], [-.76, .28], [.22, .28], [.3, .5], [.3, 1.0]]).line([[.3, .28], [.84, .28], [.92, .5], [1.03, .72], [1.2, 1.05]]).line([[-1.95, .8], [-1.3, .93], [-.86, .97]], SEAM, .01).line([[-.8, .52], [.85, .55]], SOFT, .025).ring([[1.4, .82], [1.55, .83], [1.55, .97], [1.4, .96]], SEAM, .008, .03);
    l.poly([[1.72, .9], [2.3, .82], [2.3, 1.08], [1.82, 1.1]], LENS, .06).line([[1.8, .92], [1.86, 1.06], [2.3, 1.03]], LED, .025); l.poly([[-2.3, .66], [-2.3, .81], [-1.62, .92], [-1.7, .8]], HOUS, .04).line([[-2.2, .7], [-1.74, .82], [-1.67, .9]], LAMP, .016).box(-1.86, .81, -1.76, .84, AMB, .004);
  },
  rear(d, l) {
    d.win([[-.62, 1.09], [.62, 1.09], [.5, 1.375], [-.5, 1.375]], .08, TRIM, .025); headrests(d, 1.1, .36, .1); d.line([[0, 1.1], [.3, 1.13]], TRIM, .015);
    d.poly([[-1, 0], [1, 0], [1, .3], [.6, .36], [-.6, .36], [-1, .3]], TRIM, .02).line([[-.66, 1.39], [-.68, 1.05], [-.62, .685], [.62, .685], [.68, 1.05], [.66, 1.39]]).box(-.3, .37, .3, .53, SOFT, .03).box(-.1, .87, .1, .93, CHR, .02);
    l.both(t => t.poly([[.47, .86], [1, .8], [1, 1.09], [.6, 1.075]], LENS, .06).poly([[.55, .885], [.9, .86], [.9, 1.05], [.63, 1.045]], LED, .06).poly([[.585, .91], [.88, .89], [.88, 1.02], [.65, 1.015]], LENS, .04).box(.68, .925, .78, .96, HOUS, .008).box(.68, .975, .82, 1.0, AMB, .006).circ(.7, .44, .035, LENS)); l.box(-.13, 1.395, .13, 1.41, BRK, .004);
  },
  front(d, l) {
    d.win([[-.7, 1.0], [.7, 1.0], [.52, 1.4], [-.52, 1.4]], .05, TRIM, .02); d.poly([[-.46, .7], [.46, .7], [.4, .62], [-.4, .62]], TRIM, .02).poly([[-.68, .46], [.68, .46], [.56, .22], [-.56, .22]], TRIM, .05).line([[-.5, .705], [.5, .705]], CHR, .014);
    l.both(t => t.poly([[.48, .66], [1, .66], [1, .87], [.62, .82]], HOUS, .05).line([[.52, .68], [.66, .8], [1, .85]], LAMP, .016).circ(.76, .745, .045, LAMP).box(.62, .67, .7, .69, AMB, .004));
  },
});
car('van', {
  len: 5.94, width: 2.04, height: 2.68, wr: .37, ax: [-1.98, 1.72], tw: .23, style: 2, lane: [.2, .8, 1, 1], n: 3, slow: 1, cols: 'w',
  lamp: { t: [.93, 1.2, 2.93], h: [.8, .98, -2.8] },
  geo(G, hi) {
    hull(G, { W: 1.02, zF: -2.97, zR: 2.97, rF: [.36, .36], rR: [.1, .1], bF: .16, bR: .02, arch: [-1.98, 1.72], ra: .43, wr: .37, sill: .28, sillF: .26, sillR: .42, rnd: .04, taper: .03,
      top: [[-2.97, 1.06], [-2.75, 1.17], [-2.3, 1.28], [-1.9, 1.34], [2.97, 1.34]], wid: [[.28, .96], [.42, .985], [.8, .99], [1.05, 1], [1.34, .985]],
      front: [[.26, .08], [.4, 0], [.62, .01], [.9, .08], [1.1, .16], [1.3, .3]], rear: [[.4, .02], [.44, 0], [.56, 0], [.6, .04], [1.34, .045]] }, hi);
    cabin(G, { yb: 1.2, yr: 2.64, z0b: -2.42, z0t: -1.42, z1t: 2.84, z1b: 2.925, wb: 1.0, wt: .86, bulge: .035, bF: .16, bR: .015, rF: [.26, .24], rR: [.1, .1], rnd: .11, bz0: .1, bz1: .01, crown: .03 }, hi);
    trimBits(G, hi, { mir: [1.04, 1.5, -1.86], big: 1.25, handles: [[-.98, 1.17]], hw: 1.02, plate: [.86, 2.945, -.42], ex: hi && [[-.6, .34, 2.75]] });
    G.box(1.5, .07, .16, PLASTIC, 0, .5, 2.99, .02); for (const x of [-.06, .1]) G.box(.03, .22, .03, PLASTIC, x, 1.18, 2.95, .01);
    for (const [y, x] of [[.7, .965], [1.68, .93], [2.2, .875]]) for (const s of [-1, 1]) G.box(.08, .06, .03, PLASTIC, s * x, y, 2.915, .01);
  },
  side(d, l) {
    d.box(-4, 0, 4, .36, TRIM, 0).box(-1.5, .56, 1.25, .64, TRIM, .02); d.win([[-2.05, 1.36], [-1.45, 1.98], [-1.05, 1.98], [-1.05, 1.36]], .06, TRIM, .035);
    d.line([[-2.1, 1.33], [-2.12, .95], [-1.52, .5], [-1.52, .4], [-.95, .4], [-.95, 2.1], [-1.4, 2.1]]).line([[-.8, .42], [-.8, 2.25], [.42, 2.25], [.42, .42], [-.8, .42]]).line([[-.8, 1.34], [2.85, 1.34]], SEAM, .02).box(-.66, 1.46, .28, 2.06, SOFT, .07).box(-.63, 1.49, .25, 2.03, PNT, .06).box(.6, 1.46, 1.6, 2.06, SOFT, .07).box(.63, 1.49, 1.57, 2.03, PNT, .06).box(1.75, 1.46, 2.7, 2.06, SOFT, .07).box(1.78, 1.49, 2.67, 2.03, PNT, .06);
    l.box(2.84, .85, 3.2, 1.62, LENS, .02); l.poly([[-3.1, .82], [-3.1, 1.02], [-2.3, 1.2], [-2.42, 1.0]], HOUS, .04).line([[-2.42, 1.04], [-2.34, 1.17]], LAMP, .02).box(-2.56, 1.02, -2.46, 1.08, AMB, .01);
  },
  rear(d, l) {
    d.both(t => t.win([[.12, 1.5], [.72, 1.5], [.68, 2.12], [.12, 2.12]], .06, TRIM, .03)); d.box(-1.1, 0, 1.1, .56, TRIM, 0).line([[0, .58], [0, 2.5]], 'rgb(255,0,0)', .02).line([[-.86, .58], [-.86, 2.3], [-.8, 2.48], [.8, 2.48], [.86, 2.3], [.86, .58]]).box(-.72, .66, -.12, 1.3, SOFT, .05).box(-.7, .68, -.14, 1.28, PNT, .05).box(.14, .66, .72, 1.3, SOFT, .05).box(.16, .68, .7, 1.28, PNT, .05);
    l.both(t => t.box(.885, .85, 1.1, 1.62, LENS, .02).box(.905, 1.3, .985, 1.58, LED, .01).box(.905, 1.1, .985, 1.24, AMB, .01).box(.905, .92, .985, 1.04, HOUS, .01)); l.box(-.16, 2.53, .16, 2.555, BRK, .005);
  },
  front(d, l) {
    d.win([[-.86, 1.34], [.86, 1.34], [.76, 2.05], [-.76, 2.05]], .06, TRIM, .03); d.box(-1.1, 0, 1.1, .56, TRIM, 0).poly([[-.6, .98], [.6, .98], [.5, .66], [-.5, .66]], TRIM, .05).line([[-.55, .86], [.55, .86]], CHR, .02);
    l.both(t => t.poly([[.6, .82], [1.1, .82], [1.1, 1.16], [.7, 1.04]], HOUS, .05).circ(.8, .93, .055, LAMP).box(.9, .88, .97, 1.0, LAMP, .01).line([[.64, .85], [.72, 1.02]], AMB, .018));
  },
});
car('boxtruck', {
  cargo: [-1.38, 3.82, .99, 3.35],
  len: 7.7, width: 2.42, height: 3.35, wr: .42, ax: [-2.65, 1.75], tw: .26, dual: [0, 1], style: 2, lane: [0, .5, 1, 1], n: 2, slow: 1, cols: 'w',
  lamp: { t: [1.0, .86, 3.86], h: [.8, .95, -3.65] },
  geo(G, hi) {
    hull(G, { W: 1.03, zF: -3.85, zR: -1.45, rF: [.3, .3], rR: [.05, .05], bF: .12, bR: 0, arch: [-2.65], ra: .48, wr: .42, sill: .36, sillF: .3, rnd: .04, taper: .02, top: [[-3.85, 1.1], [-3.6, 1.22], [-3.0, 1.32], [-1.45, 1.36]], wid: [[.3, .96], [.45, .985], [1, 1], [1.36, .98]], front: [[.3, .08], [.42, 0], [.65, .01], [.9, .06], [1.1, .13], [1.3, .28]], rear: [[.3, 0], [1.3, 0]] }, hi);
    cabin(G, { yb: 1.22, yr: 2.2, z0b: -3.25, z0t: -2.5, z1t: -1.5, z1b: -1.46, wb: 1.0, wt: .86, bulge: .03, bF: .14, bR: 0, rF: [.24, .2], rR: [.06, .06], rnd: .1 }, hi);
    G.box(2.42, 2.36, 5.2, CARGO, 0, 2.17, 1.22, .035); // cargo box
    for (const x of [-1.2, 1.2]) for (const y of [1.0, 3.32]) G.box(.05, .07, 5.22, ALU, x, y, 1.22); for (const x of [-1.18, 1.18]) for (const z of [-1.37, 3.81]) G.box(.08, 2.36, .06, ALU, x, 2.17, z);
    G.box(2.42, .1, .06, ALU, 0, 3.3, 3.81); G.box(2.3, .16, .12, STEEL, 0, .9, 3.8); G.box(2.1, .1, .1, STEEL, 0, .52, 3.72); for (const x of [-.7, .7]) G.box(.08, .36, .08, STEEL, x, .7, 3.7); G.box(1.5, .04, .3, STEEL, 0, .6, 3.76);
    for (const x of [-.42, .42]) G.box(.1, .22, 5.6, STEEL, x, .78, 1.0); G.box(2.2, .12, .16, STEEL, 0, .42, 1.75); for (const x of [-.92, .92]) { G.box(.5, .5, .015, RUBBER, x, .52, 2.4); G.box(.5, .4, .9, STEEL, x * .98, .7, -.6, .04); }
    for (const x of [-1, 1]) { G.box(.2, .12, .04, RED, x, .86, 3.87, .012); G.box(.1, .1, .04, WHITE, x - Math.sign(x) * .2, .86, 3.87, .012); G.box(.12, .08, .04, AMBER, x, .74, 3.87, .01); } for (const x of [-.2, 0, .2, -1.1, 1.1]) G.box(.08, .03, .02, RED, x, 3.3, 3.85);
    trimBits(G, hi, { mir: [1.12, 1.62, -2.86], big: 1.4, handles: [[-1.72, 1.2]], hw: 1.03, plate: [.7, 3.8, .5], });
  },
  side(d, l) {
    d.box(-5, 0, -1.45, .4, TRIM, 0).win([[-2.86, 1.42], [-2.42, 1.95], [-1.72, 1.95], [-1.72, 1.42]], .05, TRIM, .035).line([[-2.95, 1.38], [-2.95, 1.0], [-2.15, .6], [-2.15, .42], [-1.62, .42], [-1.62, 2.05], [-2.4, 2.05]]);
    l.poly([[-4, .8], [-4, 1.02], [-3.25, 1.2], [-3.35, 1.0]], HOUS, .04).box(-3.45, .98, -3.35, 1.05, AMB, .01); for (const z of [-1.2, 3.65]) l.box(z - .05, 1.08, z + .05, 1.12, z < 0 ? AMB : LED, .005); for (const z of [-1.2, 1.2, 3.65]) l.box(z - .06, 3.18, z + .06, 3.24, z > 3 ? LED : AMB, .01);
  },
  rear(d, l) {
    d.box(-1.12, 1.03, 1.12, 3.24, SEAM, .01).box(-1.1, 1.05, 1.1, 3.22, PNT, .01); d.box(-.08, 1.12, .08, 1.24, TRIM, .01).box(-.5, 1.08, -.3, 1.12, TRIM, .01).box(.3, 1.08, .5, 1.12, TRIM, .01); d.text('NO RIDERS', .75, 1.28, .05, TRIM);
  },
  front(d, l) {
    d.win([[-.86, 1.38], [.86, 1.38], [.76, 2.0], [-.76, 2.0]], .06, TRIM, .03).box(-1.1, 0, 1.1, .55, TRIM, 0).poly([[-.6, 1.06], [.6, 1.06], [.52, .66], [-.52, .66]], TRIM, .04); for (const y of [.76, .86, .96]) d.line([[-.55, y], [.55, y]], CHR, .025);
    l.both(t => t.poly([[.64, .8], [1.1, .8], [1.1, 1.1], [.68, 1.05]], HOUS, .04).circ(.82, .93, .06, LAMP).box(.94, .85, .99, 1.02, AMB, .008)); for (const x of [-.3, 0, .3]) l.box(x - .06, 3.26, x + .06, 3.29, AMB, 0);
  },
});
car('semi', {
  cargo: [-4.61, 9.49, 1.2, 4.06],
  len: 19.0, width: 2.58, height: 4.08, wr: .5, ax: [-8.05, -5.0, -3.75, 6.7, 7.95], tw: .28, dual: [0, 1, 1, 1, 1], style: 2, lane: [0, .15, .9, 1.2], n: 3, slow: 1, cols: 'w',
  lamp: { t: [.95, 1.02, 9.5], h: [.92, 1.05, -9.3] },
  geo(G, hi) {
    hull(G, { W: 1.12, zF: -9.5, zR: -5.7, rF: [.42, .5], rR: [.05, .05], bF: .2, bR: 0, arch: [-8.05], ra: .6, wr: .5, sill: .42, sillF: .34, rnd: .09, taper: .05, top: [[-9.5, 1.5], [-9.1, 1.66], [-8.3, 1.78], [-7.4, 1.86], [-5.7, 1.86]], wid: [[.34, .96], [.55, 1], [1.2, .98], [1.86, .9]], front: [[.34, .1], [.5, 0], [.8, .03], [1.2, .08], [1.6, .2]], rear: [[.3, 0], [2, 0]] }, hi);
    cabin(G, { yb: 1.7, yr: 3.95, z0b: -7.75, z0t: -6.95, z1t: -5.65, z1b: -5.62, wb: 1.1, wt: 1.06, bulge: .03, bF: .16, bR: 0, rF: [.32, .3], rR: [.08, .08], rnd: .22, bz0: .12, bz1: 0 }, hi);
    G.box(2.58, 2.86, 14.1, CARGO, 0, 2.63, 2.44, .03);
    for (const x of [-1.285, 1.285]) { G.box(.03, .14, 14.12, ALU, x, 1.25, 2.44); G.box(.03, .1, 14.12, ALU, x, 4.0, 2.44); for (const z of [-4.58, 9.46]) G.box(.05, 2.86, .07, ALU, x - Math.sign(x) * .01, 2.63, z); }
    G.box(2.58, .16, .05, ALU, 0, 3.98, 9.49); G.box(2.56, .2, .06, STEEL, 0, 1.17, 9.48);
    G.box(2.3, .11, .1, STEEL, 0, .54, 9.42); for (const x of [-.75, .75]) G.box(.09, .6, .09, STEEL, x, .84, 9.4); // underride guard
    for (const x of [-.48, .48]) { G.box(.12, .26, 14, STEEL, x, 1.06, 2.4); G.box(.12, .34, 5.6, STEEL, x, .82, -5.4); } for (const x of [-.9, .9]) { G.box(.12, .85, .12, STEEL, x, .75, -1.6); G.box(.3, .04, .3, STEEL, x, .32, -1.6); G.box(.62, .72, .02, RUBBER, x, .62, 8.75); G.box(.62, .6, .02, RUBBER, x, .62, -3.05); }
    for (const x of [-1.24, 1.24]) G.box(.03, .72, 6.2, BIN, x, .78, 2.3); // aero skirts
    for (const z of [6.7, 7.95, -5, -3.75]) G.cyl(.07, 2, STEEL, 0, .5, z, 'x', 6);
    for (const x of [-1.02, 1.02]) { G.cyl(.32, 1.5, ALU, x * .92, .72, -6.2, 'z', hi ? 14 : 7); if (hi) G.cyl(.075, 2.6, CHROME, x * 1.02, 2.7, -5.5, 'y', 10); }
    for (const x of [-1, 1]) for (const k of [0, .17]) { G.box(.14, .1, .04, RED, x - Math.sign(x) * k, 1.03, 9.52, .012); } for (const x of [-.62, .62]) G.box(.12, .09, .04, AMBER, x, 1.03, 9.52, .012); for (const x of [-.2, 0, .2, -1.2, 1.2]) G.box(.09, .035, .02, RED, x, 3.98, 9.525);
    trimBits(G, hi, { mir: [1.32, 2.35, -7.5], big: 1.9, handles: [[-6.55, 1.75]], hw: 1.1, plate: [.74, 9.47, .3] });
  },
  side(d, l) {
    d.box(-10, 0, -5.6, .45, TRIM, 0).win([[-7.45, 1.98], [-7.0, 2.62], [-6.35, 2.62], [-6.35, 1.98]], .06, TRIM, .04).line([[-7.55, 1.95], [-7.5, .55], [-6.25, .55], [-6.25, 2.75], [-7.0, 2.75]], SEAM, .02);
    for (const z of [-4.4, -.9, 2.4, 5.6]) { l.box(z - .09, 1.42, z + .09, 1.5, AMB, .02); l.box(z - .07, 3.84, z + .07, 3.9, AMB, .02); } l.box(9.18, 1.42, 9.36, 1.5, LED, .02); l.poly([[-9.7, .95], [-9.7, 1.2], [-8.7, 1.35], [-8.85, 1.1]], HOUS, .05).box(-8.95, 1.12, -8.82, 1.22, AMB, .01);
  },
  rear(d, l) {
    d.box(-1.22, 1.28, 1.22, 3.9, SEAM, .01).box(-1.2, 1.3, 1.2, 3.88, PNT, .01).line([[0, 1.28], [0, 3.9]], 'rgb(255,0,0)', .03);
    for (const x of [-.78, -.36, .36, .78]) for (const y of [1.4, 2.3, 3.2, 3.74]) d.box(x - .045, y, x + .045, y + .07, TRIM, .01); for (const x of [-.57, .57]) d.box(x - .26, 1.72, x + .26, 1.765, TRIM, .01).box(x - .05, 1.68, x + .05, 1.81, TRIM, .01); d.text('HOW AM I DRIVING?', .57, 2.12, .042, TRIM).text('555-0162', .57, 2.05, .055, TRIM).box(-.72, 1.95, -.42, 2.2, SOFT, .01); for (const y of [1.6, 2.35, 3.1, 3.7]) d.both(t => t.box(1.1, y, 1.26, y + .07, TRIM, .01)); d.both(t => t.line([[.2, 1.58], [.78, 1.58]], TRIM, .03));
  },
  front(d, l) {
    d.win([[-1.0, 1.98], [1.0, 1.98], [.94, 2.72], [-.94, 2.72]], .08, TRIM, .04).box(-1.3, 0, 1.3, .5, TRIM, 0).poly([[-.5, 1.62], [.5, 1.62], [.56, .72], [-.56, .72]], TRIM, .08).ring([[-.5, 1.62], [.5, 1.62], [.56, .72], [-.56, .72]], CHR, .05, .08); for (let y = .82; y < 1.6; y += .1) d.line([[-.52, y], [.52, y]], CHR, .022);
    l.both(t => t.poly([[.7, .92], [1.3, .92], [1.3, 1.28], [.74, 1.18]], HOUS, .05).circ(.86, 1.05, .065, LAMP).circ(1.02, 1.07, .055, LAMP)); for (const x of [-.7, -.2, 0, .2, .7]) l.box(x - .06, 3.7, x + .06, 3.74, AMB, 0);
  },
});
function headrests(d, y, x, h) { for (const s of [-1, 1]) d.box(s * x - .13, y, s * x + .13, y + h, 'rgb(110,255,0)', .05); }
function trimBits(G, hi, o) {
  const [mx, my, mz] = o.mir, k = o.big || .85;
  for (const s of [-1, 1]) {
    if (o.big > 1.1) { G.box(.2 * Math.min(k, 1.3), .27 * k, .1, PLASTIC, s * (mx + .16), my, mz, .035); G.box(.16 * Math.min(k, 1.3), .22 * k, .01, CHROME, s * (mx + .16), my, mz + .052); G.box(.2, .03, .04, PLASTIC, s * (mx + .02), my - .06 * k, mz); if (k > 1.3) G.box(.2, .03, .04, PLASTIC, s * (mx + .02), my + .1 * k, mz); }
    else {
      G.box(.23 * k, .165 * k, .12, PAINT, s * (mx + .09), my + .035, mz, .045); G.box(.19 * k, .125 * k, .01, CHROME, s * (mx + .09), my + .036, mz + .06); G.box(.14, .035, .06, PLASTIC, s * (mx - .02), my - .045, mz, .012); if (hi) G.box(.05, .012, .01, AMBER, s * (mx + .16), my + .03, mz - .058);
    }
    if (hi) G.kind.grip = o.handles; if (hi) for (const [z, y] of o.handles) G.box(.035, .03, .19, PAINT, s * (o.hw - .002), y, z, .012);
  }
  if (hi && o.ex) for (const [x, y, z] of o.ex) { G.cyl(.042, .16, CHROME, x, y, z, 'z', 12, .042, true); G.cyl(.036, .02, WELL, x, y, z + .03, 'z', 10); }
  if (o.fin && hi) G.add(new THREE.ConeGeometry(.05, .07, 4), PAINT, 0, o.fin[0] + .025, o.fin[1], .5, .785, 0, .5, 1, 1.6);
  if (o.rails) for (const s of [-1, 1]) { const [x, y, a, b] = o.rails; G.box(.032, .028, b - a, hi ? CHROME : PLASTIC, s * x, y + .03, (a + b) / 2, hi ? .012 : 0); if (hi) for (const z of [a + .05, (a + b) / 2, b - .05]) G.box(.03, .05, .09, PLASTIC, s * x, y, z, .01); }
  const [py, pz, px = 0] = o.plate; G.box(.33, .175, .012, PLASTIC, px, py, pz, 0); G.add(new THREE.PlaneGeometry(.305, .152), PLATE, px, py, pz + .0075);
}
car('supercar', { // low mid-engined wedge
  len: 4.5, width: 2.0, height: 1.22, wr: .345, ax: [-1.32, 1.3], tw: .29, style: 1, lane: [1.6, 1.2, .5, .2], n: 1.5, fast: 4, pal: 'wild', flat: .982,
  lamp: { t: [.72, .8, 2.2], h: [.7, .56, -1.95] },
  geo(G, hi) {
    hull(G, { W: 1.0, zF: -2.25, zR: 2.25, rF: [.5, .42], rR: [.26, .24], bF: .26, bR: .08, nose: -1.15, arch: [-1.32, 1.3], ra: .395, wr: .345, sill: .13, sillF: .1, sillR: .2, rnd: .035, flare: .05, taper: .06,
      top: [[-2.25, .5], [-1.9, .62], [-1.36, .77], [-1.05, .725], [0, .7], [.55, .76], [.95, .9], [1.35, .98], [1.8, .97], [2.25, .93]],
      wid: [[.13, .93], [.28, .985], [.45, .955], [.6, .975], [.72, 1], [.84, .98], [.98, .9]],
      front: [[.1, .02], [.18, 0], [.32, .06], [.5, .2], [.7, .4]], rear: [[.2, .22], [.36, .08], [.5, .03], [.7, .05], [.8, 0], [.98, .05]],
      crown: [[-2.25, .02], [-1.45, .02], [-1.15, -.1], [1.0, -.12], [1.8, -.02], [2.25, .0]] }, hi);
    cabin(G, { yb: .69, yr: 1.13, z0b: -1.4, z0t: -.24, z1t: .42, z1b: 2.0, wb: .8, wt: .54, bulge: .05, bF: .22, bR: .06, rF: [.3, .24], rR: [.2, .2], rnd: .07, bz0: .05, bz1: .03, crown: .02 }, hi);
    G.box(1.82, .028, .3, PLASTIC, 0, 1.19, 2.06, .012, -.08); for (const s of [-1, 1]) { G.box(.03, .3, .16, PLASTIC, s * .55, 1.05, 2.02, 0, .25); G.box(.02, .14, .34, PLASTIC, s * .91, 1.17, 2.06, .008); G.box(.05, .05, 1.5, PLASTIC, s * .97, .17, 0, .015); }
    for (const x of [-.45, -.15, .15, .45]) G.box(.02, .16, .4, PLASTIC, x, .22, 2.02); G.box(1.5, .03, .3, PLASTIC, 0, .12, -2.05, .01);
    if (hi) for (const z of [.8, 1.02, 1.24, 1.46]) G.box(.72, .02, .13, PLASTIC, 0, 1.13 - (z - .4) * .205, z, .008, -.1);
    trimBits(G, hi, { mir: [.885, .87, -.7], handles: [], hw: 1, plate: [.42, 2.2], ex: hi && [[.16, .62, 2.17], [-.16, .62, 2.17]] });
  },
  side(d, l) {
    d.box(-3, 0, 3, .17, TRIM, 0); d.win([[-1.02, .85], [-.28, 1.06], [.25, 1.085], [.72, 1.0], [.82, .9], [.3, .845]], .05, TRIM, .03);
    d.poly([[.42, .3], [.9, .36], [.98, .8], [.72, .82], [.52, .6]], TRIM, .06).line([[.56, .36], [.76, .78]], SOFT, .02).line([[-1.0, .83], [-.98, .55], [-.8, .24], [.2, .22], [.5, .58], [.62, .82]]).line([[-.82, .34], [.36, .46]], SOFT, .03).line([[-2.05, .5], [-1.3, .7], [-.95, .74]], SEAM, .01).line([[1.55, .93], [2.2, .7]], SOFT, .02);
    l.poly([[1.95, .72], [2.4, .72], [2.4, .86], [2.0, .84]], LENS, .02).line([[1.98, .82], [2.4, .8]], LED, .028); l.poly([[-2.2, .46], [-2.1, .56], [-1.62, .7], [-1.7, .6]], HOUS, .03).line([[-2.1, .53], [-1.66, .67]], LAMP, .02).box(-1.72, .5, -1.62, .53, AMB, .004);
  },
  rear(d, l) {
    d.poly([[-.92, .52], [.92, .52], [.96, .76], [-.96, .76]], TRIM, .05).poly([[-1.05, .1], [1.05, .1], [.86, .42], [-.86, .42]], TRIM, .04).box(-.2, .345, .2, .5, SOFT, .02).line([[-1, .87], [1, .87]], SEAM, .01); for (let x = -.84; x < .9; x += .12) d.line([[x, .55], [x + .05, .74]], SOFT, .012);
    l.both(t => t.poly([[.3, .765], [1.05, .74], [1.05, .86], [.3, .82]], LENS, .03).line([[.02, .8], [.95, .81], [.86, .75], [.4, .775]], LED, .026).box(.76, .585, .9, .615, AMB, .006).box(.6, .585, .7, .615, HOUS, .006)); l.box(-.12, 1.0, .12, 1.012, BRK, .004);
  },
  front(d, l) {
    d.win([[-.72, .82], [.72, .82], [.46, 1.1], [-.46, 1.1]], .06, TRIM, .02).poly([[-.5, .34], [.5, .34], [.4, .16], [-.4, .16]], TRIM, .05); d.both(t => t.poly([[.58, .2], [.9, .2], [.94, .42], [.7, .36]], TRIM, .05));
    l.both(t => t.poly([[.5, .5], [.95, .56], [.98, .68], [.58, .56]], HOUS, .03).line([[.52, .515], [.7, .54], [.96, .665]], LAMP, .022).box(.72, .565, .8, .6, LAMP, .01));
  },
});
car('muscle', { // long hood, short deck, three-bar tail lamps
  len: 4.82, width: 1.95, height: 1.4, wr: .36, ax: [-1.5, 1.34], tw: .27, style: 1, lane: [1.4, 1.1, .8, .5], n: 2.2, fast: 2, pal: 'hot',
  lamp: { t: [.66, .86, 2.36], h: [.68, .7, -2.32] },
  geo(G, hi) {
    hull(G, { W: .975, zF: -2.41, zR: 2.41, rF: [.2, .22], rR: [.2, .2], bF: .1, bR: .06, arch: [-1.5, 1.34], ra: .41, wr: .36, sill: .2, sillF: .15, sillR: .27, rnd: .05, flare: .04, taper: .045,
      top: [[-2.41, .86], [-2.2, .9], [-1.4, .95], [-.7, .985], [.2, .955], [.95, 1.0], [1.4, 1.055], [2.2, 1.05], [2.41, 1.04]],
      wid: [[.2, .94], [.32, .975], [.5, .965], [.66, .985], [.8, 1], [.92, .985], [1.06, .92]],
      front: [[.15, .06], [.25, 0], [.42, .05], [.52, .07], [.8, .02], [.95, .1]], rear: [[.27, .14], [.4, .02], [.55, 0], [.66, .02], [.74, .07], [.96, .06], [1.03, .0], [1.08, .02]],
      crown: [[-2.41, .015], [-1.6, .055], [-.8, .06], [1.4, .02], [2.41, .012]] }, hi);
    cabin(G, { yb: .9, yr: 1.385, z0b: -.82, z0t: -.02, z1t: .72, z1b: 1.75, wb: .82, wt: .575, bulge: .05, bF: .16, bR: .1, rF: [.22, .18], rR: [.24, .3], rnd: .08, bz0: .06, bz1: .05, crown: .03 }, hi);
    G.box(.62, .06, .62, PAINT, 0, 1.0, -1.35, .028, .035); G.box(.5, .03, .02, WELL, 0, 1.015, -1.665); G.box(1.62, .035, .2, PLASTIC, 0, 1.085, 2.3, .014, -.12); G.box(1.7, .03, .16, PLASTIC, 0, .16, -2.36, .01);
    if (hi) for (const s of [-1, 1]) for (const z of [-.95, -1.03, -1.11]) G.box(.2, .008, .03, WELL, s * .45, 1.022, z);
    trimBits(G, hi, { mir: [.95, 1.03, -.42], handles: [[.52, .87]], hw: .965, plate: [.55, 2.42], ex: hi && [[.6, .3, 2.34], [.47, .3, 2.34], [-.6, .3, 2.34], [-.47, .3, 2.34]] });
  },
  side(d, l) {
    d.box(-3, 0, 3, .225, TRIM, 0).win([[-.56, 1.0], [.02, 1.295], [.34, 1.32], [.86, 1.22], [1.1, 1.07], [.98, 1.03]], .05, TRIM, .03).line([[.66, .98], [.6, 1.31]], TRIM, .07);
    d.line([[-.6, .99], [-.66, .8], [-.62, .3], [.6, .3], [.7, .6], [.72, 1.0]]).line([[-.98, .66], [.75, .62], [1.0, .74]], SOFT, .035).poly([[.98, .84], [1.2, .87], [1.16, .72], [1.02, .7]], TRIM, .04).line([[-2.3, .82], [-1.5, .92], [-.62, .955]], SEAM, .01); d.box(-1.02, .5, -.86, .66, TRIM, .02);
    d.line([[-2.6, .37], [-1.9, .4]], TRIM, .05).line([[-1.05, .375], [.93, .375]], 'rgb(0,0,235)', .05);
    l.box(2.2, .8, 2.6, .96, LENS, .02).line([[2.24, .88], [2.6, .88]], LED, .04); l.box(-2.6, .62, -2.24, .8, HOUS, .03).line([[-2.6, .78], [-2.28, .78]], LAMP, .018).box(-2.2, .56, -2.08, .595, AMB, .006);
  },
  rear(d, l) {
    d.win([[-.6, 1.1], [.6, 1.1], [.48, 1.3], [-.48, 1.3]], .06, TRIM, .02); headrests(d, 1.1, .36, .1); d.box(-.9, .76, .9, .985, TRIM, .04).poly([[-1, .1], [1, .1], [.84, .42], [-.84, .42]], TRIM, .04).box(-.28, .45, .28, .65, SOFT, .03).line([[-1, .7], [1, .7]], SEAM, .011).circ(0, .87, .05, CHR);
    l.both(t => { for (const x of [.36, .54, .72]) t.poly([[x, .785], [x + .12, .785], [x + .135, .96], [x + .015, .96]], LENS, .015).line([[x + .03, .81], [x + .04, .935], [x + .1, .935], [x + .09, .81]], LED, .018); t.box(.2, .8, .3, .84, HOUS, .008); }); l.box(-.16, 1.075, .16, 1.09, BRK, .004);
  },
  front(d, l) {
    d.win([[-.74, .98], [.74, .98], [.52, 1.34], [-.52, 1.34]], .05, TRIM, .02).poly([[-.88, .8], [.88, .8], [.82, .58], [-.82, .58]], TRIM, .05).poly([[-.62, .44], [.62, .44], [.54, .2], [-.54, .2]], TRIM, .05).line([[-.5, .69], [.5, .69]], SOFT, .015);
    l.both(t => t.circ(.68, .69, .085, HOUS).arc(.68, .69, .07, LAMP, .02).circ(.68, .69, .035, LAMP).circ(.48, .69, .05, HOUS).box(.72, .3, .84, .36, AMB, .01));
  },
});
const SEAT = S(.23, .09, .035, .6), CLOTH = S(.05, .07, .12, .9), SKIN = S(.42, .24, .16, .6), HAIR = S(.03, .02, .015, .8), PANE = S(.012, .014, .017, .08);
car('roadster', { // open two-seater with a driver in it
  len: 4.16, width: 1.84, height: 1.22, wr: .33, ax: [-1.26, 1.2], tw: .235, style: 0, lane: [1.2, 1.2, .8, .5], n: 1.5, fast: 2, pal: 'wild',
  lamp: { t: [.68, .76, 2.02], h: [.62, .66, -1.86] },
  geo(G, hi) {
    hull(G, { W: .92, zF: -2.08, zR: 2.08, rF: [.4, .4], rR: [.36, .3], bF: .2, bR: .12, arch: [-1.26, 1.2], ra: .375, wr: .33, sill: .18, sillF: .15, sillR: .24, rnd: .06, flare: .04, taper: .07,
      top: [[-2.08, .64], [-1.8, .76], [-1.26, .87], [-.75, .9], [-.3, .85], [.7, .86], [1.1, .95], [1.6, .93], [2.08, .84]],
      wid: [[.18, .93], [.32, .98], [.5, .96], [.64, .985], [.76, 1], [.86, .975], [.97, .9]],
      front: [[.15, .06], [.27, 0], [.45, .03], [.62, .14], [.8, .3]], rear: [[.24, .16], [.36, .03], [.5, 0], [.66, .02], [.76, .07], [.95, .16]],
      crown: [[-2.08, .02], [-1.2, .06], [-.7, .05], [0, .0], [.7, .01], [1.2, .04], [2.08, .02]] }, hi);
    G.box(1.36, .05, 1.2, WELL, 0, .865, .18, .02); for (const s of [-1, 1]) { // cockpit
      G.box(.5, .1, .46, SEAT, s * .34, .87, .12, .04); G.box(.5, .4, .14, SEAT, s * .34, 1.0, .5, .05, .2); G.box(.26, .16, .1, SEAT, s * .34, 1.2, .58, .04, .2); G.box(.34, .1, .5, PAINT, s * .34, .99, .92, .045, .16); G.box(.03, .4, .04, CHROME, s * .7, 1.05, -.52, .01, .62);
      if (hi) { G.cyl(.018, .2, CHROME, s * .34 - .15, 1.08, .66, 'y', 8); G.cyl(.018, .2, CHROME, s * .34 + .15, 1.08, .66, 'y', 8); }
    }
    G.box(1.38, .03, .03, CHROME, 0, 1.2, -.4, .01); G.box(1.34, .4, .008, PANE, 0, 1.05, -.52, 0, .62); G.box(1.3, .12, .3, PLASTIC, 0, .91, -.42, .04);
    G.box(.42, .42, .22, CLOTH, -.34, 1.0, .36, .07, .12); G.add(new THREE.SphereGeometry(.105, hi ? 14 : 6, hi ? 10 : 4), SKIN, -.34, 1.3, .32, 0, 0, 0, .9, 1.12, 1); G.add(new THREE.SphereGeometry(.112, hi ? 14 : 6, hi ? 8 : 4, 0, 6.283, 0, 1.75), HAIR, -.34, 1.325, .34, .35, 0, 0, .96, 1.05, 1.05);
    if (hi) for (const s of [-1, 1]) G.box(.09, .09, .4, CLOTH, -.34 + s * .2, .98, .1, .04, .5);
    trimBits(G, hi, { mir: [.86, .98, -.5], handles: [[.3, .78]], hw: .915, plate: [.5, 2.08], ex: hi && [[.5, .3, 2.0], [-.5, .3, 2.0]] });
  },
  side(d, l) {
    d.box(-3, 0, 3, .2, TRIM, 0).line([[-.56, .87], [-.62, .7], [-.58, .28], [.5, .28], [.6, .5], [.62, .88]]).line([[-.85, .6], [.6, .56], [.85, .66]], SOFT, .03).poly([[-.86, .62], [-.72, .62], [-.68, .44], [-.82, .46]], TRIM, .03).line([[-1.95, .64], [-1.26, .82], [-.6, .86]], SEAM, .01);
    l.poly([[1.62, .72], [2.3, .68], [2.3, .82], [1.7, .82]], LENS, .04).line([[1.7, .78], [2.3, .75]], LED, .026); l.poly([[-2.2, .56], [-2.1, .68], [-1.52, .8], [-1.6, .68]], HOUS, .05).line([[-2.05, .62], [-1.56, .765]], LAMP, .018).box(-1.7, .56, -1.6, .59, AMB, .004);
  },
  rear(d, l) {
    d.poly([[-1, .1], [1, .1], [.8, .38], [-.8, .38]], TRIM, .04).line([[-.62, .92], [-.6, .64], [.6, .64], [.62, .92]], SEAM, .011).box(-.24, .42, .24, .58, SOFT, .03);
    l.both(t => t.poly([[.44, .7], [1, .66], [1, .82], [.5, .8]], LENS, .05).ring([[.5, .715], [.9, .69], [.9, .79], [.54, .785]], LED, .022, .04).box(.62, .725, .72, .755, AMB, .006).circ(.66, .46, .03, LENS)); l.box(-.12, .875, .12, .888, BRK, .004);
  },
  front(d, l) {
    d.poly([[-.52, .5], [.52, .5], [.42, .22], [-.42, .22]], TRIM, .08).ring([[-.52, .5], [.52, .5], [.42, .22], [-.42, .22]], CHR, .016, .08);
    l.both(t => t.poly([[.46, .58], [.86, .62], [.9, .78], [.6, .72]], HOUS, .06).circ(.7, .67, .045, LAMP).line([[.5, .59], [.84, .63]], LAMP, .014));
  },
});
car('sportsuv', { // fast-back performance SUV
  len: 4.92, width: 2.02, height: 1.64, wr: .395, ax: [-1.48, 1.44], tw: .29, style: 1, lane: [1.2, 1.1, 1, .7], n: 3, fast: 1.5,
  lamp: { t: [.76, 1.06, 2.34], h: [.76, .86, -2.3] },
  geo(G, hi) {
    hull(G, { W: 1.01, zF: -2.46, zR: 2.46, rF: [.34, .34], rR: [.26, .24], bF: .16, bR: .1, arch: [-1.48, 1.44], ra: .45, wr: .395, sill: .28, sillF: .2, sillR: .32, rnd: .055, flare: .045, taper: .05,
      top: [[-2.46, .92], [-2.2, 1.0], [-1.5, 1.08], [-.95, 1.11], [0, 1.09], [1.0, 1.13], [1.5, 1.17], [2.46, 1.14]],
      wid: [[.28, .95], [.42, .98], [.6, .965], [.78, .985], [.92, 1], [1.04, .98], [1.18, .92]],
      front: [[.2, .06], [.32, 0], [.5, .02], [.8, .02], [.94, .08], [1.1, .22]], rear: [[.3, .16], [.44, .02], [.6, 0], [.76, .02], [.86, .08], [1.02, .02], [1.18, .06]] }, hi);
    cabin(G, { yb: 1.02, yr: 1.625, z0b: -1.18, z0t: -.3, z1t: .95, z1b: 2.3, wb: .88, wt: .61, bulge: .05, bF: .16, bR: .09, rF: [.24, .2], rR: [.24, .26], rnd: .085, bz1: .07, crown: .03 }, hi);
    G.box(1.1, .03, .22, PLASTIC, 0, 1.56, 1.24, .012, .26); G.box(1.3, .03, .16, PLASTIC, 0, 1.215, 2.34, .012, -.1); for (const x of [-.36, -.12, .12, .36]) G.box(.02, .12, .2, PLASTIC, x, .33, 2.34);
    trimBits(G, hi, { mir: [.99, 1.17, -.76], handles: [[.02, 1.0], [.98, 1.03]], hw: 1.0, plate: [.68, 2.47], fin: [1.64, .7], ex: hi && [[.68, .36, 2.36], [.55, .36, 2.36], [-.68, .36, 2.36], [-.55, .36, 2.36]] });
  },
  side(d, l) {
    d.box(-3, 0, 3, .33, TRIM, 0); for (const a of [-1.48, 1.44]) d.arc(a, .395, .465, TRIM, .05); d.win([[-.9, 1.14], [-.22, 1.5], [.3, 1.55], [.95, 1.5], [1.72, 1.25], [1.6, 1.19]], .06, TRIM, .03).line([[.2, 1.1], [.16, 1.58]], TRIM, .08).line([[1.14, 1.12], [1.1, 1.5]], TRIM, .05);
    d.line([[-.88, 1.1], [-.94, .9], [-.9, .4], [.12, .4], [.2, .65], [.2, 1.12]]).line([[.2, .4], [.86, .4], [.98, .68], [1.14, .92], [1.3, 1.17]]).line([[-2.3, .92], [-1.5, 1.04], [-.92, 1.08]], SEAM, .01).line([[-.86, .6], [.92, .66]], SOFT, .035).poly([[-1.0, .78], [-.9, .8], [-.88, .62], [-.98, .6]], TRIM, .02);
    l.poly([[2.0, 1.02], [2.7, .98], [2.7, 1.12], [2.1, 1.12]], LENS, .03).line([[2.05, 1.07], [2.7, 1.05]], LED, .03); l.poly([[-2.6, .78], [-2.6, .92], [-1.96, 1.0], [-2.04, .9]], HOUS, .03).line([[-2.6, .9], [-2.0, .985]], LAMP, .018).box(-2.08, .72, -1.98, .75, AMB, .004);
  },
  rear(d, l) {
    d.win([[-.62, 1.24], [.62, 1.24], [.5, 1.5], [-.5, 1.5]], .07, TRIM, .02); headrests(d, 1.24, .4, .12); d.poly([[-1.1, .1], [1.1, .1], [.92, .5], [-.92, .5]], TRIM, .04).box(-.32, .58, .32, .78, SOFT, .03).line([[-.78, 1.2], [-.76, .84], [.76, .84], [.78, 1.2]], SEAM, .011);
    l.both(t => t.poly([[0, 1.02], [1.1, .99], [1.1, 1.12], [0, 1.07]], LENS, .02).line([[0, 1.045], [1.1, 1.065]], LED, .024).line([[.62, 1.02], [1.1, 1.01]], LED, .016).box(.68, .9, .82, .93, AMB, .006).box(.5, .9, .62, .93, HOUS, .006)); l.box(-.15, 1.525, .15, 1.54, BRK, .004);
  },
  front(d, l) {
    d.win([[-.8, 1.12], [.8, 1.12], [.56, 1.56], [-.56, 1.56]], .05, TRIM, .02).poly([[-.5, .88], [.5, .88], [.62, .62], [.4, .5], [-.4, .5], [-.62, .62]], TRIM, .05).poly([[-.86, .46], [.86, .46], [.7, .24], [-.7, .24]], TRIM, .05); for (let y = .56; y < .86; y += .06) d.line([[-.52, y], [.52, y]], SOFT, .014); d.both(t => t.poly([[.72, .5], [.94, .52], [.94, .74], [.78, .7]], TRIM, .04));
    l.both(t => t.poly([[.56, .82], [1.05, .82], [1.05, .97], [.6, .91]], HOUS, .03).line([[.58, .9], [1.05, .955]], LAMP, .018).box(.66, .835, .74, .875, LAMP, .01).box(.79, .84, .87, .885, LAMP, .01));
  },
});
const BEACON = S(.5, .5, .55, .12, 0, 7), SIGN = S(.75, .55, .12, .4, 0, 8), LEDS = S(.03, .03, .03, .4), AMBS = S(.9, .32, .02, .5, 0, 8);
{ // city liveries on the sedan body
  const base = kinds.sedan;
  car('taxi', { ...base, n: 2.2, height: 1.62, pal: 'taxi', lane: [.8, 1, 1, 1], text: [-.85, 1.0, .5, .86],
    geo(G, hi) { base.geo(G, hi); G.box(.62, .15, .2, SIGN, 0, 1.525, .25, .035); G.box(.66, .03, .24, PLASTIC, 0, 1.45, .25, .01); },
    side(d, l) { base.side(d, l); for (let i = 0; i < 26; i++) for (const j of [0, 1]) if ((i + j) & 1) d.box(-.86 + i * .072, .7 - j * .06, -.86 + (i + 1) * .072, .76 - j * .06, TRIM, 0); d.text('CITY CAB', .06, .52, .17, TRIM, 'italic 900'); },
    rear(d, l) { base.rear(d, l); d.text('555-0190', 0, .62, .07, TRIM, '800'); }, front: base.front });
  car('police', { ...base, n: 1.3, height: 1.62, pal: 'police', lane: [.9, 1, 1, 1], fast: 1, style: 1, beacon: [.42, 1.53, .18], text: [-.9, 1.06, .36, .9],
    geo(G, hi) {
      base.geo(G, hi); G.box(1.16, .035, .3, PLASTIC, 0, 1.462, .18, .012); for (const s of [-1, 1]) G.box(.5, .085, .24, BEACON, s * .31, 1.52, .18, .03); G.box(.1, .08, .24, PLASTIC, 0, 1.52, .18, .02);
      for (const s of [-1, 1]) { G.box(.05, .5, .05, PLASTIC, s * .36, .55, -2.5, .015); G.box(.03, .012, .4, PLASTIC, s * .3, 1.12, 1.9); } G.box(1.1, .05, .05, PLASTIC, 0, .74, -2.5, .015); G.box(1.1, .05, .05, PLASTIC, 0, .45, -2.5, .015); G.cyl(.012, .5, PLASTIC, .4, 1.28, 2.0, 'y', 5);
    },
    side(d, l) { d.poly([[-2.6, .2], [-1.02, .2], [-.98, .96], [-2.6, .9]], TRIM, .02).poly([[1.3, .2], [2.6, .2], [2.6, 1.1], [1.5, 1.06], [1.14, .74]], TRIM, .02); base.side(d, l); d.text('POLICE', .08, .66, .25, TRIM, '900').text('EASTRIDGE', .08, .47, .085, TRIM, '700'); d.line([[-.84, .385], [.98, .385]], TRIM, .03); },
    rear(d, l) { base.rear(d, l); d.text('POLICE', 0, .955, .1, TRIM, '900').text('4417', -.5, .78, .08, TRIM, '800'); }, front(d, l) { base.front(d, l); } });
}
car('bus', { // low-floor city bus
  len: 12.1, width: 2.56, height: 3.18, wr: .48, ax: [-3.3, 2.95], tw: .28, dual: [0, 1], style: 2, lane: [0, .2, .9, 1.2], n: 1.6, slow: 1, pal: 'bus', inlit: 1,
  lamp: { t: [1.08, 1.02, 6.06], h: [.98, .82, -5.96] }, text: [-3.2, 1.6, .5, 1.3],
  geo(G, hi) {
    hull(G, { W: 1.28, zF: -6.05, zR: 6.05, rF: [.3, .26], rR: [.14, .13], bF: .12, bR: .03, arch: [-3.3, 2.95], ra: .56, wr: .48, sill: .3, sillF: .26, sillR: .36, rnd: .16, flare: 0, taper: .0,
      top: [[-6.05, 2.98], [-5.4, 3.0], [6.05, 3.0]], wid: [[.3, .975], [.5, 1], [1.3, 1], [2.5, .985], [3.0, .955]], front: [[.26, .05], [.4, 0], [1.1, .0], [1.4, .03], [3, .16]], rear: [[.36, .04], [.5, 0], [1.4, 0], [3, .05]], crown: [[-6, .02], [-5, .05], [6, .05]] }, hi);
    G.box(1.9, .2, 2.6, BIN, 0, 3.08, -2.4, .05); G.box(1.8, .18, 2.0, BIN, 0, 3.07, 3.3, .05); for (const s of [-1, 1]) G.box(.03, .05, 11.2, ALU, s * 1.285, 1.33, 0);
    G.box(1.5, .3, .03, LEDS, 0, 2.72, -5.98, .01); G.box(.9, .2, .03, LEDS, .2, 2.72, 6.03, .01); G.box(1.36, .13, .02, AMBS, 0, 2.72, -6.0); G.box(.34, .14, .02, AMBS, .42, 2.72, 6.05); G.box(2.3, .22, .1, PLASTIC, 0, .5, 6.03, .03); G.box(2.36, .24, .1, PLASTIC, 0, .46, -6.02, .04);
    for (const s of [-1, 1]) { G.box(.1, .5, .16, PLASTIC, s * 1.5, 2.15, -6.0, .04); G.box(.3, .04, .04, PLASTIC, s * 1.36, 2.42, -5.96); for (const x of [.1, 1.15]) G.box(.08, .04, .02, RED, s * x, 2.95, 6.0); G.box(.12, .12, .03, AMBER, s * 1.1, 2.5, 6.0, .02); }
    G.box(.33, .175, .012, PLASTIC, -.5, .86, 6.06, 0); G.add(new THREE.PlaneGeometry(.305, .152), PLATE, -.5, .86, 6.0675);
  },
  side(d, l) {
    d.box(-7, 0, 7, .36, TRIM, 0).box(-6.2, 1.38, 5.2, 2.62, TRIM, .1); for (let i = 0; i < 8; i++) d.box(-4.45 + i * 1.2, 1.46, -4.45 + i * 1.2 + 1.13, 2.54, GLASS, .06); d.box(-5.75, .5, -4.6, 2.54, TRIM, .06).box(-5.68, .58, -5.2, 2.48, GLASS, .04).box(-5.14, .58, -4.67, 2.48, GLASS, .04);
    for (let i = 0; i < 8; i++) d.line([[-4.45 + i * 1.2, 2.2], [-3.32 + i * 1.2, 2.2]], TRIM, .03).box(-4.2 + i * 1.2, 1.46, -3.8 + i * 1.2, 1.78, 'rgb(110,255,0)', .08); d.poly([[2.0, .36], [6.2, .36], [6.2, 1.38], [3.4, 1.38]], TRIM, .02); d.line([[-7, .72], [7, .72]], SEAM, .012); d.text('EASTRIDGE TRANSIT', -.75, .98, .27, TRIM, 'italic 900');
    for (const z of [3.9, 4.6, 5.3]) d.box(z, .55, z + .55, 1.2, SOFT, .03); l.box(5.93, .8, 6.2, 1.5, LENS, .02); for (const z of [-4.6, -.2, 2.1]) l.box(z - .06, .52, z + .06, .58, AMB, .01); l.box(5.6, .52, 5.75, .58, LED, .01); l.poly([[-6.2, .66], [-6.2, .94], [-5.84, .94], [-5.9, .68]], HOUS, .03);
  },
  rear(d, l) {
    d.box(-.95, 1.72, .95, 2.52, GLASS, .1); for (const x of [-.72, -.3, .3, .72]) d.box(x - .17, 1.74, x + .17, 2.04, 'rgb(110,255,0)', .08); d.ring([[-.95, 1.72], [.95, 1.72], [.95, 2.52], [-.95, 2.52]], TRIM, .05, .1); d.box(-.98, .62, .98, 1.56, SEAM, .04).box(-.96, .64, .96, 1.54, PNT, .04); for (let y = 1.12; y < 1.5; y += .055) d.line([[-.85, y], [.85, y]], TRIM, .026); d.box(-2, 0, 2, .42, TRIM, 0).text('STOPS OFTEN', .32, .96, .09, TRIM, '800').text('ROUTE 27', .32, .82, .1, TRIM, '900');
    l.both(t => t.box(1.03, .74, 1.24, 1.5, HOUS, .04).circ(1.135, 1.38, .09, LENS).circ(1.135, 1.38, .06, LED).circ(1.135, 1.14, .08, AMB).circ(1.135, .9, .085, LENS).circ(1.135, .9, .05, LED)); l.box(-.4, 2.6, .0, 2.64, BRK, .01);
  },
  front(d, l) {
    d.box(-1.14, 1.24, 1.14, 2.5, GLASS, .12).ring([[-1.14, 1.24], [1.14, 1.24], [1.14, 2.5], [-1.14, 2.5]], TRIM, .07, .12).line([[0, 1.24], [0, 2.5]], TRIM, .03).box(-2, 0, 2, .4, TRIM, 0).box(-.6, .5, .6, .66, TRIM, .03).line([[-.7, 1.02], [.7, 1.02]], CHR, .03);
    l.both(t => t.poly([[.72, .7], [1.3, .7], [1.3, .96], [.78, .94]], HOUS, .06).circ(.88, .82, .07, LAMP).circ(1.05, .82, .06, LAMP).box(1.14, .74, 1.2, .9, AMB, .01)); for (const x of [-.6, 0, .6]) l.box(x - .06, 2.92, x + .06, 2.95, AMB, 0);
  },
});
const DRUM = S(.62, .62, .59, .45), BAND = S(.42, .05, .02, .45);
car('mixer', { // concrete mixer, striped drum
  len: 9.3, width: 2.5, height: 3.86, wr: .5, ax: [-3.35, 1.55, 2.9], tw: .28, dual: [0, 1, 1], style: 2, lane: [0, .15, .9, 1.2], n: 1.3, slow: 1, pal: 'mixer',
  lamp: { t: [.98, .98, 4.62], h: [.86, 1.0, -4.5] },
  geo(G, hi) {
    hull(G, { W: 1.1, zF: -4.65, zR: -1.9, rF: [.34, .34], rR: [.05, .05], bF: .14, bR: 0, arch: [-3.35], ra: .6, wr: .5, sill: .42, sillF: .36, rnd: .07, taper: .03, top: [[-4.65, 1.45], [-4.3, 1.6], [-3.5, 1.7], [-1.9, 1.74]], wid: [[.36, .96], [.55, 1], [1.2, .985], [1.74, .92]], front: [[.36, .1], [.5, 0], [.8, .02], [1.2, .06], [1.6, .2]], rear: [[.3, 0], [2, 0]] }, hi);
    cabin(G, { yb: 1.6, yr: 2.86, z0b: -3.35, z0t: -2.95, z1t: -1.85, z1b: -1.82, wb: 1.06, wt: .96, bulge: .03, bF: .12, bR: 0, rF: [.22, .2], rR: [.08, .08], rnd: .14, bz0: .05, bz1: 0 }, hi);
    for (const x of [-.45, .45]) G.box(.14, .3, 7.2, STEEL, x, .98, 1.0); for (const s of [-1, 1]) { G.box(.62, .05, 2.9, STEEL, s * .93, 1.12, 2.2, .02); G.box(.6, .6, .02, RUBBER, s * .93, .66, 3.62); G.cyl(.3, 1.1, ALU, s * .95, .78, -1.0, 'z', hi ? 14 : 7); if (hi) G.cyl(.07, 2.2, CHROME, s * .86, 2.35, -1.66, 'y', 10); }
    // drum: axis tilted back and up
    const nu = hi ? 28 : 10, prof = [[-1.45, .2], [-1.4, .78], [-1.1, .98], [-.4, 1.17], [.35, 1.17], [1.5, .95], [2.7, .56], [3.0, .52], [3.02, .3]], ta = .19, cy = 2.36, cz = .25, at3 = (z, r, a, out) => { const y0 = Math.sin(a) * r, x = Math.cos(a) * r; out.push(x, cy + y0 * Math.cos(ta) + z * Math.sin(ta), cz + z * Math.cos(ta) - y0 * Math.sin(ta)); };
    const rad = curve(prof), pts = []; for (const [z, r] of prof) for (let i = 0; i < nu; i++) at3(z, r, -i / nu * 6.28319, pts); G.group([{ nu, nv: prof.length, pts, mat: DRUM, closed: true }]);
    for (const ph of [0, 3.1416]) { const p = [], n = hi ? 40 : 12; for (let i = 0; i <= n; i++) { const t = i / n, z = lerp(-1.05, 2.6, t), a = ph + t * 9.5; for (const dz of [-.17, .17]) at3(z + dz, rad(z + dz) + .012, a, p); } G.group([{ nu: 2, nv: n + 1, pts: p, mat: BAND }]); }
    G.box(1.5, .9, .16, STEEL, 0, 1.55, -1.28, .02); for (const s of [-1, 1]) G.box(.12, 1.35, .14, STEEL, s * .62, 1.75, 2.75, 0, -.12); G.box(1.4, .14, .2, STEEL, 0, 2.3, 2.85, .02);
    G.cyl(.3, .55, BIN, 0, 3.42, 3.5, 'y', hi ? 14 : 7, .6); G.box(.56, .07, 1.5, BIN, 0, 1.92, 3.95, .02, .62); for (const s of [-1, 1]) G.box(.05, .22, 1.5, BIN, s * .28, 2.0, 3.97, 0, .62); G.box(.5, .4, .2, BIN, 0, 2.62, 3.42, .03, .3);
    if (hi) { for (const x of [.72, 1.02]) G.box(.035, 2.1, .035, ALU, x, 2.2, 3.7); for (let y = 1.3; y < 3.2; y += .3) G.box(.3, .03, .03, ALU, .87, y, 3.7); } G.cyl(.32, 1.0, ALU, .0, 1.62, -1.62, 'x', hi ? 14 : 7);
    G.box(2.4, .16, .14, STEEL, 0, .92, 4.55); G.box(2.2, .1, .1, STEEL, 0, .55, 4.5); for (const s of [-1, 1]) { G.box(.24, .13, .04, RED, s * .98, .95, 4.64, .012); G.box(.1, .1, .04, WHITE, s * .76, .95, 4.64, .012); G.box(.14, .09, .04, AMBER, s * 1.0, .8, 4.6, .01); G.box(.1, .4, .1, STEEL, s * .7, .74, 4.5); }
    G.box(2.4, .05, .02, S(.6, .02, .02, .4), 0, 1.035, 4.6); G.cyl(.06, .12, AMBER, 0, 2.95, -2.2, 'y', 8);
    trimBits(G, hi, { mir: [1.2, 2.2, -3.2], big: 1.6, handles: [[-2.1, 1.62]], hw: 1.08, plate: [.74, 4.6, .3] });
  },
  side(d, l) {
    d.box(-5, 0, -1.9, .46, TRIM, 0).win([[-3.02, 1.86], [-2.86, 2.52], [-2.06, 2.52], [-2.06, 1.86]], .06, TRIM, .04).line([[-3.1, 1.8], [-3.0, 1.2], [-2.7, .6], [-1.96, .6], [-1.96, 2.62], [-2.9, 2.62]], SEAM, .018).text('GRITSTONE', -2.5, 1.42, .16, TRIM, '900');
    l.poly([[-4.8, .88], [-4.8, 1.12], [-4.1, 1.26], [-4.2, 1.02]], HOUS, .05).box(-4.3, 1.04, -4.18, 1.13, AMB, .01);
  },
  rear() {},
  front(d, l) {
    d.win([[-.94, 1.82], [.94, 1.82], [.86, 2.54], [-.86, 2.54]], .08, TRIM, .04).box(-1.3, 0, 1.3, .52, TRIM, 0).poly([[-.5, 1.4], [.5, 1.4], [.56, .7], [-.56, .7]], TRIM, .07).ring([[-.5, 1.4], [.5, 1.4], [.56, .7], [-.56, .7]], CHR, .045, .07); for (let y = .8; y < 1.38; y += .1) d.line([[-.52, y], [.52, y]], CHR, .022);
    l.both(t => t.poly([[.66, .86], [1.2, .86], [1.2, 1.2], [.7, 1.12]], HOUS, .05).circ(.82, .99, .065, LAMP).circ(.99, 1.0, .055, LAMP));
  },
});
const NAMES = ['sedan', 'crossover', 'bigsuv', 'pickup', 'hatch', 'van', 'boxtruck', 'semi', 'supercar', 'muscle', 'roadster', 'sportsuv', 'taxi', 'police', 'bus', 'mixer'];
function buildGeo(name, hi, ranges, G = new Geo()) {
  const k = kinds[name], i0 = G.i.length; G.kind = k; G.hi = hi; k.geo(G, hi);
  k.ax.forEach((z, i) => { for (const s of [-1, 1]) { const w = k.dual?.[i] ? k.tw * 2.1 : k.tw, x = (name === 'semi' && i ? 1.27 : name === 'boxtruck' && i ? 1.16 : k.width / 2 - .02 - (k.style === 2 && !i ? .05 : 0)) - w / 2; wheel(G, s * x, k.wr, z, w, hi, k.style); } });
  ranges.push(G.i.length - i0); return hi ? buildGeo(name, false, ranges, G) : G.build();
}

// beyond 190 m: a car or a box silhouette (about 50 triangles), unit sized and scaled per instance
function buildFar(box) {
  const G = new Geo(), GL = S(.012, .014, .017, .12), rb = (w, h, d, m, x, y, z) => G.box(w, h, d, m, x, y, z); G.hi = true;
  if (box) { rb(1, .7, .8, S(.5, .5, .48, .5, 0, 0, 1), 0, .63, .1); rb(.86, .46, .22, S(.5, .5, .5, .4, 0, 0, 1), 0, .38, -.38); rb(.8, .14, .9, WELL, 0, .12, 0); }
  else { rb(1, .42, 1, PAINT, 0, .39, 0); rb(.84, .3, .5, GL, 0, .72, .06); rb(.74, .05, .4, PAINT, 0, .89, .08); rb(.9, .16, .86, WELL, 0, .1, 0); }
  for (const s of [-1, 1]) { G.add(new THREE.PlaneGeometry(.2, box ? .04 : .09), RED, s * .38, box ? .24 : .5, .503); G.add(new THREE.PlaneGeometry(.2, box ? .05 : .09), WHITE, s * .37, box ? .27 : .44, -.503, 0, Math.PI); }
  return G.build();
}

/* ============================== textures ============================== */
const ROW = 384, CELL = NAMES.length;
function atlas(which) {
  return canvasTex(2048, ROW * CELL, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, 2048, ROW * CELL); const no = new Proxy({}, { get: () => () => no }), bezel = q => { const lens = c => c === LENS || c === HOUS, b = { poly(pts, col, r) { if (lens(col)) q.ring(pts, TRIM, .018, r); return b; }, box(a, y, d, e, col, r = .02) { if (lens(col) && e - y > .06) q.ring([[a, y], [d, y], [d, e], [a, e]], TRIM, .016, r); return b; }, both(fn) { q.both(() => fn(b)); return b; } }; for (const k of ['line', 'circ', 'ring', 'arc', 'win', 'text']) b[k] = () => b; return b; };
    NAMES.forEach((n, r) => {
      const k = kinds[n], cell = (x0, w, span, fn) => { c.save(); c.beginPath(); c.rect(x0, r * ROW, w, ROW); c.clip(); c.setTransform(w / span, 0, 0, -ROW / (k.height * 1.04), x0 + w / 2, (r + 1) * ROW); const p = painter(c); fn.call(k, which ? no : p, which ? p : bezel(p)); if (!which && fn === k.side) for (const [z, y] of k.grip || []) p.box(z - .125, y - .034, z + .125, y + .036, SEAM, .03).box(z - .112, y - .022, z + .112, y + .026, SOFT, .025); c.restore(); };
      cell(0, 1024, k.len * 1.03, k.side); cell(1024, 512, k.width * 1.06, k.front); cell(1536, 512, k.width * 1.06, k.rear);
    });
  }, { srgb: false, aniso: 8 });
}
const plates = () => canvasTex(512, 512, (c) => {
  const r = rng(77), L = 'ABCDEFGHJKLMNPRSTVWXYZ', pick = s => s[(r() * s.length) | 0];
  for (let i = 0; i < 16; i++) {
    const x = (i % 4) * 128, y = (i >> 2) * 128; c.save(); c.translate(x, y); c.scale(1, 2); const st = i % 3;
    c.fillStyle = st === 0 ? '#eef0f0' : st === 1 ? '#e8ecf4' : '#f1ecd8'; c.fillRect(0, 0, 128, 64); c.fillStyle = st === 0 ? '#25406f' : st === 1 ? '#8b2430' : '#2d5a3c'; c.fillRect(0, 0, 128, 9); c.fillRect(0, 60, 128, 4);
    c.fillStyle = '#1b2233'; c.font = 'bold 34px "Arial Narrow",Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(pick(L) + pick(L) + pick(L) + ' ' + (1000 + ((r() * 8999) | 0)), 64, 37, 116); c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 2; c.strokeRect(1, 1, 126, 62); c.restore();
  }
});

// invented haulage companies: a 14 m trailer side and a 2.2:1 box side (also the band on the rear doors) per row
const LR = 6, LH = 288, LT = 1416, LB = 1424;
const liveries = () => canvasTex(2048, LR * LH, g => {
  const F = '"Helvetica Neue",Arial,sans-serif', fit = (t, x, y, max, size, f) => { let z = size; do g.font = `${f} ${z -= 2}px ${F}`; while (g.measureText(t).width > max); g.fillText(t, x, y); };
  const row = (i, bg, fn) => { g.save(); g.beginPath(); g.rect(0, i * LH, 2048, LH); g.clip(); g.translate(0, i * LH); g.fillStyle = bg; g.fillRect(0, 0, 2048, LH); g.textBaseline = 'middle'; g.textAlign = 'center'; for (const [x, w] of [[0, LT], [LB, 624]]) { g.save(); g.beginPath(); g.rect(x, 0, w, LH); g.clip(); g.translate(x, 0); fn(w, w > 900); g.restore(); } g.restore(); };
  row(0, '#e4e5e2', (w, big) => { g.fillStyle = '#173f78'; g.beginPath(); g.moveTo(0, 226); g.lineTo(w * .55, 226); g.lineTo(w * .62, 196); g.lineTo(w, 196); g.lineTo(w, 214); g.lineTo(w * .63, 214); g.lineTo(w * .56, 244); g.lineTo(0, 244); g.fill(); const x = big ? 250 : 74; g.lineWidth = 13; g.strokeStyle = '#d8541e'; g.beginPath(); g.moveTo(x - 46, 146); g.lineTo(x, 60); g.lineTo(x + 46, 146); g.moveTo(x - 20, 146); g.lineTo(x, 106); g.lineTo(x + 20, 146); g.stroke(); g.fillStyle = '#173f78'; fit('NORTHLOOP', big ? 700 : 370, 92, big ? 720 : 430, 150, '900 italic'.split(' ').reverse().join(' ')); g.fillStyle = '#4a5058'; fit('FREIGHT SYSTEMS', big ? 700 : 370, 166, big ? 560 : 380, 50, '600'); });
  row(1, '#1d5a3c', (w, big) => { g.fillStyle = '#f0e6c8'; fit('Hollis & Daughters', w / 2, big ? 112 : 104, w * .84, 170, 'italic 800'); g.fillStyle = '#e2b13c'; fit(big ? 'FARM EGGS   •   MILK   •   BUTTER   •   SINCE 1931' : 'FARM EGGS • MILK • BUTTER', w / 2, 206, w * .8, 50, '700'); g.fillRect(0, 252, w, 12); });
  row(2, '#dfe2e4', (w, big) => { const c = g.createLinearGradient(0, 0, w, 0); c.addColorStop(0, '#0f8fb4'); c.addColorStop(1, '#0a4f86'); g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * .4, 0); g.quadraticCurveTo(w * .28, 150, w * .5, LH); g.lineTo(0, LH); g.fill(); g.fillStyle = '#fff'; g.save(); g.translate(w * .17, 140); g.lineWidth = 11; g.strokeStyle = '#fff'; for (let i = 0; i < 6; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -92); g.moveTo(-22, -74); g.lineTo(0, -52); g.lineTo(22, -74); g.stroke(); } g.restore(); g.fillStyle = '#0a4f86'; fit('POLARIS LANE', w * .72, 108, w * .5, 128, '900'); g.fillStyle = '#4c5a66'; fit('REFRIGERATED TRANSPORT', w * .72, 186, w * .46, 46, '600'); });
  row(3, '#8c2a1f', (w, big) => { g.fillStyle = '#f2ece2'; fit('REDBUD', w / 2, 118, w * .8, big ? 230 : 170, '900'); fit('INTERMODAL', w / 2, 232, w * .5, 50, '700'); g.fillStyle = 'rgba(242,236,226,.9)'; g.fillRect(w * .06, 228, w * .16, 8); g.fillRect(w * .78, 228, w * .16, 8); });
  row(4, '#f0c022', (w, big) => { g.fillStyle = '#17181a'; for (let x = -40; x < w; x += 64) { g.beginPath(); g.moveTo(x, LH); g.lineTo(x + 32, LH); g.lineTo(x + 62, LH - 34); g.lineTo(x + 30, LH - 34); g.fill(); } fit('QUICKSTACK', w * .5, 100, w * .86, 168, 'italic 900'); fit(big ? 'TOOL & EQUIPMENT RENTAL     1-555-0118' : 'TOOL & EQUIPMENT RENTAL', w * .5, 200, w * .8, 50, '700'); });
  row(5, '#d5d6d3', (w, big) => { g.fillStyle = '#5a5f64'; fit('TARRANT LEASING', big ? w * .8 : w / 2, 70, w * .3 + (big ? 0 : 160), 44, '700'); fit('UNIT 88-4170', big ? w * .8 : w / 2, 116, w * .3, 32, '500'); });
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${i & 1 ? '255,255,255' : '40,34,28'},${Math.random() * .05})`; g.fillRect(Math.random() * 2048, Math.random() * LR * LH, 20 + Math.random() * 160, 1 + Math.random() * 3); } // wear
}, { aniso: 8 });

/* ============================== material ============================== */
function carMaterial(shared, idx, k) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .4, metalness: 0, clearcoat: 1, clearcoatRoughness: .04 });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared, { uCell: { value: new THREE.Vector4(idx, k.len * 1.03, k.height * 1.04, k.width * 1.06) }, uBox: { value: new THREE.Vector4(...(k.cargo || [0, 1, 0, 1])) }, uTx: { value: new THREE.Vector4(...(k.text || [1, 0, 0, 0])) }, uIn: { value: k.inlit || 0 }, uFlat: { value: k.flat || .955 } });
    sh.vertexShader = `attribute vec3 aCo; attribute vec4 aMt; attribute vec2 aWh, aUv; attribute vec4 iPaint, iState, iMisc;
uniform vec4 uBox; varying vec3 vCo, vOb, vON, vPl, vAz; varying vec4 vMt, vPa, vSt; varying float vBl;
` + sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
 vCo=aCo; vMt=aMt; vPa=iPaint; vSt=iState; vBl=iMisc.x; vOb=position; vON=normal;
 vPl=vec3((vec2(mod(iMisc.y,4.),floor(iMisc.y/4.))+vec2(aUv.x,1.-aUv.y))/4.,0.); vPl.y=1.-vPl.y; vAz=mat3(viewMatrix)*mat3(modelMatrix)*instanceMatrix[2].xyz;
 if(aWh.x>0.) vPl=vec3(aUv,-1.);
 else if(aMt.w>5.5&&aMt.w<6.5){ vPl.z=mod(iMisc.y,6.); vPl.y=(position.y-uBox.z)/(uBox.w-uBox.z); bool semi=uBox.y>5.;
  if(abs(normal.x)>.6){ float u=(position.z-uBox.x)/(uBox.y-uBox.x); if(position.x>0.) u=1.-u; vPl.x=semi?u*.6914:.6953+u*.3047; }
  else { vPl.x=.6953+(position.x/2.46+.5)*.3047; vPl.y=(position.y-uBox.w+1.55)/1.12; } }
 float wc=cos(iState.w), ws=-sin(iState.w); if(aWh.x>0.) objectNormal=vec3(objectNormal.x, wc*objectNormal.y-ws*objectNormal.z, ws*objectNormal.y+wc*objectNormal.z);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
 if(aWh.x>0.){ vec2 q=transformed.yz-aWh; transformed.yz=aWh+vec2(wc*q.x-ws*q.y, ws*q.x+wc*q.y); }
 else { float h=transformed.y-.35; transformed.y+=iMisc.z*transformed.x+iMisc.w*transformed.z; transformed.x-=iMisc.z*h; transformed.z-=iMisc.w*h; }`);
    sh.fragmentShader = `uniform sampler2D uDet,uLit,uPlate,uLiv; uniform vec4 uCell,uBox,uTx; uniform float uNight,uRefl,uIn,uFlat; uniform vec3 uHor,uZen,uGnd;
varying vec3 vCo, vOb, vON, vPl, vAz; varying vec4 vMt, vPa, vSt; varying float vBl; vec2 nP=vec2(0.); bool sdN=true;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
` + sh.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n { vec3 up=normalize(vec3(viewMatrix[1][0],viewMatrix[1][1],viewMatrix[1][2])), az=normalize(vAz); normal=normalize(normal+(sdN?az:cross(up,az))*nP.x+up*nP.y); }').replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal=normal;').replace('#include <color_fragment>', `
 vec3 alb=mix(vCo,vPa.rgb,vMt.x), em=vec3(0.); float ro=mix(vMt.y,.36,vMt.x), me=mix(vMt.z,vPa.a,vMt.x), cc=vMt.x, spc=0., ty=vMt.w;
 float raw=vOb.x<0.?vSt.y:vSt.z, bcn=step(1.5,raw), blk=raw-2.*bcn, brk=vSt.x; const vec3 cR=vec3(1.,.045,.018), cA=vec3(1.,.32,.03), cW=vec3(1.,.95,.86);
 float tl=uNight*1.1+.05;
 vec2 yy=vec2(0.,1.-(uCell.x+1.-vOb.y/uCell.z)/${CELL}.);
 float zS=vOb.x>0.&&vOb.z>uTx.x&&vOb.z<uTx.y&&vOb.y>uTx.z&&vOb.y<uTx.w?uTx.x+uTx.y-vOb.z:vOb.z; /* lettering reads the right way round on both sides */ vec2 uS=vec2((zS/uCell.y+.5)*.5,yy.y), uE=vec2(.5+.25*(vOb.x/uCell.w+.5)+(vON.z>0.?.25:0.),yy.y);
 vec2 sx=dFdx(uS), sy=dFdy(uS); vec2 ex=vec2(dFdx(vOb.x)*.25/uCell.w,sx.y), ey=vec2(dFdy(vOb.x)*.25/uCell.w,sy.y);
 vec3 on=normalize(vON), an=abs(on); vec2 lx=dFdx(vPl.xy), ly=dFdy(vPl.xy); vec3 fw=fwidth(vOb); float px=max(fw.x,max(fw.y,fw.z)); bool cargo=ty>5.5&&ty<6.5, sd=sdN; float lensK=0., sm=0.; vec3 d=vec3(0.); sdN=an.x>an.z; sd=sdN;
 if(cargo||(ty>.5&&ty<1.5)){
  if(an.y<uFlat){ vec2 uv=sd?uS:uE, gx=sd?sx:ex, gy=sd?sy:ey;
   d=textureGrad(uDet,uv,gx,gy).rgb; vec3 l=textureGrad(uLit,uv,gx,gy).rgb;
   if(px<.014){ float k=1.-smoothstep(.006,.014,px); vec2 e=sd?vec2(.0045/uCell.y,0.):vec2(.0022/uCell.w,0.); nP=k*vec2(d.r-textureGrad(uDet,uv+e,gx,gy).r, d.r-textureGrad(uDet,uv+vec2(0.,.009/uCell.z/8.),gx,gy).r)*-.9*step(d.g,.3); } // bevelled shut-lines
   sm=smoothstep(.12,.72,d.r);
   float ch=smoothstep(.68,.88,min(d.g,d.b)), gl=smoothstep(.35,.65,d.g)*(1.-ch), tr=smoothstep(.35,.65,d.g+d.b)*(1.-ch);
   alb*=1.-(.25*d.r+.68*sm)*(1.-gl);
   alb=mix(alb,vec3(.013),tr); ro=mix(ro,.5,tr); me=mix(me,0.,max(tr,gl)); cc=mix(mix(cc,0.,max(tr,ch)),1.,gl);
   float wy=clamp((vOb.y/uCell.z-.6)*3.,0.,1.); alb=mix(alb,mix(vec3(.022,.024,.025),vec3(.0035,.005,.0065),smoothstep(.0,.75,wy))*(1.+d.r*4.*(1.-.5*wy)),gl); ro=mix(ro,.05,gl); spc=gl; em+=vec3(1.,.86,.62)*uIn*uNight*gl*(.05+.3*smoothstep(.62,.8,vOb.y/uCell.z))*(1.-.8*d.r);
   alb=mix(alb,vec3(.62),ch); me=mix(me,1.,ch); ro=mix(ro,.18,ch);
   float bo=smoothstep(.55,.85,min(l.r,l.b)), rd=smoothstep(.2,.42,l.r)*(1.-bo), rh=smoothstep(.6,.95,l.r)*(1.-bo), am=smoothstep(.35,.65,l.g), wh=smoothstep(.2,.4,l.b)*(1.-bo), wl=smoothstep(.6,.95,l.b)*(1.-bo), lens=max(max(rd,am),max(wh,bo)); lensK=lens;
   if(lens>.01){ float rk=1.-smoothstep(.004,.012,px); vec2 cq=vec2((sd?vOb.z:vOb.x)*42.,vOb.y*42.); float rib=1.-rk*.42*smoothstep(.25,.5,max(abs(fract(cq.x)-.5),abs(fract(cq.y)-.5)*.9)); // LED cells
    vec3 la=mix(mix(vec3(.19,.006,.008)*rib,vec3(.32,.09,.012)*rib,am),mix(vec3(.10,.105,.11),vec3(.75),wl)*rib,wh); la=mix(la,vec3(.05,.004,.004),bo);
    alb=mix(alb,la,lens); ro=mix(ro,.12,lens); me=mix(me,wh*.55*(1.-wl),lens); cc=mix(cc,1.,lens);
    em+=cR*rd*(tl*(.14+rh*1.5)+brk*(.55+rh*6.))*rib; em+=cR*bo*brk*7.; em+=cA*am*(blk*7.+(sd?uNight*1.3:0.));
    if(on.z<0.||sd) em+=cW*wl*(1.1+uNight*8.)*(sd?.25:1.); }
  }
  if(cargo){ vec2 p=vec2(sd?vOb.z:vOb.x,vOb.y); float rw=vPl.z, keep=step(d.g+d.b,.3)*(1.-lensK); bool semi=uBox.y>5.;
   if(an.y<.6&&(sd||on.z>0.)){ vec2 lu=vec2(vPl.x,1.-(rw+1.-clamp(vPl.y,.01,.99))/6.); alb=mix(alb,textureGrad(uLiv,lu,lx/vec2(1.,6.),ly/vec2(1.,6.)).rgb*(1.-(.25*d.r+.68*sm)),keep); }
   ro=mix(.5,.40+.2*vn(p*3.),keep); cc=.18*keep*(1.-lensK); 
   float k1=1.-smoothstep(.02,.09,px), k2=1.-smoothstep(.003,.012,px);
   if(sd){
    if(abs(rw-1.)<.5||abs(rw-3.)<.5){ float c=fract(p.x/.27), up=smoothstep(.08,.2,c)-smoothstep(.58,.7,c), tl=(step(.08,c)*step(c,.2)-step(.58,c)*step(c,.7)); nP.x-=tl*.75*k1; alb*=1.-k1*(.16*(1.-up)); } // corrugated
    else { float c=fract((p.x-uBox.x)/.61), dd=min(c,1.-c)*.61, sg=c<.5?-1.:1.; alb*=1.-.5*k1*(1.-smoothstep(.004,.010+px,dd)); nP.x+=sg*.35*k1*smoothstep(.04,.03,dd)*smoothstep(.018,.026,dd);
     vec2 rv=vec2(dd-.02,(fract(p.y/.105)-.5)*.105); float rl=length(rv), rb=k2*(1.-smoothstep(.006,.009,rl)); nP+=vec2(-sg*rv.x,rv.y)/max(rl,.001)*rb*.6; alb*=1.-.22*k2*(1.-smoothstep(.008,.014,length(rv+vec2(0.,.004))))*(1.-rb);
     nP+=(vec2(vn(p*vec2(1.7,1.)+rw*7.),vn(p*vec2(1.7,1.)+31.))-.5)*.09; } // oil-canning
   } else if(on.z>0.){
    if(semi){ float xr=abs(p.x); for(int i=0;i<2;i++){ float e=(xr-(i==0?.36:.78))/.021, in1=1.-smoothstep(.9,1.1+px*30.,abs(e)); alb*=1.-.45*(1.-smoothstep(1.,2.6,abs(e-.8*sign(p.x)))); alb=mix(alb,vec3(.5,.51,.52),in1); me=mix(me,.9,in1); ro=mix(ro,.3,in1); nP.x+=e*sign(p.x)*in1*.8; } }
    else if(abs(p.x)<1.1&&p.y>1.05&&p.y<3.22){ float c=fract((p.y-1.05)/.31); nP.y+=k1*(c-.5)*.28; alb*=1.-.6*k1*(1.-smoothstep(.012,.03+px,min(c,1.-c)*.31)); vec2 rv=vec2(abs(fract(p.x/.55)-.5)*.55-.0,(c-.12)*.31); alb*=1.-.4*k2*(1.-smoothstep(.007,.011,length(rv))); }
   }
   float n1=vn(p*vec2(1.4,.6)+rw*11.), st=vn(vec2(p.x*8.+rw*5.,p.y*.4)), hb=(p.y-uBox.z)/(uBox.w-uBox.z);
   float gr=smoothstep(.62,-.12,hb+.35*(n1-.5)); alb=mix(alb,vec3(.085,.074,.06),gr*(sd?.5:.62)); // road film
   alb*=1.-.3*smoothstep(.58,.9,st)*smoothstep(-.1,.9,hb); // rain streaks from the roof rail
   float rs=smoothstep(.74,.93,vn(vec2(p.x*13.+3.,p.y*.7+rw)))*(smoothstep(.75,1.,hb)+smoothstep(.3,.02,hb)*.8); alb=mix(alb,vec3(.2,.075,.025),rs*.6); // rust
   ro=min(1.,ro+gr*.3);
   float tb=semi?1.335:1.055, ty0=smoothstep(0.,.004+px,p.y-tb)*smoothstep(0.,.004+px,tb+.055-p.y), rd2=smoothstep(.48,.52,fract(p.x/.6)); vec3 tc=mix(vec3(.62,.62,.6),vec3(.5,.02,.02),rd2);
   if(!sd&&on.z>0.&&semi){ float a=abs(p.x), L1=step(3.78,p.y)*step(p.y,3.835)*step(.86,a)*step(a,1.16), L2=step(1.105,a)*step(a,1.16)*step(3.52,p.y)*step(p.y,3.835); float q=max(L1,L2); tc=mix(tc,vec3(.62),q); ty0=max(ty0,q); }
   ty0*=(sd||on.z>0.)?1.:0.; alb=mix(alb,tc*(1.-.35*gr),ty0); em+=tc*ty0*uNight*(sd?.16:.5); }
  else { float dn=vn(vec2(vOb.z*2.2+vOb.x*3.,vOb.y*5.)+vPl.z), lo=smoothstep(.95,.2,vOb.y+.35*(dn-.5)); alb=mix(alb,vec3(.10,.09,.078),lo*(.22+.25*dn)*vMt.x*step(.05,cc)); ro+=lo*.16; cc*=1.-lo*.6; }
 } else if(ty>1.5&&ty<2.5){ alb=texture2D(uPlate,vPl.xy,-.7).rgb; alb*=alb; ro=.45; em=alb*uNight*.1; }
 else if(ty>2.5&&ty<3.5){ cc=1.; vec2 cq=abs(fract(vec2(vOb.x,vOb.y)*36.)-.5); em=cR*(tl*1.3+brk*6.)*mix(1.,1.35-1.1*smoothstep(.22,.5,length(cq)),1.-smoothstep(.006,.014,px)); }
 else if(ty>3.5&&ty<4.5){ cc=1.; }
 else if(ty>4.5&&ty<5.5){ cc=1.; em=cA*(blk*7.+uNight*.12); }
 else if(ty<.5){
  if(vPl.z<-.5){ float rr=vPl.y, dp=clamp(vPl.x,0.,1.); if(rr<.68) alb*=mix(1.,.16,smoothstep(.2,.95,dp))*(.55+.45*smoothstep(.05,.4,rr)); else { alb=mix(alb,vec3(.06,.054,.046),.35*smoothstep(.8,1.,rr)); alb*=1.+.5*step(.80,rr)*step(rr,.815)*(1.-smoothstep(.004,.012,px)); } alb=mix(alb,vec3(.07,.062,.052),.18); } // recessed, brake-dusted wheels
  else if(vOb.y<1.1) alb=mix(alb,vec3(.075,.067,.056),smoothstep(1.15,.3,vOb.y+.3*(vn(vOb.zy*vec2(1.3,4.))-.5))*.6); }
 else if(ty>6.5&&ty<7.5){ cc=1.; vec3 bc=vOb.x<0.?vec3(1.,.03,.02):vec3(.04,.16,1.); float rb=.6+.4*step(.18,abs(fract(vOb.x*14.)-.5)); alb=bc*.35; em=bc*(.04+bcn*11.*rb); } // light bar
 else if(ty>7.5) em=alb*(.12+uNight*1.7);
 // sharp reflected horizon (road / barrier line / sky) that the blurry PMREM cannot give
 { vec3 V=normalize(vViewPosition), Nn=normalize(vNormal), Rv=reflect(-V,Nn); vec3 up=vec3(viewMatrix[1][0],viewMatrix[1][1],viewMatrix[1][2]); float ry=dot(Rv,up), nv=clamp(dot(Nn,V),0.,1.);
   float F=(.045+.75*pow(1.-nv,5.))*cc*(1.+spc*1.4); float px=dot(Rv,vec3(viewMatrix[0][0],viewMatrix[0][1],viewMatrix[0][2]));
   vec3 sky=mix(uHor,uZen,smoothstep(.02,.55,ry)), gr=uGnd*(.55+.45*smoothstep(-.6,-.05,ry)); float ln=.035+.018*sin(px*9.)+.01*sin(px*23.);
   vec3 rf=mix(gr,mix(uGnd*.35,sky,smoothstep(ln,ln+.03,ry)),smoothstep(-.03,.0,ry)); em+=rf*F*uRefl; }
 diffuseColor.rgb=alb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(ro,.04,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=me;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=em;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.clearcoat=cc; material.specularColor=mix(material.specularColor,vec3(.1),spc);')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a=vBl;'); // per-instance setBlur
  };
  m.customProgramCacheKey = () => 'trafficCar'; return m;
}
const quadMat = (frag, blending) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: THREE.CustomBlending, blendSrc: blending ? THREE.OneFactor : THREE.SrcAlphaFactor, blendDst: blending ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  vertexShader: 'attribute vec4 iCol; varying vec4 vC; varying vec2 vU; void main(){ vC=iCol; vU=uv*2.-1.; gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }', fragmentShader: `varying vec4 vC; varying vec2 vU; void main(){ ${frag} }`,
});

/* ============================== module ============================== */
const hex = (h, m) => { const c = new THREE.Color(h); return [c.r, c.g, c.b, m]; };
const PAINTS = [[24, hex('#d3d5d4', 0)], [16, hex('#a9adb1', .45)], [12, hex('#6b7075', .4)], [10, hex('#34383c', .35)], [18, hex('#0c0d0f', .1)], [7, hex('#8e1016', .15)], [4, hex('#c21a17', .05)], [6, hex('#173a73', .3)], [3, hex('#2f6fae', .25)], [3, hex('#8d8068', .35)], [2, hex('#2d3f34', .25)], [1, hex('#c8791c', .1)]];
const WHITES = [[8, hex('#d0d2d0', 0)], [1, hex('#c9ccd0', .1)], [1, hex('#d9d5c6', 0)], [.6, hex('#23467d', .1)], [.5, hex('#b5351f', .05)]];
const WILD = [[4, hex('#e85500', .1)], [4, hex('#dcb800', 0)], [3, hex('#22b80e', .15)], [3, hex('#7a16d8', .35)], [3, hex('#00a8d8', .3)], [2, hex('#e01468', .15)], [3, hex('#d40d12', .05)], [2, hex('#0b0c0e', .3)], [2, hex('#e9ecee', 0)], [1, hex('#c79a3a', .85)]];
const HOT = [[4, hex('#c21a17', .05)], [3, hex('#e04a00', .1)], [3, hex('#0c0d0f', .1)], [3, hex('#1450b8', .35)], [2, hex('#e6c200', 0)], [2, hex('#d3d5d4', 0)], [2, hex('#3f7d1e', .3)], [1, hex('#6a1fae', .35)]];
const PALS = { wild: WILD, hot: HOT, taxi: [[1, hex('#f2ae00', 0)]], police: [[1, hex('#e4e7e9', 0)]], bus: [[3, hex('#d6dadb', 0)], [2, hex('#1f6fb8', .05)], [2, hex('#1b8a5a', .05)], [1, hex('#c8321e', 0)]], mixer: [[2, hex('#c43a12', 0)], [2, hex('#d6d8d6', 0)], [1, hex('#1d4f8a', .1)], [1, hex('#e2a50c', 0)]] };
const weighted = (list, r) => { let t = 0; for (const [w] of list) t += w; t *= r; for (const [w, v] of list) if ((t -= w) <= 0) return v; return list[0][1]; };

export async function create(ctx) {
  const built = NAMES.map(n => { const lod = [], g = buildGeo(n, true, lod); return { lod, g }; }); // built first: also records door-handle positions for the atlas
  const { scene, path, ROAD, camera } = ctx, rnd = rng(9137), MAX_OWN = 52, MAX_OPP = 58, CAP = MAX_OWN + MAX_OPP, dbg = new URLSearchParams(location.search).get('showcase');
  const shared = { uDet: { value: atlas(0) }, uLit: { value: atlas(1) }, uPlate: { value: plates() }, uLiv: { value: liveries() }, uNight: { value: 0 }, uRefl: { value: .8 }, uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() } };
  const inst = (geo, mat, cap, attrs) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.visible = false; m.a = {}; for (const n of attrs) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, a); m.a[n] = a; } scene.add(m); return m; };
  const meshes = NAMES.map((n, i) => { const mat = carMaterial(shared, i, kinds[n]), L = [1, 0].map(hi => { const lod = hi ? built[i].lod : [], g = hi ? built[i].g : buildGeo(n, false, lod), m = inst(g, mat, CAP, ['iPaint', 'iState', 'iMisc']); m.castShadow = true; m.tris = lod[0] / 3; m.shTris = (lod[1] || lod[0]) / 3; g.setDrawRange(0, lod[0]);
    if (hi) { m.onBeforeShadow = () => g.setDrawRange(lod[0], lod[1]); m.onAfterShadow = () => g.setDrawRange(0, lod[0]); } /* shadow pass draws the embedded low-poly copy */ m.receiveShadow = !!hi; return m; }); return L; });
  const fars = [0, 1].map(b => { const m = inst(buildFar(b), carMaterial(shared, b ? 7 : 0, { ...kinds[b ? 'semi' : 'sedan'], cargo: 0 }), CAP, ['iPaint', 'iState', 'iMisc']); m.tris = m.geometry.index.count / 3; return m; }), nF = [0, 0], nSh = NAMES.map(() => 0);
  meshes.forEach((L, i) => { const m = L[1]; let n = 0; m.onBeforeShadow = () => { n = m.count; m.count = nSh[i]; }; m.onAfterShadow = () => { m.count = n; }; }); // only the first nSh instances can reach the shadow map
  const plane = new THREE.PlaneGeometry(1, 1), flat = plane.clone().rotateX(-Math.PI / 2);
  const blobs = inst(flat, quadMat('vec2 q=abs(vU); float e=max(0.,1.-length(max(q-vec2(.62,.8),0.)/vec2(.38,.2))); e=e*e*(3.-2.*e); gl_FragColor=vec4(vec3(.004),e*vC.a);', 0), CAP, ['iCol']);
  const glow = inst(plane.clone(), quadMat('float r=length(vU); float k=max(0.,1.-r); float g=vC.a>.5? k*k*k*k+.9*exp(-r*r*70.)*step(r,1.) : k*k*(3.-2.*k); gl_FragColor=vec4(vC.rgb*g,1.);', 1), CAP * 4, ['iCol']); blobs.renderOrder = 1; glow.renderOrder = 5;

  /* ---------- simulation ---------- */
  const pool = [], vehicles = [], oncoming = []; let night = 0, soft = 1, deep = 0, wasPhase = '';
  const LSPEED = [32, 30, 27.5, 25.5];
  function fit(v, lane) { // choose a kind for this lane, set size & paint
    let t = 0; for (const n of NAMES) t += kinds[n].n * (kinds[n].lane[lane] ?? 1); t *= rnd(); let kn = 'sedan'; for (const n of NAMES) if ((t -= kinds[n].n * (kinds[n].lane[lane] ?? 1)) <= 0) { kn = n; break; }
    setKind(v, kn);
  }
  function setKind(v, kn) { const k = kinds[kn]; v.kind = kn; v.ki = NAMES.indexOf(kn); v.len = k.len; v.width = k.width; v.height = k.height; v.paint = weighted(PALS[k.pal] || (k.cols ? WHITES : rnd() < .05 ? HOT : PAINTS), rnd()); v.plate = (rnd() * 16) | 0; }
  const mk = () => ({ s: 0, x: 0, speed: 0, len: 4.8, width: 1.9, height: 1.5, kind: 'sedan', ki: 0, lane: 0, to: -1, sig: 0, lt: 0, x0: 0, v0: 28, brake: 0, acc: 0, spin: 0, roll: 0, pitch: 0, yaw: 0, dodge: 0, drift: 0, think: 5, seed: 0, paint: PAINTS[0][1], plate: 0, _near: 0 });
  for (let i = 0; i < MAX_OWN; i++) pool.push(mk());
  const inLane = (v, l) => v.lane === l || v.to === l;
  // distance needed behind the nearest cars of every other lane: < 40 would be a wall. Returns the lane-completing car's gap.
  let wallCar = null;
  function wallGap(i) {
    const v = vehicles[i], f = v.s + v.len / 2; let D = 0; wallCar = null;
    for (let l = 0; l < 4; l++) { if (inLane(v, l)) continue; let best = 1e9, bc = null; for (let j = 0; j < vehicles.length; j++) { const o = vehicles[j]; if (o.s + o.len / 2 < f || o === v || !inLane(o, l)) continue; const g = o.s - o.len / 2 - f; if (g < best) { best = g; bc = o; } } if (best >= D) { D = best; wallCar = bc; } }
    return D;
  }
  const wallOK = (lim, s) => { for (let i = 0; i < vehicles.length; i++) if (Math.abs(vehicles[i].s - s) < 170 && wallGap(i) < lim) return false; return true; }; // only cars near the change can be affected by it
  function laneFree(v, l, s, ahead, behind) { for (const o of vehicles) { if (o === v || !inLane(o, l)) continue; const d = o.s - s, h = (o.len + v.len) / 2; if (d >= 0 ? d < h + ahead : -d < h + behind) return false; } return true; }
  function place(v, s, lane) { v.s = s; v.lane = lane; v.to = -1; v.sig = 0; v.lt = 0; v.x = ROAD.LANES[lane]; v.dodge = v.roll = v.pitch = v.yaw = v.brake = v.acc = 0; v._near = 0; v.v0 = LSPEED[lane] + (rnd() - .5) * 3 - (kinds[v.kind].slow ? 1.6 : 0) + (kinds[v.kind].fast || 0) * rnd(); v.speed = v.v0 = clamp(v.v0, 23.5, 35); v.think = 2 + rnd() * 8; v.seed = rnd() * 100; v.drift = (rnd() - .5) * .3; }
  let drift = 0, budget = 0, tick = 0; // platoons and open stretches: a density wave travelling with the traffic
  const wave = s => clamp(.56 + .34 * Math.sin((s - drift) * .0205) + .26 * Math.sin((s - drift) * .0087 + 1.3), .1, 1);
  function trySpawn(v, a, b, tries = 5) {
    for (let k = 0; k < tries; k++) { const lane = (rnd() * 4) | 0, s0 = lerp(a, b, rnd()), s1 = lerp(a, b, rnd()), s = wave(s0) > wave(s1) * rnd() ? s0 : s1; fit(v, lane); if (!laneFree(v, lane, s, 16, 16)) continue; const ps = v.s, pl = v.lane; v.s = s; v.lane = lane; v.to = -1; if (!wallOK(82, s)) { v.s = ps; v.lane = pl; continue; } place(v, s, lane); return true; }
    return false;
  }
  function density(st) { return Math.round(lerp(deep ? 35 : 38, MAX_OWN - (deep ? 7 : 2), smooth(0, 6500, st.dist || 0))); }
  function reset(st) {
    if (isLive()) { resetLive(st); return; } if (liveOn) leaveLive();
    vehicles.length = 0; const n = density(st);
    for (let i = 0; i < n; i++) { const v = pool[i]; v.s = -1e6 - i * 100; vehicles.push(v); if (!trySpawn(v, st.s + 160, st.s + 700, 14)) vehicles.pop(); }
    for (let i = 0; i < MAX_OPP; i++) { const v = oncoming[i] || (oncoming[i] = mk()); const l = i % 4; fit(v, 3 - l); v.lane = l; v.x = ROAD.OPP_LANES[l]; v.speed = v.v0 = 31 - l * 1.7; v.s = st.s - 40 + ((i >> 2) + .15 + rnd() * .5) * 760 / Math.ceil(MAX_OPP / 4) + l * 17; v.yaw = v.roll = v.pitch = v.brake = v.sig = 0; }
    if (dbg) showcase(st);
  }
  function showcase(st) { // ?showcase=1 all kinds in a grid moving with the rider; ?showcase=sedan just one
    const list = dbg === '1' ? NAMES : dbg.split(','); vehicles.length = 0; list.forEach((n, i) => { const v = pool[i]; setKind(v, n); v.lane = [3, 2, 1, 0][i % 4]; v.x = ROAD.LANES[v.lane]; v.to = -1; v.s = st.s + 12 + (i >> 2) * 16 + (kinds[n].len > 9 ? 7 : 0); v.speed = st.speed; v.paint = PAINTS[(i * 3 + 1) % PAINTS.length][1]; if (kinds[n].cols) v.paint = WHITES[0][1]; if (kinds[n].pal) v.paint = PALS[kinds[n].pal][i % PALS[kinds[n].pal].length][1]; const pc = new URLSearchParams(location.search).get('paint'); if (pc) v.paint = PAINTS[pc][1]; const lv = new URLSearchParams(location.search).get('liv'); if (lv) v.plate = +lv + 6 * (i & 1); vehicles.push(v); });
  }
  function idm(v, gap, vl) { const ss = 3 + v.speed * .95 + Math.max(0, v.speed * (v.speed - vl) / 4.6); const r = ss / Math.max(gap, .6); return -1.7 * r * r; }
  let riderV = 0;
  const isLive = () => !!ctx.net?.live && !!ctx.net.game && !dbg;
  function sim(dt, st) {
    if (dbg) { for (const v of vehicles) { v.s += st.speed * dt; v.speed = st.speed; v.spin += dt * 14; v.brake = Math.sin(st.t * 1.5) > 0 ? 1 : 0; v.sig = 2; } return; }
    const want = density(st), ps = st.s, px = st.x, live = st.phase !== 'countdown';
    drift += 29 * dt; budget = 2; tick++;
    if (vehicles.length < want && live) { const v = pool.find(inactive); if (v) { v.s = -1e6; vehicles.push(v); if (!trySpawn(v, ps + 580, ps + 720)) vehicles.pop(); } }
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i], rel = v.s - ps;
      if (live && budget > 0 && (rel < -80 - v.len / 2 || rel > 760)) { budget--; // recycle: ahead when the rider outruns traffic, otherwise from behind
        const behind = rel > 0 && st.speed < 27; if (behind ? trySpawn(v, ps - 96, ps - 82, 2) : trySpawn(v, ps + 580, ps + 720, 3)) { if (behind) v.speed = v.v0 = Math.max(v.v0, st.speed + 3); continue; }
      }
      // car-following against every car whose lane overlaps ours
      let a = 1.5 * (1 - (v.speed / v.v0) ** 4), slowAhead = false;
      for (let j = 0; j < vehicles.length; j++) { const o = vehicles[j]; if (o === v || o.s <= v.s) continue; if (!(inLane(o, v.lane) || (v.to >= 0 && inLane(o, v.to)))) continue; const gap = o.s - v.s - (o.len + v.len) / 2; if (gap > 110) continue; a = Math.min(a, 1.5 + idm(v, gap, o.speed)); if (gap < 60 && o.v0 < v.v0 - 1) slowAhead = true; if (gap < 2) v.speed = Math.min(v.speed, o.speed * .97); }
      // the rider in front of us
      let dodge = 0; const rg = ps - v.s - v.len / 2 - 1.05, dx = px - v.x;
      if (rg > -1.5 && rg < 70 && Math.abs(dx) < v.width / 2 + .75 && st.phase !== 'finish') { const c = idm(v, rg, riderV); a = Math.min(a, 1.5 + c); if (rg < 16) dodge = -Math.sign(dx || 1) * (1 - rg / 18) * .75; if (rg < 50 && riderV < v.v0 - 3) slowAhead = true; }
      else if (Math.abs(rel) < v.len / 2 + 2 && Math.abs(dx) < v.width / 2 + .9) dodge = -Math.sign(dx || 1) * .28; // rider brushing past: edge away
      // keep a lane open: hang back rather than complete a wall
      if ((i + tick) % 3 === 0 || v.wc === undefined) { v.wd = wallGap(i); v.wc = wallCar; } const D = v.wd; wallCar = v.wc; if (D < 100 && wallCar) a = Math.min(a, clamp((wallCar.speed + (D - 78) * .16 - v.speed) * .9, -4.5, 2)); else if (D < 220 && wallCar && v.speed > wallCar.speed) { const c = v.speed - wallCar.speed, q = c * c / (2 * (D - 74)); if (q > 1.6) a = Math.min(a, -q * 1.15); }
      a = clamp(a, -8.5, 1.8); v.acc = damp(v.acc, a, 6, dt); v.speed = clamp(v.speed + a * dt, 0, 36); v.s += v.speed * dt;
      v.brake = damp(v.brake, v.acc < -.9 ? 1 : 0, 14, dt);
      // lane changes
      if (v.to < 0) {
        v.think -= dt * (slowAhead ? 2.5 : 1);
        if (v.think <= 0) { v.think = 1.5 + rnd() * 9; if (live && rnd() < (slowAhead ? .95 : .4)) { const dir = slowAhead ? (v.lane > 0 && rnd() < .75 ? -1 : 1) : rnd() < .5 ? -1 : 1, l = v.lane + dir; if (l >= 0 && l < 4 && (kinds[v.kind].lane[l] > .3) && canMove(v, l, st)) { v.to = l; if (!wallOK(62, v.s)) v.to = -1; else { v.sig = dir; v.lt = -1.7; v.x0 = v.x; } } } }
      } else {
        v.lt += dt; if (v.lt - dt < 0 && v.lt >= 0) { v.x0 = v.lane; if (!riderClear(v, v.to, st)) { v.lt = -.5; v.think -= 1; if (v.think < -4) { v.to = -1; v.sig = 0; v.think = 4; } } }
        const T = 3.1; if (v.to >= 0 && v.lt > T) { v.lane = v.to; v.to = -1; v.sig = 0; v.v0 = clamp(lerp(v.v0, LSPEED[v.lane], .6), 23.5, 33.5); v.think = 5 + rnd() * 10; }
      }
      const u = v.to >= 0 ? clamp(v.lt / 3.1, 0, 1) : 0, e = u * u * u * (u * (u * 6 - 15) + 10); v.dodge = damp(v.dodge, dodge, dodge ? 4 : 1.2, dt);
      const nx = lerp(ROAD.LANES[v.lane], ROAD.LANES[Math.max(0, v.to)], v.to >= 0 ? e : 0) + v.drift + Math.sin(st.t * .5 + v.seed) * .08 + v.dodge, vx = dt > 0 ? (nx - v.x) / dt : 0; v.x = nx;
      const yaw = Math.atan2(clamp(vx, -4, 4), Math.max(8, v.speed)); v.roll = damp(v.roll, clamp((yaw - v.yaw) * .9 + path.curv(v.s) * v.speed * v.speed * .0035, -.045, .045), 5, dt); v.yaw = damp(v.yaw, yaw, 8, dt); v.pitch = damp(v.pitch, clamp(-v.acc * .0032, -.006, .02), 5, dt); v.spin = (v.spin + v.speed * .42 / kinds[v.kind].wr * dt) % 6.2832;
    }
  }
  const inactive = v => vehicles.indexOf(v) < 0;
  const riderClear = (v, l, st) => { const rel = v.s - st.s; if (Math.abs(rel) < v.len / 2 + 9) return Math.abs(st.x - ROAD.LANES[l]) > 3; if (rel > 0 && st.speed > v.speed && rel / (st.speed - v.speed) < 1.9) return Math.abs(st.x - ROAD.LANES[l]) > 2.6; return true; };
  const canMove = (v, l, st) => { for (const o of vehicles) { if (o === v || !inLane(o, l)) continue; const d = o.s - v.s, h = (o.len + v.len) / 2; if (d >= 0 ? d < h + 14 + Math.max(0, v.speed - o.speed) * 5 : -d < h + 14 + Math.max(0, o.speed - v.speed) * 5) return false; } return riderClear(v, l, st); };
  function simOpp(dt, st) { for (const v of oncoming) { v.s -= v.speed * dt; v.spin = (v.spin + v.speed * dt) % 6.2832; if (v.s < st.s - 70) { let far = st.s + 600; for (const o of oncoming) if (o.lane === v.lane && o !== v) far = Math.max(far, o.s + 34 + (o.len + v.len) / 2); fit(v, 3 - v.lane); v.s = far + (rnd() < .62 ? rnd() * 26 : 50 + rnd() * 110); } else if (v.s > st.s + 1400) v.s = st.s - 60 - rnd() * 8; } }

  /* ---------- shared ride (multiplayer) ----------
     Every car is a slot of an endless stream: kind, paint and place u are hashed from (seed, stream, slot k), and s = u + V*T + a slow surge common to
     neighbours. So each player builds only the slots near them and meets the same cars. The only local state is `off`, how far a car hangs back
     behind that place because a rider or a queue is in front of it; it eases back to exactly 0.
     Streams: 0 = lane 0, 1 = lane 1, 2 = lanes 2 and 3 together, 3..6 = oncoming lanes. Lanes 2 and 3 run at the same speed: their pattern (runs of cars
     in one lane, the other one open, OPEN metres to swap sides) never shears, which is what guarantees a way through at any time. */
  const LV = [32, 29.5, 26.5], SP = 31, BL = 144, OPEN = 28, GAP = 12, SWAP = 3.1, HOLD_T = -5, L_OWN = 64, L_OPP = CAP - L_OWN, OP = 60, FRONT = 700, BACK = 90;
  let liveOn = false, seed = 0, lastT = 0, lastS = 0, lastX = 0, waveO = 0, nR = 0, liveNight = 0, mv = 1, wDv = 0;
  const soloOpp = [], freeOwn = [], freeOpp = [], K0 = new Float64Array(7), K1 = new Float64Array(7), held = new Int32Array(3), held2 = new Int32Array(3), P1 = new Float64Array(3), P2 = new Float64Array(3), RS = new Float64Array(6), RX = new Float64Array(6), RVs = new Float64Array(6);
  const mkLive = () => Object.assign(mk(), { st: 0, k: 0, u: 0, off: 0, chg: false, e: 0, lag: false, other: 0, per: 30, pho: 0, m: -1e9, ta: 1e9, tb: 1e9, wd: 1e9, wv: 0 });
  const H = (st, k, q) => { let h = seed ^ Math.imul(k + 1013, 0x9E3779B1) ^ Math.imul(st * 64 + q + 1, 0x85EBCA77); h ^= h >>> 16; h = Math.imul(h, 0x85EBCA6B); h ^= h >>> 13; h = Math.imul(h, 0xC2B2AE35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  const share = (k, l) => k.n * (k.lane[l] ?? 1) * (l > 1 && k.len > 7 ? 1.9 : 1), laneTot = [0, 1, 2, 3].map(l => NAMES.reduce((t, n) => t + share(kinds[n], l), 0)); // long ones more often: some do not fit where they are drawn
  function pickKind(lane, r) { r *= laneTot[lane]; for (let i = 0; i < NAMES.length; i++) { if ((r -= share(kinds[NAMES[i]], lane)) <= 0) return i; } return 0; }
  // how full the road is around u: thick and thin patches, more further from the start. By place, never by one rider's distance.
  const fill = u => clamp(.60 + .30 * Math.sin((u + waveO) * .0205) + .24 * Math.sin((u + waveO) * .0087 + 1.3), .12, 1) * lerp(liveNight ? 1.2 : 1.32, liveNight ? 1.44 : 1.62, smooth(0, 3600, Math.abs(u)));
  const AHEAD = LV.map(v => 63 - HOLD_T * v), startClear = (st, u, len) => u + len / 2 < -170 || u - len / 2 > AHEAD[st]; // still clear of the grid while T runs from -5 to 0
  // slot -> gU place, gI kind, gL lane, gC may swap lanes. false: empty slot
  let gU = 0, gI = 0, gL = 0, gC = false, bId = NaN, bN = 0, bC = false; const bU = new Float64Array(4), bI = new Int32Array(4), bL = new Int32Array(4);
  function block(b) {
    bId = b; const p = fill((b + .5) * BL), lane = H(2, b, 0) < .5 ? 2 : 3; let n = clamp(Math.floor(p * 3.9 + H(2, b, 1)), 0, 4) | 0; bC = H(2, b, 2) < .34; bN = 0;
    if (bC) { const one = H(2, b, 3) < .5 ? 0 : 1; n = Math.min(n, 2); for (let i = 0; i < 2; i++) { if (n < 1 || (n < 2 && i !== one)) continue; const l = H(2, b, 4 + i) < .5 ? 2 : 3; let ki = pickKind(l, H(2, b, 6 + i)); if (kinds[NAMES[ki]].len > 8) ki = 0; bU[bN] = b * BL + 36 + i * 72 + (H(2, b, 8 + i) - .5) * 8; bI[bN] = ki; bL[bN++] = l; } return; }
    let c = OPEN; for (let i = 0; i < n; i++) { const ki = pickKind(lane, H(2, b, 10 + i)), len = kinds[NAMES[ki]].len; if (c + len > BL - OPEN) break; bU[bN] = b * BL + c + len / 2; bI[bN] = ki; bL[bN++] = lane; c += len + GAP + H(2, b, 14 + i) * 9; }
    if (bN) { const room = (b + 1) * BL - OPEN - bU[bN - 1] - kinds[NAMES[bI[bN - 1]]].len / 2, sh = room * H(2, b, 18); for (let i = 0; i < bN; i++) bU[i] += sh; }
  }
  function slot(st, k) {
    if (st === 2) { const b = Math.floor(k / 4), i = k - b * 4; if (b !== bId) block(b); if (i >= bN) return false; gU = bU[i]; gI = bI[i]; gL = bL[i]; gC = bC; return startClear(2, gU, kinds[NAMES[gI]].len); }
    gC = false; const opp = st > 2, P = opp ? OP : SP; if (H(st, k, 0) > (opp ? .75 : fill((k + .5) * SP) * .74)) return false;
    gL = opp ? st - 3 : st; gI = pickKind(opp ? 3 - gL : gL, H(st, k, 1)); const len = kinds[NAMES[gI]].len; gU = (k + .5) * P + (H(st, k, 2) - .5) * Math.max(0, P - len - (opp ? 26 : GAP)); return opp || startClear(st, gU, len);
  }
  const surge = (st, u, t) => 1.6 * Math.sin(.165 * t + .008 * u + P1[st]) + 2.2 * Math.sin(.071 * t + .0053 * u + P2[st]), surgeV = (st, u, t) => .264 * Math.cos(.165 * t + .008 * u + P1[st]) + .1562 * Math.cos(.071 * t + .0053 * u + P2[st]);
  const ease = u => u * u * u * (u * (u * 6 - 15) + 10), baseS = (v, t) => v.u + LV[v.st] * t + surge(v.st, v.u, t);
  function openAt(v, t) { // may v straddle lanes 2 and 3 around time t? Only while lane 0 or lane 1 is open beside and ahead of it
    for (let l = 0; l < 2; l++) { const w = v.u + (LV[2] - LV[l]) * t; let busy = false; for (let k = Math.floor((w - 75) / SP), e = Math.floor((w + 75) / SP); k <= e && !busy; k++) if (slot(l, k)) { const d = gU - w, h = (kinds[NAMES[gI]].len + v.len) / 2; busy = d > -h - 40 && d < h + 48; } if (!busy) return true; }
    return false;
  }
  function swapPlan(v, t) { // where between its two lanes the timetable has this car: 0 = home, 1 = the other
    const m = Math.floor((t + v.pho) / v.per); if (m !== v.m) { v.m = m; v.ta = v.tb = 1e9; const r = H(2, v.k + m * 7, 57); for (let i = 0; i < 5; i++) { const a = m * v.per - v.pho + v.per * (.08 + .05 * (i + r)); if (!openAt(v, a + SWAP / 2)) continue; for (let j = 0; j < 5; j++) { const b = a + v.per * (.25 + .06 * j); if (openAt(v, b + SWAP / 2)) { v.ta = a; v.tb = b; return swapPlan(v, t); } } } }
    return t < v.tb ? clamp((t - v.ta) / SWAP, 0, 1) : 1 - clamp((t - v.tb) / SWAP, 0, 1);
  }
  function dress(v, st, k, opp) {
    const kn = NAMES[gI], K = kinds[kn]; v.st = st; v.k = k; v.u = gU; v.lane = gL; v.kind = kn; v.ki = gI; v.len = K.len; v.width = K.width; v.height = K.height; v.paint = weighted(PALS[K.pal] || (K.cols ? WHITES : H(st, k, 30) < .05 ? HOT : PAINTS), H(st, k, 31)); v.plate = (H(st, k, 32) * 16) | 0;
    v.seed = H(st, k, 33) * 100; v.drift = (H(st, k, 34) - .5) * .3; v.to = -1; v.sig = v.lt = v.brake = v.acc = v.roll = v.pitch = v.yaw = v.dodge = v.off = v.e = v._near = 0; v.lag = false; v.wd = 1e9; v.spin = v.seed % 6.28;
    v.v0 = v.speed = opp ? 31 - gL * 1.7 : LV[st]; v.chg = gC; v.other = gL === 2 ? 3 : 2; v.m = -1e9; if (gC) { v.per = 26 + 14 * H(2, k, 35); v.pho = 1000 * H(2, k, 36); }
  }
  const laneX = v => lerp(ROAD.LANES[v.lane], ROAD.LANES[v.chg ? v.other : v.lane], v.chg ? ease(v.e) : 0) + v.drift;
  function bind(st, k, t) {
    if (!freeOwn.length) return; for (let i = 0; i < vehicles.length; i++) if (vehicles[i].st === st && vehicles[i].k === k) return;
    if (!slot(st, k)) return; const v = freeOwn[freeOwn.length - 1]; dress(v, st, k, false); if (v.chg) v.e = swapPlan(v, t); v.x = laneX(v) + Math.sin(t * .5 + v.seed) * .08; const b = baseS(v, t); let lim = b;
    if (held[st]) for (let i = 0; i < vehicles.length; i++) { const o = vehicles[i]; if (o.st === st && o.k > k && Math.abs(o.x - v.x) < 2.6) lim = Math.min(lim, o.s - (o.len + v.len) / 2 - 5); } // join the end of a queue
    for (let i = 0; i < nR; i++) if (Math.abs(RX[i] - v.x) < v.width / 2 + .75 && Math.abs(RS[i] - lim) < v.len / 2 + 6) lim = RS[i] - v.len / 2 - 7;
    if (lim < b - 100) return; v.off = lim - b; v.s = lim; freeOwn.pop(); vehicles.push(v); if (v.off < 0) held[st]++;
  }
  function bindOpp(st, k, t) { if (!freeOpp.length || !slot(st, k)) return; const v = freeOpp.pop(); dress(v, st, k, true); v.x = ROAD.OPP_LANES[v.lane]; v.s = v.u - v.v0 * t; oncoming.push(v); }
  const drop = (list, free, i) => { const v = list[i], l = list.pop(); if (l !== v) list[i] = l; free.push(v); };
  function ranges(t, ps, all) { // take the slots that came into reach at either end
    for (let st = 0; st < 7; st++) {
      let a, b; if (st < 2) { const o = ps - LV[st] * t; a = Math.floor((o - BACK) / SP); b = Math.floor((o + FRONT + 40) / SP); } else if (st === 2) { const o = ps - LV[2] * t; a = Math.floor((o - BACK + 40) / BL) * 4; b = Math.floor((o + FRONT - 50) / BL) * 4 + 3; } else { const o = ps + (31 - (st - 3) * 1.7) * t; a = Math.floor((o - 70) / OP); b = Math.floor((o + 800) / OP); }
      const p = K0[st], q = K1[st]; K0[st] = a; K1[st] = b; const f = st < 3 ? bind : bindOpp;
      if (all || a > q || b < p) { for (let k = b; k >= a; k--) f(st, k, t); continue; }
      for (let k = q + 1; k <= b; k++) f(st, k, t); for (let k = p - 1; k >= a; k--) f(st, k, t);
    }
  }
  function clearMe(st, m) { // after a jump: nothing in my lane within m metres
    for (let i = vehicles.length - 1; i >= 0; i--) { const v = vehicles[i], d = v.s - st.s, r = m + v.len / 2 + 1; if (Math.abs(d) >= r || Math.abs(v.x - st.x) > v.width / 2 + 1.2) continue; if (d > 0) { drop(vehicles, freeOwn, i); continue; } v.off -= r + d; v.s = st.s - r; v.speed = Math.min(v.speed, st.speed + 4); if (!held[v.st]) held[v.st] = 1; }
  }
  function riders(st) {
    nR = 0; if (st.phase !== 'finish' && st.phase !== 'paused' && st.phase !== 'menu') { RS[0] = st.s; RX[0] = st.x; RVs[0] = st.speed; nR = 1; }
    const rs = ctx.net.remotes; if (rs) for (let i = 0; i < rs.length && nR < 6; i++) { const r = rs[i]; if (!r.in || r.phase === 'paused' || r.phase === 'finish' || r.phase === 'lobby' || !(Math.abs(r.s - st.s) < 1500) || !Number.isFinite(r.x)) continue; RS[nR] = r.s; RX[nR] = r.x; RVs[nR++] = r.speed || 0; }
  }
  const sharedT = () => { const T = ctx.net.T(); return Number.isFinite(T) ? T : lastT; };
  function resetLive(st) {
    if (!liveOn) { liveOn = true; if (!soloOpp.length) for (const v of oncoming) soloOpp.push(v); oncoming.length = 0; } if (!freeOwn.length && !freeOpp.length && !vehicles.some(v => v.st !== undefined)) { for (let i = 0; i < L_OWN; i++) freeOwn.push(mkLive()); for (let i = 0; i < L_OPP; i++) freeOpp.push(mkLive()); }
    for (const v of vehicles) if (v.st !== undefined) freeOwn.push(v); for (const v of oncoming) if (v.st !== undefined) freeOpp.push(v); vehicles.length = oncoming.length = 0; held.fill(0);
    const g = ctx.net.game; seed = g.seed | 0; bId = NaN; liveNight = (g.theme ? g.theme === 'night' : deep) ? 1 : 0; waveO = H(9, 0, 0) * 5000; for (let i = 0; i < 3; i++) { P1[i] = H(9, i, 1) * 6.28; P2[i] = H(9, i, 2) * 6.28; }
    const T = sharedT(), t = Math.max(HOLD_T, T); lastT = T; lastS = st.s; lastX = st.x; riders(st); ranges(t, st.s, true); clearMe(st, 25);
  }
  function leaveLive() { liveOn = false; for (const v of vehicles) freeOwn.push(v); for (const v of oncoming) freeOpp.push(v); vehicles.length = oncoming.length = 0; for (const v of soloOpp) oncoming.push(v); }
  function roomIn(v, x) { // may v move over to x now? The timetable only knows cars that run to plan
    for (let i = 0; i < nR; i++) { const rel = v.s - RS[i]; if (Math.abs(rel) < v.len / 2 + 9 ? Math.abs(RX[i] - x) <= 3 : rel > 0 && RVs[i] > v.speed && rel / (RVs[i] - v.speed) < 1.9 && Math.abs(RX[i] - x) <= 2.6) return false; }
    if (v.off < -.5) return false; if (held[0] + held[1] + held[2] > 0) for (let i = 0; i < vehicles.length; i++) { const o = vehicles[i], d = Math.abs(o.s - v.s); if (o !== v && ((o.off < -.5 && d < 110) || (o.st === 2 && Math.abs(o.x - x) < 2.6 && d < (o.len + v.len) / 2 + 12))) return false; } return true;
  }
  function wayGap(v) { // like wallGap, by real position: how far ahead of v's nose the most open of the lanes it is not in stays free
    const f = v.s + v.len / 2; let D = 0; wDv = 0;
    for (let l = 0; l < 4; l++) { const X = ROAD.LANES[l]; if (Math.abs(v.x - X) < 2) continue; let best = 1e9, sp = 0; for (let j = 0; j < vehicles.length; j++) { const o = vehicles[j]; if (o === v || o.s + o.len / 2 < f || Math.abs(o.x - X) > 2) continue; const g = o.s - o.len / 2 - f; if (g < best) { best = g; sp = o.speed; } } if (best > D) { D = best; wDv = sp; } }
    return D;
  }
  function simLive(dt, st) {
    if ((ctx.net.game.seed | 0) !== seed) resetLive(st);
    const T = sharedT(), t = Math.max(HOLD_T, T), dT = T - lastT, ps = st.s, h = clamp(dT, 0, .1); mv = T > HOLD_T ? 1 : 0; riders(st);
    const jump = dT > .35 || dT < -.25 || Math.abs(ps - lastS) > 15;
    if (jump) { const far = Math.abs(dT) > 3 || Math.abs(ps - lastS) > 15; for (let i = 0; i < vehicles.length; i++) { const v = vehicles[i]; if (far) { v.off = 0; v.speed = LV[v.st]; } v.lag = false; if (v.chg) v.e = swapPlan(v, t); v.x = laneX(v); v.s = baseS(v, t) + v.off; } if (far) held.fill(0); }
    for (let i = vehicles.length - 1; i >= 0; i--) { const v = vehicles[i], out = v.s < ps - BACK || v.s > ps + FRONT + 40; if (((v.k < K0[v.st] || v.k > K1[v.st]) && out) || (v.off < -60 && v.s < ps - BACK)) drop(vehicles, freeOwn, i); }
    if (jump) for (let i = oncoming.length - 1; i >= 0; i--) drop(oncoming, freeOpp, i);
    ranges(t, ps, jump); if (jump) clearMe(st, dT > 1 || dT < 0 || Math.abs(ps - lastS) > 15 ? 25 : 8); else if (Math.abs(st.x - lastX) > 2.4) clearMe(st, 25); // the second: back on the road after a crash
    lastT = T; lastS = ps; lastX = st.x; held2[0] = held2[1] = held2[2] = 0; tick++; const anyHeld = held[0] + held[1] + held[2] > 0;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i], b = baseS(v, t), vb = mv * (LV[v.st] + surgeV(v.st, v.u, t)); let a = 9, dodge = 0, lead = null;
      for (let j = 0; j < nR; j++) { // riders, me and the others alike
        const rel = v.s - RS[j]; if (rel > 14 || rel < -90) continue; const rg = -rel - v.len / 2 - 1.05, dx = RX[j] - v.x;
        if (rg > -1.5 && rg < 70 && Math.abs(dx) < v.width / 2 + .75) { a = Math.min(a, 1.5 + idm(v, rg, RVs[j])); if (rg < 16) dodge = -Math.sign(dx || 1) * (1 - rg / 18) * .75; }
        else if (Math.abs(rel) < v.len / 2 + 2 && Math.abs(dx) < v.width / 2 + .9) dodge = -Math.sign(dx || 1) * .28;
      }
      if (held[v.st]) { let best = 70; for (let j = 0; j < vehicles.length; j++) { const o = vehicles[j]; if (o.st !== v.st || o.s <= v.s || o === v || Math.abs(o.x - v.x) > 2.7) continue; const g = o.s - v.s - (o.len + v.len) / 2; if (g < best) { best = g; lead = o; } } if (lead) { const r = (3 + v.speed * .2 + Math.max(0, v.speed * (v.speed - lead.speed) / 4.6)) / Math.max(best, .6); a = Math.min(a, 1.5 - 1.7 * r * r); } } // neutral at the planned gaps, so only a queue brakes
      if (anyHeld) { // a queue can close the way that the plan keeps open: then hang back rather than complete a wall
        if ((i + tick) % 3 === 0) { v.wd = wayGap(v); v.wv = wDv; } const lim = v.off < 0 ? 62 : 42; if (v.wd < lim) a = Math.min(a, clamp((v.wv + (v.wd - lim) * .16 - v.speed) * .9, -4.5, 2));
      } else v.wd = 1e9;
      if (v.off === 0 && a >= 0) { v.s = b; v.speed = vb; a = 0; }
      else {
        a = clamp(Math.min(a, (vb + clamp(-v.off * .5, 0, 5) - v.speed) * 2), -8.5, 1.8); v.speed = clamp(v.speed + a * h, 0, 38); v.off += (v.speed - vb) * h;
        if (v.off >= 0 || (v.off > -.005 && Math.abs(v.speed - vb) < .05)) { v.off = 0; v.speed = vb; } v.s = b + v.off;
        if (lead) { const m = lead.s - (lead.len + v.len) / 2 - .8; if (v.s > m) { v.off = Math.min(0, m - b); v.s = b + v.off; v.speed = Math.min(v.speed, lead.speed); } }
        if (v.off < 0) held2[v.st]++;
      }
      v.acc = damp(v.acc, a, 6, dt); v.brake = damp(v.brake, v.acc < -.9 ? 1 : 0, 14, dt);
      if (v.chg) {
        const e = swapPlan(v, t); if (!v.lag && e !== v.e && (v.e === 0 || v.e === 1) && !roomIn(v, ROAD.LANES[e > v.e ? v.other : v.lane])) v.lag = true;
        if (!v.lag) v.e = e; else if ((v.e > 0 && v.e < 1) || (e !== v.e && roomIn(v, ROAD.LANES[e > v.e ? v.other : v.lane]))) v.e += clamp(e - v.e, -h / SWAP, h / SWAP); if (v.lag && Math.abs(e - v.e) < 1e-4) { v.e = e; v.lag = false; }
        const d = v.other - v.lane, q = t - v.ta, r = t - v.tb; v.sig = v.lag && (v.e === 0 || v.e === 1) ? 0 : q > -1.7 && q < SWAP ? d : r > -1.7 && r < SWAP ? -d : 0;
      }
      v.dodge = damp(v.dodge, dodge, dodge ? 4 : 1.2, dt); if (!dodge && Math.abs(v.dodge) < .002) v.dodge = 0;
      const nx = laneX(v) + Math.sin(t * .5 + v.seed) * .08 + v.dodge, vx = h > 0 && !jump ? (nx - v.x) / h : 0; v.x = nx;
      const yaw = Math.atan2(clamp(vx, -4, 4), Math.max(8, v.speed)); v.roll = damp(v.roll, clamp((yaw - v.yaw) * .9 + path.curv(v.s) * v.speed * v.speed * .0035, -.045, .045), 5, dt); v.yaw = damp(v.yaw, yaw, 8, dt); v.pitch = damp(v.pitch, clamp(-v.acc * .0032, -.006, .02), 5, dt); v.spin = (v.spin + v.speed * .42 / kinds[v.kind].wr * dt) % 6.2832;
    }
    held[0] = held2[0]; held[1] = held2[1]; held[2] = held2[2];
    for (let i = oncoming.length - 1; i >= 0; i--) { const v = oncoming[i]; if (v.k < K0[v.st] || v.k > K1[v.st]) { drop(oncoming, freeOpp, i); continue; } v.s = v.u - v.v0 * t; v.spin = (v.spin + v.v0 * mv * dt) % 6.2832; }
  }

  /* ---------- draw ---------- */
  const cr = new THREE.Vector3(), cu = new THREE.Vector3(), cp = new THREE.Vector3(), cf = new THREE.Vector3(), wp = new THREE.Vector3(), nB = NAMES.map(() => [0, 0]); let nG = 0, nS = 0, lodK = 1;
  function pushGlow(x, y, z, size, r, g, b, k) { // billboard, nudged towards the lens
    const a = glow.instanceMatrix.array, o = nG * 16; wp.set(x, y, z); const d = wp.distanceTo(cp), t = Math.min(.5, .3 / d * 1.5); x = lerp(x, cp.x, t); y = lerp(y, cp.y, t); z = lerp(z, cp.z, t); size *= 1 - t;
    a[o] = cr.x * size; a[o + 1] = cr.y * size; a[o + 2] = cr.z * size; a[o + 3] = 0; a[o + 4] = cu.x * size; a[o + 5] = cu.y * size; a[o + 6] = cu.z * size; a[o + 7] = 0; a[o + 8] = cf.x; a[o + 9] = cf.y; a[o + 10] = cf.z; a[o + 11] = 0; a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
    const c = glow.a.iCol.array, i = nG * 4; c[i] = r; c[i + 1] = g; c[i + 2] = b; c[i + 3] = k; nG++;
  }
  function draw(v, opp, t, pass) {
    path.pos(v.s, v.x, 0, V1); wp.copy(V1).sub(cp); const dist = wp.length(); if ((dist < 105) === (pass > 0)) return; const behind = wp.dot(cf) < -(v.len / 2 + 3); if (behind) return;
    E1.set(Math.atan(path.grade(v.s)) * (opp ? -1 : 1), -path.heading(v.s) - v.yaw + (opp ? Math.PI : 0), 0, 'YXZ'); Q1.setFromEuler(E1); const fr = dist > 190; M4.compose(V1, Q1, fr ? V2.set(v.width, v.height, v.len) : V2.set(1, 1, 1));
    const lo = dist - v.len / 2 > (opp ? 28 : 42) * lodK ? 1 : 0, fb = v.height > 2.2 ? 1 : 0, m = fr ? fars[fb] : meshes[v.ki][lo], i = fr ? nF[fb]++ : nB[v.ki][lo]++; M4.toArray(m.instanceMatrix.array, i * 16);
    const o = i * 4, P = m.a.iPaint.array, T = m.a.iState.array, X = m.a.iMisc.array, b = v.sig && (t * 1.5 + v.seed) % 1 < .5 ? 1 : 0;
    P[o] = v.paint[0]; P[o + 1] = v.paint[1]; P[o + 2] = v.paint[2]; P[o + 3] = v.paint[3]; T[o] = v.brake; T[o + 1] = v.sig === -1 || v.sig === 2 ? b : 0; T[o + 2] = v.sig > 0 ? b : 0; T[o + 3] = v.spin; const bc = kinds[v.kind].beacon, fl = bc && (dbg || (t * .045 + v.seed) % 1 < .55) ? ((t * 2.2 + v.seed) % 1 < .5 ? 1 : 2) : 0; if (fl && (t * 13.2) % 1 < .62) { T[o + fl] += 2; if (dist < 700) { V3.set(bc[0] * (fl === 1 ? -1 : 1), bc[1], bc[2]).applyQuaternion(Q1).add(V1); const q = (night ? 1.5 : .5) * clamp(1.2 - dist / 900, .25, 1); pushGlow(V3.x, V3.y, V3.z, .7 + dist * .008, fl === 1 ? q : .05 * q, .08 * q, fl === 1 ? .04 * q : 1.2 * q, 1); } } X[o] = opp ? .5 : .12; X[o + 1] = v.plate; X[o + 2] = fr ? 0 : v.roll; X[o + 3] = fr ? 0 : v.pitch;
    if (dist < 420) { // contact shadow
      V3.set(0, .025, 0).applyQuaternion(Q1).add(V1); M4.compose(V3, Q1, V2.set(v.width * 1.3, 1, v.len * 1.1)); M4.toArray(blobs.instanceMatrix.array, nS * 16); blobs.a.iCol.array[nS * 4 + 3] = .85 * (1 - dist / 420); nS++;
    }
    const L = kinds[v.kind].lamp, far = clamp(1.2 - dist / 900, .25, 1);
    if (opp) { if (night) for (let s = -1; s < 2; s += 2) { V3.set(L.h[0] * s, L.h[1], L.h[2] - .1).applyQuaternion(Q1).add(V1); const q = (.8 + dist * .007) * (1 + deep * .25), hk = (1 + deep * .9) * (.4 + .6 * soft); pushGlow(V3.x, V3.y, V3.z, q * 1.5, 1.5 * far * hk, 1.36 * far * hk, 1.1 * far * hk, 1); } }
    else if (night || v.brake > .1) { const k = (night * .3 + deep * 1.0 + v.brake * (night ? 1 : .45)) * far; for (let s = -1; s < 2; s += 2) { V3.set(L.t[0] * s, L.t[1], L.t[2] + .06).applyQuaternion(Q1).add(V1); pushGlow(V3.x, V3.y, V3.z, .5 + dist * .007 + v.brake * .15, .7 * k, .07 * k, .03 * k, 1); } }
    if (night && dist < 160) { // light pool on the asphalt: white ahead of us, red behind
      const f = (1 - dist / 160) * (1 + deep * .7); V3.set(0, .03, opp ? -(v.len / 2 + 7) : -(v.len / 2 + 7)).applyQuaternion(Q1).add(V1); Q2.setFromEuler(E1.set(-Math.PI / 2, 0, 0)); Q2.premultiply(Q1); M4.compose(V3, Q2, V2.set(5.4, 15, 1)); M4.toArray(glow.instanceMatrix.array, nG * 16); let c = glow.a.iCol.array, i4 = nG * 4; c[i4] = .1 * f * soft; c[i4 + 1] = .092 * f * soft; c[i4 + 2] = .078 * f * soft; c[i4 + 3] = 0; nG++;
      if (!opp && nG < CAP * 4) { V3.set(0, .03, v.len / 2 + 1.1).applyQuaternion(Q1).add(V1); M4.compose(V3, Q2, V2.set(3.4, 4.2, 1)); M4.toArray(glow.instanceMatrix.array, nG * 16); i4 = nG * 4; const k = (.018 + deep * .016 + v.brake * .045) * f; c[i4] = k; c[i4 + 1] = k * .07; c[i4 + 2] = k * .03; c[i4 + 3] = 0; nG++; }
    }
  }
  function rivalGlow(dt) { // night: halos and light pools for the three rivals (they are posed after us, so lead them by one step)
    const rs = ctx.modules.rivals?.riders; if (!rs) return;
    for (let i = 0; i < rs.length && nG < CAP * 4 - 3; i++) {
      const r = rs[i], s = r.s + r.speed * dt; path.pos(s, r.x, 0, V1); const dist = wp.copy(V1).sub(cp).length(); if (dist > 420 || wp.dot(cf) < 1) continue;
      E1.set(Math.atan(path.grade(s)), -path.heading(s), 0, 'YXZ'); Q1.setFromEuler(E1); const far = clamp(1.2 - dist / 900, .25, 1), k = (.55 + r.brake * 1.1) * far;
      V3.set(Math.sin(r.lean) * .95, .95 * Math.cos(r.lean) + Math.max(0, r.wheelie) * -.1, 1.02).applyQuaternion(Q1).add(V1); pushGlow(V3.x, V3.y, V3.z, .42 + dist * .006, .8 * k, .07 * k, .035 * k, 1);
      if (dist > 160) continue; const f = 1 - dist / 160; Q2.setFromEuler(E1.set(-Math.PI / 2, 0, 0)); Q2.premultiply(Q1);
      for (let j = 0; j < 2; j++) { V3.set(0, .03, j ? 1.7 : -8).applyQuaternion(Q1).add(V1); M4.compose(V3, Q2, j ? V2.set(1.7, 2.8, 1) : V2.set(3.2, 13, 1)); M4.toArray(glow.instanceMatrix.array, nG * 16); const c = glow.a.iCol.array, o = nG * 4, q = j ? .05 + r.brake * .08 : .15 * soft; c[o] = q * f; c[o + 1] = q * f * (j ? .07 : .95); c[o + 2] = q * f * (j ? .03 : .86); c[o + 3] = 0; nG++; }
    }
  }
  const flush = (m, n) => { m.count = n; m.visible = n > 0; if (n) { m.instanceMatrix.needsUpdate = true; for (const k in m.a) m.a[k].needsUpdate = true; } };
  function update(dt, st) {
    riderV = st.speed; if (isLive() !== liveOn) reset(st); if (liveOn) simLive(dt, st); else { sim(dt, st); simOpp(dt, st); }
    const e = camera.matrixWorld.elements; cr.set(e[0], e[1], e[2]); cu.set(e[4], e[5], e[6]); cf.set(-e[8], -e[9], -e[10]); cp.set(e[12], e[13], e[14]);
    nG = nS = nF[0] = nF[1] = 0; for (const n of nB) n[0] = n[1] = 0;
    for (let k = 0; k < 2; k++) { for (let i = 0; i < vehicles.length; i++) draw(vehicles[i], false, st.t, k); for (let i = 0; i < oncoming.length; i++) draw(oncoming[i], true, st.t, k); if (!k) for (let i = 0; i < nB.length; i++) nSh[i] = nB[i][1]; }
    flush(fars[0], nF[0]); flush(fars[1], nF[1]);
    if (deep) rivalGlow(dt);
    for (let i = 0; i < meshes.length; i++) { flush(meshes[i][0], nB[i][0]); flush(meshes[i][1], nB[i][1]); } flush(blobs, nS); flush(glow, nG);
    let tris = 0; for (let i = 0; i < meshes.length; i++) for (let j = 0; j < 2; j++) tris += nB[i][j] * meshes[i][j].tris + (j ? nSh[i] : nB[i][0]) * meshes[i][j].shTris; // keep the pass inside its triangle budget
    if (tris > 148000) lodK = Math.max(.4, lodK * .96); else if (tris < 125000) lodK = Math.min(1, lodK * 1.004);
  }
  reset(ctx.state);
  return { vehicles, oncoming, update, reset, setTheme(t) { night = t !== 'day' ? 1 : 0; deep = t === 'night' ? 1 : 0; soft = deep ? .45 : 1; shared.uNight.value = night + deep * .5; if (deep) { shared.uHor.value.setRGB(.085, .075, .125); shared.uZen.value.setRGB(.006, .005, .016); shared.uGnd.value.setRGB(.012, .010, .014); } else if (night) { shared.uHor.value.setRGB(1.0, .5, .27); shared.uZen.value.setRGB(.17, .22, .32); shared.uGnd.value.setRGB(.06, .058, .06); } else { shared.uHor.value.setRGB(1.25, 1.35, 1.45); shared.uZen.value.setRGB(.2, .42, .95); shared.uGnd.value.setRGB(.42, .37, .31); } }, stats: () => { let calls = 0, tris = 0; meshes.forEach((p, i) => p.forEach((m, j) => { if (m.count) { const sh = j ? nSh[i] : m.count; calls += sh ? 2 : 1; tris += m.count * m.tris + sh * m.shTris; } })); for (const m of fars) if (m.count) { calls++; tris += m.count * m.tris; } return { calls: calls + 2, tris: tris + (nS + nG) * 2, per: meshes.map((m, i) => [NAMES[i], m[0].tris, m[1].tris]) }; } };
}
