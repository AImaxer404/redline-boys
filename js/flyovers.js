// flyovers.js: stacked interchange ramps at every path.flyovers() station.
// A: climbs beside the road on the right, sweeps high across both carriageways, comes down on the left.
// B: a lower ramp running along the left side, passing under A.   C: an on-ramp hugging the right wall that joins A.
// Ramps are splines in track coordinates (t = metres past the station, x right, y deck height above the road).
// Each interchange is 3 merged meshes (before, over, after the crossing), built a slice at a time ahead of the rider.
import * as THREE from 'three';
import { rng, canvasTex } from './util.js';

const RAMPS = [
  { id: 'A', hw: 4.7, twin: 1, P: [[-330, 33, .3], [-260, 33, 3.6], [-180, 33, 9], [-110, 31.5, 13.4], [-62, 25, 14.9], [-32, 12, 15.3], [0, -10.3, 15.5], [31, -31, 15.4], [64, -43, 15], [120, -46.5, 12.4], [190, -47, 7.8], [255, -47.5, 3.2], [300, -48, .3]] },
  { id: 'B', hw: 3.9, twin: 0, P: [[-270, -37, .3], [-215, -37, 2.6], [-140, -36.5, 6.6], [-60, -36.3, 8], [40, -36.3, 8], [110, -36.5, 5.6], [170, -37, 2.2], [205, -37, .3]] },
  { id: 'C', hw: 2.7, twin: 0, P: [[-318, 15.9, .3], [-262, 15.9, 2.7], [-190, 16.1, 7.6], [-135, 17.6, 11.4], [-100, 21.8, 13.7], [-72, 24.6, 14.7]] },
];
const CUTS = [-1e3, -96, 84, 1e3], T0 = -335, T1 = 305;
const CON = [0xc6baa4, 0xbeb29d, 0xccc1ad];
const MED = -10.3;

/* ---------- ramp centrelines: monotone cubic through the points, smoothed, resampled ---------- */
function pchip(P, k) {
  const n = P.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((P[i + 1][k] - P[i][k]) / (P[i + 1][0] - P[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]));
  return t => { let i = 0; while (i < n - 2 && t > P[i + 1][0]) i++; const h = P[i + 1][0] - P[i][0], u = Math.min(1, Math.max(0, (t - P[i][0]) / h)), a = 1 - u; return (1 + 2 * u) * a * a * P[i][k] + u * a * a * h * m[i] + u * u * (3 - 2 * u) * P[i + 1][k] - u * u * a * h * m[i + 1]; };
}
for (const r of RAMPS) {
  const fx = pchip(r.P, 1), fy = pchip(r.P, 2), a = r.P[0][0], b = r.P[r.P.length - 1][0], sm = (f, t) => { let s = 0; for (let k = -8; k <= 8; k++) s += f(Math.min(b, Math.max(a, t + k * 1.5))); return s / 17; };
  r.x = t => sm(fx, t); r.y = t => sm(fy, t); r.pts = []; let t = a, L = 0;
  while (t < b) { r.pts.push([t, r.x(t), r.y(t), L]); const sl = (r.x(t + .5) - r.x(t - .5)), dt = 5 / Math.hypot(1, sl); t += dt; L += 5; }
  r.pts.push([b, r.x(b), r.y(b), L]); r.len = L;
}

/* ---------- signs ---------- */
const FONT = '"Helvetica Neue",Arial,sans-serif';
function signTex() {
  return canvasTex(1024, 512, (g, W, H) => {
    g.fillStyle = '#8d918f'; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle';
    const s = (x, y, w, h, l1, l2, no, dir) => {
      g.save(); g.translate(x, y); const c = g.createLinearGradient(0, 0, 0, h); c.addColorStop(0, '#0d6b47'); c.addColorStop(1, '#0a5c3c'); g.fillStyle = c; g.fillRect(0, 0, w, h); g.strokeStyle = '#f3f6f2'; g.lineWidth = 6; g.beginPath(); g.roundRect(9, 9, w - 18, h - 18, 20); g.stroke(); g.fillStyle = '#f5f8f4';
      let top = 14; if (no) { g.fillStyle = '#fff'; g.beginPath(); g.roundRect(w / 2 - 96, 22, 62, 52, 8); g.fill(); g.fillStyle = '#111'; g.font = `700 36px ${FONT}`; g.fillText(no, w / 2 - 65, 50); g.fillStyle = '#f5f8f4'; g.font = `600 36px ${FONT}`; g.fillText(dir, w / 2 + 34, 50); top = 74; }
      const f = (t, yy, z) => { do { g.font = `600 ${z}px ${FONT}`; z -= 2; } while (g.measureText(t).width > w - 50); g.fillText(t, w / 2, yy); }; const m = (h - top - 14) / 2 + top; f(l1, l2 ? m - 30 : m, 58); if (l2) f(l2, m + 32, 52); g.restore();
    };
    s(0, 0, 512, 256, 'Harlan Heights', 'Lakewell', '47', 'SOUTH'); s(512, 0, 512, 256, 'Port Ransom', '1 MILE', '63', 'WEST'); s(0, 256, 512, 256, 'Pecan Hollow Blvd', 'Calloway St'); s(512, 256, 512, 256, 'Stockyard Dist', 'EXIT 219B');
  }, { aniso: 16 });
}
const SIGNS = [[0, .5], [.5, .5], [0, 0], [.5, 0]];

/* ---------- material: one shader, plus a variant that dissolves at the far edge ---------- */
function material(U, far) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .88, metalness: 0 }); if (far) m.defines = { ...m.defines, FAR_FADE: 1 };
  m.customProgramCacheKey = () => 'flyover' + (far ? 1 : 0);
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute vec2 ex;varying vec2 vEx,vM;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEx=ex;vM=uv;');
    sh.fragmentShader = `uniform float uNight;uniform sampler2D tSign;varying vec2 vEx,vM;float fR=.88;vec3 fEm=vec3(0.);
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float ln(float x,float per,float hw,float w){float d=abs(mod(x+per*.5,per)-per*.5);return clamp((hw+w*.5-d)/max(w,1e-4),0.,1.)*min(1.,2.*hw/max(w,1e-4)+step(w,2.*hw));}
` + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
#ifdef FAR_FADE
 { float fd=smoothstep(800.,945.,vViewPosition.z); if(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<fd) discard; }
#endif`).replace('#include <color_fragment>', `#include <color_fragment>
{ float k=floor(vEx.x+.5), rd=vEx.y, u=vM.x, v=vM.y, wu=fwidth(u), wv=fwidth(v), near=1.-smoothstep(.10,.6,max(wu,wv)); vec3 c=diffuseColor.rgb;
  if(k<.5){ // parapets, webs, caps: board marks, run-off under every joint, dark drip line. rd = metres down from the parapet top
    float n=vn(vec2(u,v)*.45)*.6+vn(vec2(u,v)*2.3)*.4; c*=mix(1.,.80+.36*n,near*.8+.2);
    float st=smoothstep(.50,.95,vn(vec2(u*1.9,v*.10+7.)))*(.35+.65*vn(vec2(u*.13,3.))); c*=1.-.42*st*(1.-smoothstep(.2,1.4,wu*1.9));
    c*=mix(vec3(1.),vec3(.80,.74,.66),smoothstep(.45,.8,vn(vec2(u*.07,v*.4+rd*9.)))*.6);
    c*=1.-.30*ln(u,5.,.018,wu)-.55*ln(u,40.,.05,wu); float jd=abs(mod(u+20.,40.)-20.); c*=1.-.40*exp(-jd*1.6)*vn(vec2(u*5.,v*.3));
  } else if(k<1.5){ // soffit: soot, formwork seams, rust and lime by the joints
    float n=vn(vec2(u*.22,v*.8))*.6+vn(vec2(u*.9,v*3.))*.4; c*=.70+.55*n; c*=1.-.35*ln(v,1.2,.016,wv)-.30*ln(u,2.4,.014,wu); float jd=abs(mod(u+20.,40.)-20.);
    c=mix(c,vec3(.10,.085,.07),.55*exp(-jd*.9)*vn(vec2(u*1.5,v*2.)+3.)); c=mix(c,vec3(.36,.34,.30),.35*smoothstep(.72,.9,vn(vec2(u*.8,v*1.1)+40.))*near);
  } else if(k<2.5){ c*=.85+.3*vn(vec2(u*.4,v*1.3)); fR=.95;
  } else if(k<3.5){ vec4 t=texture2D(tSign,vM,-.7); c=t.rgb; fR=.5; fEm+=t.rgb*uNight*.55;
  } else if(k<4.5){ fR=.5; // painted steel, cars
  } else { // retaining wall: interlocking panels under a coping
    float row=floor(v/1.5), n=vn(vec2(u,v)*.5)*.5+vn(vec2(u,v)*2.7)*.5; vec2 id=vec2(floor((u+row*.9)/1.8),row); c*=(.82+.28*n)*(.9+.2*h21(id)); c*=1.-.5*max(ln(u+row*.9,1.8,.02,wu),ln(v,1.5,.02,wv)); c*=1.-.3*smoothstep(.55,.9,vn(vec2(u*1.4,v*.12)));
  }
  diffuseColor.rgb=c; }`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=fR;')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance+=fEm+vColor.rgb*(1.-vColor.a)*mix(.5,8.,uNight);
 if(vEx.x<.6&&uNight>.01){ float a=abs(mod(vM.x+20.,40.)-20.); totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.62,.30)*uNight*.30*exp(-a*.12)*exp(-max(vEx.y,0.)*1.1); }
 if(uNight>1.2){ float cm=max(totalEmissiveRadiance.r,max(totalEmissiveRadiance.g,totalEmissiveRadiance.b)); totalEmissiveRadiance*=.45/(1.+cm*1.3); }`); // lamps above wash over the parapet
  };
  return m;
}

/* ---------- geometry writer ---------- */
const lin = new THREE.Color(), cc = new Map(), rgb = h => { let c = cc.get(h); if (!c) { lin.set(h); c = [lin.r * 255, lin.g * 255, lin.b * 255]; cc.set(h, c); } return c; };
class Buf {
  constructor(nv, mat) {
    this.cap = nv; const g = this.g = new THREE.BufferGeometry(), A = (n, a, k, norm) => { g.setAttribute(n, new THREE.BufferAttribute(a, k, norm)); return a; };
    this.p = A('position', new Float32Array(nv * 3), 3); this.n = A('normal', new Int8Array(nv * 4), 4, true); this.c = A('color', new Uint8Array(nv * 4), 4, true); this.u = A('uv', new Float32Array(nv * 2), 2); this.x = A('ex', new Float32Array(nv * 2), 2);
    this.i = new Uint16Array(nv * 1.6 | 0); g.setIndex(new THREE.BufferAttribute(this.i, 1)); g.boundingSphere = new THREE.Sphere(); this.m = new THREE.Mesh(g, mat); this.m.receiveShadow = true; this.m.visible = false; this.col(0xffffff); this.k = 0; this.r = 0; this.clear();
  }
  clear() { this.nv = this.ni = 0; this.full = false; }
  col(h, m = 1, a = 1) { const c = rgb(h); this.R = Math.min(255, c[0] * m); this.G = Math.min(255, c[1] * m); this.B = Math.min(255, c[2] * m); this.A = a * 255; return this; }
  v(x, y, z, nx, ny, nz, u, v, r = this.r) { const i = this.nv++, a = i * 3, b = i * 4, c = i * 2; this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.n[b] = nx * 127; this.n[b + 1] = ny * 127; this.n[b + 2] = nz * 127; this.c[b] = this.R; this.c[b + 1] = this.G; this.c[b + 2] = this.B; this.c[b + 3] = this.A; this.u[c] = u; this.u[c + 1] = v; this.x[c] = this.k; this.x[c + 1] = r; return i; }
  room(nv, ni) { if (this.nv + nv > this.cap || this.ni + ni > this.i.length) { this.full = true; return false; } return true; }
  tri(a, b, c, d) { const I = this.i; I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c; if (d !== undefined) { I[this.ni++] = a; I[this.ni++] = c; I[this.ni++] = d; } }
  // flat ccw quad from [x,y,z] corners
  quad(a, b, c, d, uv) {
    if (!this.room(4, 6)) return; const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], fx = d[0] - a[0], fy = d[1] - a[1], fz = d[2] - a[2]; let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx; const l = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l;
    const w = Math.hypot(ex, ey, ez), h = Math.hypot(fx, fy, fz), [u0, v0, u1, v1] = uv || [0, 0, w, h];
    const o = this.v(...a, nx, ny, nz, u0, v0); this.v(...b, nx, ny, nz, u1, v0); this.v(...c, nx, ny, nz, u1, v1); this.v(...d, nx, ny, nz, u0, v1); this.tri(o, o + 1, o + 2, o + 3);
  }
  // box in a frame: r right, h up (base), d forward
  box(f, r, h, d, w, ht, l, sides = 6) {
    const q = (a, b, c) => [f.x + f.rx * (r + a * w / 2) + f.fx * (d + c * l / 2), f.y + h + b * ht, f.z + f.rz * (r + a * w / 2) + f.fz * (d + c * l / 2)];
    this.quad(q(-1, 0, -1), q(1, 0, -1), q(1, 1, -1), q(-1, 1, -1)); this.quad(q(1, 0, 1), q(-1, 0, 1), q(-1, 1, 1), q(1, 1, 1)); this.quad(q(1, 0, -1), q(1, 0, 1), q(1, 1, 1), q(1, 1, -1)); this.quad(q(-1, 0, 1), q(-1, 0, -1), q(-1, 1, -1), q(-1, 1, 1));
    if (sides > 4) this.quad(q(-1, 1, -1), q(1, 1, -1), q(1, 1, 1), q(-1, 1, 1)); if (sides > 5) this.quad(q(-1, 0, 1), q(1, 0, 1), q(1, 0, -1), q(-1, 0, -1));
  }
  cyl(x, y, z, rx, rz, h, f, top = 1, n = 16) { // elliptical, axes along the frame; top = radius factor at the top
    if (!this.room(n * 2 + 2, n * 6)) return; const o = this.nv;
    for (let i = 0; i <= n; i++) { const a = i / n * 6.28318, c = Math.cos(a), s = Math.sin(a), dx = f.rx * c * rx + f.fx * s * rz, dz = f.rz * c * rx + f.fz * s * rz; let nx = f.rx * c / rx + f.fx * s / rz, nz = f.rz * c / rx + f.fz * s / rz; const l = 1 / Math.hypot(nx, nz); nx *= l; nz *= l; const u = a * rx + 2; this.v(x + dx, y, z + dz, nx, 0, nz, u, 0, 9); this.v(x + dx * top, y + h, z + dz * top, nx, 0, nz, u, h, 9); }
    for (let i = 0; i < n; i++) { const k = o + i * 2; this.tri(k, k + 1, k + 3, k + 2); }
  }
  upload() {
    const g = this.g; for (const k in g.attributes) { const a = g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, this.nv) * a.itemSize); a.needsUpdate = true; } g.index.clearUpdateRanges(); g.index.addUpdateRange(0, Math.max(1, this.ni)); g.index.needsUpdate = true; g.setDrawRange(0, this.ni);
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9, e = 1e9, f = -1e9; for (let i = 0; i < this.nv * 3; i += 3) { const x = this.p[i], y = this.p[i + 1], z = this.p[i + 2]; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; if (z < e) e = z; if (z > f) f = z; }
    g.boundingSphere.center.set((a + b) / 2, (c + d) / 2, (e + f) / 2); g.boundingSphere.radius = Math.hypot(b - a, d - c, f - e) / 2; if (this.full) console.warn('flyover buffer full', this.nv, this.ni);
  }
}

/* ================= module ================= */
export async function create(ctx) {
  const { scene, path } = ctx, root = new THREE.Group(); root.name = 'flyovers'; scene.add(root);
  const U = { uNight: { value: 0 }, tSign: { value: signTex() } }, mat = material(U, false), matF = material(U, true);
  const gnd = (s, x) => { const f = ctx.modules.road?.groundY, y = f ? f(s, x) : 0; return Number.isFinite(y) ? y : 0; };
  const slots = [0, 1].map(() => { const g = new THREE.Group(); root.add(g); const seg = [22000, 26000, 20000].map(n => { const b = new Buf(n, mat); g.add(b.m); return b; }); return { S: -1, g, seg, job: null, ready: false }; });
  // both shader variants (and the shadow pass) are compiled during the first frames by an empty draw
  const warm = [mat, matF].map(m => { const b = new Buf(8, m); b.g.setDrawRange(0, 0); b.m.frustumCulled = false; b.m.castShadow = true; b.m.visible = true; root.add(b.m); return b.m; }); let warmN = 6;

  const org = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3();
  function* build(sl) {
    const S = sl.S, R = rng(S * 31 + 7), segOf = t => sl.seg[t < CUTS[1] ? 0 : t < CUTS[2] ? 1 : 2]; for (const b of sl.seg) b.clear(); path.pos(S, 0, 0, org); sl.g.position.copy(org);
    // frame on a ramp at station t: origin on the deck surface, right and forward unit vectors
    const at = (r, t) => { const e = .6, y = r.y(t); path.pos(S + t - e, r.x(t - e), 0, P); path.pos(S + t + e, r.x(t + e), 0, Q); const dx = Q.x - P.x, dz = Q.z - P.z, l = 1 / Math.hypot(dx, dz); path.pos(S + t, r.x(t), y, P); return { x: P.x - org.x, y: P.y - org.y, z: P.z - org.z, fx: dx * l, fz: dz * l, rx: -dz * l, rz: dx * l, t, X: r.x(t), h: y }; };
    for (const r of RAMPS) {
      const hw = r.hw, con = CON[r.id.charCodeAt(0) % 3], gt = hw - 1.35, gb = gt - .45, D = -2.15, rings = [];
      for (let i = 0; i < r.pts.length; i++) { const f = at(r, r.pts[i][0]); f.L = r.pts[i][3]; f.g = gnd(S + f.t, f.X) - f.h; f.wall = f.g > -4.4; rings.push(f); if (i % 24 === 23) yield; }
      // [r0, h0, r1, h1, kind, shade, metres below the parapet top or -1]; anticlockwise seen from behind, h null = ground
      const rim = [[hw, -.34, hw, .95, 0, 1.1, 0], [hw, .95, hw - .26, .95, 0, 1.16, 0], [hw - .26, .95, hw - .42, 0, 0, .95, 0], [hw - .42, 0, -hw + .42, 0, 2, .42, 0], [-hw + .42, 0, -hw + .26, .95, 0, .95, 0], [-hw + .26, .95, -hw, .95, 0, 1.16, 0], [-hw, .95, -hw, -.34, 0, 1.1, 0],
        ...[1, -1].flatMap(s => { const c = s * (hw - .13), q = .045; return [[c - q, 1.36, c + q, 1.36, 4, -.5, 0], [c + q, 1.36, c + q, 1.46, 4, -.5, 0], [c + q, 1.46, c - q, 1.46, 4, -.5, 0], [c - q, 1.46, c - q, 1.36, 4, -.5, 0]]; })];
      const web = [[gb, D, gt, -.72, 0, .74, 3], [gt, -.72, hw, -.34, 1, .42, 0], [-hw, -.34, -gt, -.72, 1, .42, 0], [-gt, -.72, -gb, D, 0, .74, 3]];
      const under = r.twin ? [[-gb, D, -.75, D, 1, .36, 0], [-.75, D, -.62, -.8, 1, .22, 0], [-.62, -.8, .62, -.8, 1, .14, 0], [.62, -.8, .75, D, 1, .22, 0], [.75, D, gb, D, 1, .36, 0]] : [[-gb, D, gb, D, 1, .36, 0]];
      const mse = [[hw - .12, null, hw - .12, -.34, 5, .92, 0], [hw - .12, -.34, hw, -.34, 0, .5, 0], [-hw, -.34, -hw + .12, -.34, 0, .5, 0], [-hw + .12, -.34, -hw + .12, null, 5, .92, 0]];
      const gird = [...rim, ...web, ...under], solid = [...rim, ...mse];
      const strip = (b, f, g, set) => {
        if (!b.room(set.length * 4, set.length * 6)) return;
        for (const [r0, y0, r1, y1, k, sh, rd] of set) {
          const a0 = y0 ?? f.g - 1.2, a1 = y1 ?? f.g - 1.2, b0 = y0 ?? g.g - 1.2, b1 = y1 ?? g.g - 1.2, dr = r1 - r0, dh = a1 - a0, l = 1 / (Math.hypot(dr, dh) || 1), nr = dh * l, nh = -dr * l, w = 1 / l; b.k = k; sh < 0 ? b.col(0x8b9092, 1) : b.col(k === 2 ? 0x8a857b : con, sh);
          const p = (F, rr, h, v, q) => b.v(F.x + F.rx * rr, F.y + h, F.z + F.rz * rr, F.rx * nr, nh, F.rz * nr, F.L, v, q);
          const va = k === 5 ? a0 + f.h : 0, vb = k === 5 ? b0 + g.h : 0, va1 = k === 5 ? a1 + f.h : w, vb1 = k === 5 ? b1 + g.h : w; const q0 = k === 0 && rd < 1 ? .95 - y0 : rd, q1 = k === 0 && rd < 1 ? .95 - y1 : rd;
          const o = p(f, r0, a0, va, q0); p(g, r0, b0, vb, q0); p(g, r1, b1, vb1, q1); p(f, r1, a1, va1, q1); b.tri(o, o + 1, o + 2, o + 3);
        }
      };
      const pt = (f, rr, h, d = 0) => [f.x + f.rx * rr + f.fx * d, f.y + h, f.z + f.rz * rr + f.fz * d];
      const cap = (b, f, back) => { b.k = 5; b.col(con, .8); const w = hw - .12, a = pt(f, -w, f.g - 1.2), c = pt(f, w, f.g - 1.2), d = pt(f, w, -.3), e = pt(f, -w, -.3); back ? b.quad(a, c, d, e, [0, f.g + f.h, 2 * w, f.h]) : b.quad(c, a, e, d, [0, f.g + f.h, 2 * w, f.h]); };
      for (let i = 0; i < rings.length - 1; i++) {
        const f = rings[i], g = rings[i + 1], b = segOf((f.t + g.t) / 2), w = f.wall && g.wall; strip(b, f, g, w ? solid : gird);
        if (i && w !== (rings[i - 1].wall && f.wall)) cap(b, f, w); if (!i) cap(b, f, true); if (i === rings.length - 2) cap(b, g, false);
        b.k = 4; b.col(0x8b9092); for (const s of [1, -1]) b.box(f, s * (hw - .13), .95, 0, .07, .42, .07, 4);
        if (i % 6 === 5) yield;
      }
      /* piers: regular spacing, but over the road only on the median and clear of both walls */
      const spots = []; if (r.id === 'A') { const find = x => { let lo = -80, hi = 80; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; r.x(m) > x ? lo = m : hi = m; } return lo; }; spots.push([find(14.9), 0], [find(MED), 1], [find(-32.6), 0]); }
      { const a = r.P[0][0], z = r.P[r.P.length - 1][0]; for (let t = a + 20; t < z - 6; t += 31) { const X = r.x(t); if (r.id === 'A' && X > -40 && X < 26.5) continue; if (spots.some(q => Math.abs(q[0] - t) < 17)) continue; spots.push([t, 0]); } }
      for (const [t, median] of spots) {
        const f = at(r, t), g = gnd(S + t, f.X); if (g - f.h > -4.4) continue; const b = segOf(t), base = median ? -.2 : g - 1, top = f.h + D, hd = 1.5, H = top - hd - base, y = f.y - f.h + base; b.k = 0; b.col(con, .92);
        // median pier is a blade along the road, the others round
        const h0 = path.heading(S + t), rf = { rx: Math.cos(h0), rz: Math.sin(h0), fx: Math.sin(h0), fz: -Math.cos(h0) }; median ? b.cyl(f.x, y, f.z, .56, 1.75, H + .2, rf, 1, 20) : b.cyl(f.x, y, f.z, r.id === 'C' ? .8 : 1.12, r.id === 'C' ? .8 : 1.12, H + .2, f, 1, 18);
        if (!median) { b.col(con, .8); b.cyl(f.x, y, f.z, r.id === 'C' ? 1.05 : 1.45, r.id === 'C' ? 1.05 : 1.45, 2.0, f, 1, 14); }
        // hammerhead: tapered cap across the ramp
        const w0 = median ? 1.0 : 1.15, w1 = gb + .55, l = median ? 1.3 : 1.05, y0 = D - hd, y1 = D - .55, y2 = D + .02; for (const s of [-1, 1]) { const q = (a, c, d) => pt(f, s * a, c, d * l); const Z = s > 0 ? (...a) => b.quad(...a) : (a, c, d, e) => b.quad(c, a, e, d); b.k = 0; b.r = 2; b.col(con, .84);
          Z(q(0, y0, -1), q(w0, y0, -1), q(w1, y1, -1), q(0, y1, -1)); Z(q(0, y1, -1), q(w1, y1, -1), q(w1, y2, -1), q(0, y2, -1)); Z(q(w0, y0, 1), q(0, y0, 1), q(0, y1, 1), q(w1, y1, 1)); Z(q(w1, y1, 1), q(0, y1, 1), q(0, y2, 1), q(w1, y2, 1)); Z(q(w1, y1, -1), q(w1, y1, 1), q(w1, y2, 1), q(w1, y2, -1)); b.k = 1; b.col(con, .4); Z(q(w0, y0, 1), q(w1, y1, 1), q(w1, y1, -1), q(w0, y0, -1)); Z(q(0, y0, 1), q(w0, y0, 1), q(w0, y0, -1), q(0, y0, -1)); }
        // drain pipe down the pier
        if (!median) { b.k = 4; b.col(0x6f7370); b.box(f, 0, base - f.h, -(r.id === 'C' ? .86 : 1.2), .16, H + 1, .16, 4); } b.r = 0; yield;
      }
      /* lamps: 40 m apart, as the glow on the parapet expects */
      for (let i = 4; i < rings.length - 2; i += 8) { const f = rings[i], b = segOf(f.t), s = r.id === 'B' ? -1 : 1; if (r.id === 'C' && f.t > -120) break; b.k = 4; b.col(0x8d9193); b.box(f, s * (hw - .14), .9, 0, .16, 7.6, .16, 4); b.box(f, s * (hw - 1.1), 8.4, 0, 2.1, .09, .09); b.col(0x6d7173).box(f, s * (hw - 2.2), 8.38, 0, .85, .14, .34); b.col(0xffd9a0, 1, 0); b.box(f, s * (hw - 2.2), 8.31, 0, .62, .07, .26); }
      yield;
      /* traffic, seen over the parapet */
      const PC = [0xe8e9ea, 0xc9ccce, 0x2a2d31, 0x16181b, 0x7c8084, 0x8d1f1c, 0x24406b, 0xd9d6cc], n = r.id === 'A' ? 13 : r.id === 'B' ? 6 : 3, a = r.P[0][0] + 40, span = r.P[r.P.length - 1][0] - 30 - a;
      for (let i = 0; i < n; i++) {
        const t = a + (i + .15 + R() * .7) * span / n, f = at(r, t), b = segOf(t), x = r.id === 'A' ? (R() < .5 ? 1.9 : -1.9) : 0, c = PC[R() * 8 | 0], q = R(); b.k = 4;
        if (q < .24) { b.col(0xe9e9e4).box(f, x, 1.15, -1.5, 2.5, 2.75, 11.5); b.col(0x2a2c2e).box(f, x, .3, -1.5, 2.2, .85, 11); b.col(c).box(f, x, .4, 6.1, 2.4, 2.7, 2.5); b.col(0x15181b).box(f, x, 1.9, 6.6, 2.2, .85, 1.7); }
        else if (q < .5) { b.col(c).box(f, x, .45, 0, 2, .85, 5.4); b.box(f, x, 1.3, .3, 1.8, .7, 2.3); b.col(0x15181b).box(f, x, 1.42, .3, 1.84, .46, 2.36, 4); }
        else { b.col(c).box(f, x, .3, 0, 1.85, .62, 4.5); b.col(0x15181b).box(f, x, .92, -.15, 1.6, .42, 2.5, 4); b.col(c).box(f, x, 1.34, -.25, 1.5, .08, 1.7); }
        b.col(0xff2a18, 1, .35); for (const e of [-.7, .7]) b.box(f, x + e, .72, q < .24 ? -7.3 : q < .5 ? -2.72 : -2.27, .32, .14, .04); yield;
      }
      /* signs over our lanes, square to the traffic, carried by brackets on the near parapet */
      if (r.id === 'A') {
        const edge = x => { let lo = -80, hi = 60; for (let k = 0; k < 26; k++) { const m = (lo + hi) / 2, f = at(r, m), h = path.heading(S + m), ex = -f.rx, ez = -f.rz; r.x(m) + (ex * Math.cos(h) + ez * Math.sin(h)) * hw > x ? lo = m : hi = m; } const f = at(r, lo), h = path.heading(S + lo); return lo + (-f.rx * Math.sin(h) + f.rz * Math.cos(h)) * hw; };
        const i0 = Math.round(S / 100) % 4; [[-3.9, i0], [4.3, (i0 + 1) % 4]].forEach(([x, k]) => {
          const W = 6.4, H = 3.2, t = Math.min(edge(x - W / 2), edge(x + W / 2)) - .45, y = r.y(t) - 1.75, h = path.heading(S + t); path.pos(S + t, x, y, P); const f = { x: P.x - org.x, y: P.y - org.y, z: P.z - org.z, rx: Math.cos(h), rz: Math.sin(h), fx: Math.sin(h), fz: -Math.cos(h) }, b = sl.seg[1], [u, v] = SIGNS[k];
          b.k = 4; b.col(0x7f8486).box(f, 0, 0, .12, W, H, .08); for (const e of [-2.6, 0, 2.6]) { const back = edge(x + e) - t; for (const yy of [.7, H - .35]) b.box(f, e, yy, back / 2 + .1, .11, .11, back + .5); }
          b.k = 4; b.col(0x7c8082).box(f, 0, -.35, -.7, W, .06, .7); b.col(0xfff0d0, 1, 0); for (const e of [-1.8, 1.8]) b.box(f, e, -.29, -.9, .5, .1, .2);
          b.k = 3; b.col(0xffffff); b.quad(pt(f, -W / 2, 0), pt(f, W / 2, 0), pt(f, W / 2, H), pt(f, -W / 2, H), [u + .003, v + .005, u + .497, v + .495]);
        }); yield;
      }
    }
    for (const b of sl.seg) { b.upload(); yield; }
  }

  function step(sl, ms) { const t0 = performance.now(); while (sl.job) { if (sl.job.next().done) { sl.job = null; sl.ready = true; } if (performance.now() - t0 > ms) return; } }
  let cell = NaN;
  function stream(s, all) {
    const c = Math.floor(s / 10);
    if (c !== cell || all) {
      cell = c; const want = path.flyovers(Math.max(0, s - T1 - 20), s + 960 - T0).slice(0, 2);
      for (const sl of slots) if (!want.includes(sl.S)) { sl.S = -1; sl.job = null; sl.ready = false; sl.g.visible = false; }
      for (const S of want) if (!slots.some(q => q.S === S)) { const sl = slots.find(q => q.S < 0); if (sl) { sl.S = S; sl.ready = false; sl.g.visible = false; sl.job = build(sl); } }
      for (const sl of slots) if (sl.S >= 0) sl.seg.forEach((b, i) => { const a = sl.S + Math.max(T0, CUTS[i]) - s, z = sl.S + Math.min(T1, CUTS[i + 1]) - s; b.m.visible = z > -12 && a < 950; b.m.castShadow = a < 125 && z > -45; b.m.material = z > 780 ? matF : mat; });
    }
    for (const sl of slots) if (sl.job) { step(sl, all ? 1e9 : 1.3); if (!all) break; }
    for (const sl of slots) sl.g.visible = sl.ready;
  }
  return {
    root, slots,
    update(dt, st) { if (warmN && !--warmN) for (const m of warm) m.visible = false; stream(st.s, false); },
    reset(st) { stream(st.s, true); },
    setTheme(t) { U.uNight.value = t === 'night' ? 1.35 : t === 'day' ? 0 : 1; },
  };
}
