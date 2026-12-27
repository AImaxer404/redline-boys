// Everything beyond the road edge and above it: towers, warehouses, viaduct, overpasses, gantries,
// lamps, poles, trees, skyline. Streamed in 160 m chunks; each chunk is a handful of merged meshes.
import * as THREE from 'three';
import { rng, canvasTex } from './util.js';

const CL = 160, NC = 8, BACK = 1;           // chunk length, pool size, chunks kept behind
const MEDIAN = -10.3, RSIDE = 12.4, LSIDE = -31;
const GLOWS = 56;                           // glow/pool instances per chunk
const TREES = 150;

/* ================= sign atlas ================= */
const AT = 2048, CELLS = {};
const FONT = '"Helvetica Neue",Arial,sans-serif';
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function downArrow(g, x, y, k) { g.beginPath(); g.moveTo(x, y + 34 * k); g.lineTo(x - 25 * k, y + 8 * k); g.lineTo(x - 11 * k, y + 8 * k); g.lineTo(x - 8 * k, y - 22 * k); g.lineTo(x + 8 * k, y - 22 * k); g.lineTo(x + 11 * k, y + 8 * k); g.lineTo(x + 25 * k, y + 8 * k); g.closePath(); g.fill(); }
function upArrow(g, x, y, k, rot) { g.save(); g.translate(x, y); g.rotate(rot); downArrow(g, 0, 0, -k); g.restore(); }
function shield(g, x, y, k, n) {
  g.save(); g.translate(x, y); g.fillStyle = '#fff'; rr(g, -34 * k, -30 * k, 68 * k, 60 * k, 9 * k); g.fill();
  g.fillStyle = '#111'; g.font = `700 ${40 * k}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 0, 2 * k); g.restore();
}
function fit(g, txt, x, y, max, size, weight = 600) { let s = size; do { g.font = `${weight} ${s}px ${FONT}`; s -= 2; } while (g.measureText(txt).width > max); g.fillText(txt, x, y); }
function paintAtlas(g) {
  g.fillStyle = '#8b8d8c'; g.fillRect(0, 0, AT, AT);
  const cell = (n, x, y, w, h, fn) => { CELLS[n] = [(x + 2) / AT, 1 - (y + h - 2) / AT, (x + w - 2) / AT, 1 - (y + 2) / AT]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); g.textAlign = 'center'; g.textBaseline = 'middle'; fn(w, h); g.restore(); };
  const green = (l1, l2, o = {}) => (w, h) => {
    const c = g.createLinearGradient(0, 0, 0, h); c.addColorStop(0, '#0d6b47'); c.addColorStop(1, '#0a5c3c'); g.fillStyle = c; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#f3f6f2'; g.lineWidth = 6; rr(g, 9, 9, w - 18, h - 18, 22); g.stroke(); g.fillStyle = '#f5f8f4';
    let top = 0;
    if (o.sh) { shield(g, w / 2 - (o.dir ? 46 : 0), 43, .84, o.sh); g.fillStyle = '#f5f8f4'; if (o.dir) { g.font = `600 36px ${FONT}`; g.textAlign = 'left'; g.fillText(o.dir, w / 2 + 4, 45); g.textAlign = 'center'; } top = 66; }
    const n = l2 ? 2 : 1, bot = o.only ? 62 : o.down ? 66 : 14, mid = top + (h - top - bot) / 2 + 3;
    fit(g, l1, w / 2 + (o.ar ? -34 : 0), mid - (n - 1) * (o.sh ? 26 : 29), w - 60 - (o.ar ? 78 : 0), o.sh ? 50 : n > 1 ? 60 : 72);
    if (l2) fit(g, l2, w / 2 + (o.ar ? -34 : 0), mid + (o.sh ? 28 : 31), w - 60 - (o.ar ? 78 : 0), o.sh ? 50 : 58);
    if (o.ar) upArrow(g, w - 62, h / 2 + 6, 1.5, o.ar);
    if (o.down) for (let i = 0; i < o.down; i++) downArrow(g, w * (i + .5) / o.down, h - 42, .95);
    if (o.only) { g.fillStyle = '#f2b50f'; rr(g, 14, h - 72, w - 28, 58, 14); g.fill(); g.fillStyle = '#111'; g.font = `700 40px ${FONT}`; g.fillText('EXIT', w / 2 - 116, h - 41); g.fillText('ONLY', w / 2 + 116, h - 41); downArrow(g, w / 2, h - 46, .8); }
  };
  const G = [
    ['Harlan Heights', 'Downtown', { sh: '47', dir: 'NORTH', down: 2 }], ['Pecan Hollow Blvd', null, { only: 1 }], ['Calloway St', 'Exit 218A', { ar: .75 }], ['Juniper Mill Rd', 'EXIT 1 MILE', {}],
    ['Port Ransom', 'Lakewell', { sh: '63', dir: 'EAST', down: 2 }], ['Ironwood Ave', '½ MILE', {}], ['Mesa Verona Pkwy', 'Exit 221', { ar: .75 }], ['Fairgrounds', 'Stockyard Dist', { down: 1 }]];
  G.forEach((a, i) => cell('g' + i, (i % 4) * 512, (i >> 2) * 256, 512, 256, green(...a)));
  const ad = [
    (w, h) => { const c = g.createLinearGradient(0, 0, w, 0); c.addColorStop(0, '#d8261c'); c.addColorStop(1, '#f07a1a'); g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = '#fff4d8'; g.beginPath(); g.arc(170, h / 2, 92, 0, 7); g.fill(); g.fillStyle = '#8c3a17'; rr(g, 96, 96, 148, 26, 13); g.fill(); g.fillStyle = '#e7a13d'; rr(g, 90, 66, 160, 34, 20); g.fill(); rr(g, 90, 128, 160, 28, 12); g.fill(); g.fillStyle = '#5fa03a'; g.fillRect(92, 118, 156, 8); g.fillStyle = '#fff'; g.textAlign = 'left'; fit(g, 'BIG TULLY’S', 300, 98, 690, 124, 900); g.font = `600 50px ${FONT}`; g.fillText('BURGERS THE SIZE OF COUNTIES', 304, 194, 690); },
    (w, h) => { g.fillStyle = '#0c1c36'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffd23e'; fit(g, 'HURT? CALL HOLT.', w / 2 + 110, 96, 740, 112, 900); g.fillStyle = '#fff'; fit(g, 'Dalton Holt, Injury Lawyer   555-0147', w / 2 + 110, 194, 720, 50); g.fillStyle = '#c99b78'; g.beginPath(); g.ellipse(130, 100, 46, 60, 0, 0, 7); g.fill(); g.fillStyle = '#2a2320'; g.beginPath(); g.ellipse(130, 64, 50, 32, 0, Math.PI, 0); g.fill(); g.fillStyle = '#20232b'; g.beginPath(); g.moveTo(30, h); g.quadraticCurveTo(130, 110, 230, h); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(112, 164); g.lineTo(148, 164); g.lineTo(130, 226); g.fill(); g.fillStyle = '#b3261e'; g.fillRect(126, 172, 8, 60); },
    (w, h) => { const c = g.createLinearGradient(0, 0, 0, h); c.addColorStop(0, '#35b3d6'); c.addColorStop(.62, '#bfeaf0'); c.addColorStop(.63, '#e8d6a5'); g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.beginPath(); g.arc(860, 90, 50, 0, 7); g.fill(); g.fillStyle = '#0d3b52'; fit(g, 'LAKEWELL SHORES', 420, 86, 700, 90, 900); g.fillStyle = '#0d3b52'; fit(g, 'New homes from the 280s  •  Exit 226', 420, 200, 700, 46); },
    (w, h) => { g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, w, h); g.fillStyle = '#17803d'; g.fillRect(0, 0, 250, h); g.fillStyle = '#fff'; g.font = `900 170px ${FONT}`; g.fillText('+', 125, 120); g.fillStyle = '#17803d'; fit(g, 'ST. ORRIN HEALTH', 630, 92, 700, 100, 900); g.fillStyle = '#444'; fit(g, 'ER wait 9 minutes. Next exit.', 630, 188, 680, 54); },
    (w, h) => { g.fillStyle = '#111214'; g.fillRect(0, 0, w, h); g.fillStyle = '#e3171f'; g.beginPath(); g.moveTo(0, 0); g.lineTo(360, 0); g.lineTo(230, h); g.lineTo(0, h); g.fill(); g.fillStyle = '#fff'; g.font = `italic 900 150px ${FONT}`; g.fillText('RR', 150, 134); fit(g, 'VANTA MOTO', 690, 96, 620, 118, 900); g.fillStyle = '#c9ccd1'; fit(g, 'TWO WHEELS. ZERO CHILL.', 690, 194, 600, 48); },
    (w, h) => { g.fillStyle = '#f6c21c'; g.fillRect(0, 0, w, h); g.fillStyle = '#141414'; fit(g, 'MESQUITE & SONS', w / 2, 88, 940, 118, 900); fit(g, 'SMOKED BRISKET • OPEN TILL IT’S GONE', w / 2, 196, 920, 50, 700); },
    (w, h) => { g.fillStyle = '#5a2a86'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; fit(g, 'zipcell', 270, 126, 420, 160, 800); g.fillStyle = '#ffd23e'; fit(g, 'UNLIMITED $25', 730, 96, 520, 90, 900); g.fillStyle = '#fff'; fit(g, 'no contract, no nonsense', 730, 184, 500, 44); },
    (w, h) => { g.fillStyle = '#e9edf0'; g.fillRect(0, 0, w, h); g.fillStyle = '#1d4e8f'; g.fillRect(0, h - 70, w, 70); fit(g, 'TRINITY RIDGE STORAGE', w / 2, 92, 960, 104, 900); g.fillStyle = '#fff'; fit(g, 'FIRST MONTH $1  •  CLIMATE CONTROLLED', w / 2, h - 34, 900, 42, 700); }];
  ad.forEach((f, i) => cell('b' + i, (i % 2) * 1024, 512 + (i >> 1) * 256, 1024, 256, f));
  const S = (n, i, fn) => cell(n, (i % 8) * 256, 1536 + (i >> 3) * 256, 256, 256, fn);
  const yel = fn => (w, h) => { g.fillStyle = '#f5b40d'; g.fillRect(0, 0, w, h); g.save(); g.strokeStyle = '#15130d'; g.lineWidth = 7; rr(g, 11, 11, w - 22, h - 22, 20); g.stroke(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.fillStyle = g.strokeStyle = '#15130d'; g.lineWidth = 18; g.lineCap = 'butt'; fn(); g.restore(); }; // drawn pre-rotated: the quad is turned 45°
  S('merge', 0, yel(() => { upArrow(g, 0, -28, 2.1, 0); g.beginPath(); g.moveTo(0, -10); g.lineTo(0, 82); g.moveTo(52, 72); g.quadraticCurveTo(44, 26, 4, 10); g.stroke(); }));
  S('curve', 1, yel(() => { g.beginPath(); g.moveTo(-26, 84); g.lineTo(-26, 30); g.quadraticCurveTo(-26, -8, 10, -30); g.stroke(); upArrow(g, 26, -42, 1.7, .95); }));
  S('bump', 2, yel(() => { g.font = `800 50px ${FONT}`; g.fillText('LANE', 0, -26); g.fillText('ENDS', 0, 30); }));
  S('speed', 3, (w, h) => { g.fillStyle = '#f7f7f3'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 7; rr(g, 10, 10, w - 20, h - 20, 16); g.stroke(); g.fillStyle = '#111'; g.font = `700 42px ${FONT}`; g.fillText('SPEED', w / 2, 46); g.fillText('LIMIT', w / 2, 86); g.save(); g.translate(w / 2, 176); g.scale(1.25, 1); g.font = `700 136px ${FONT}`; g.fillText('70', 0, 4); g.restore(); });
  S('exit', 4, (w, h) => { green('EXIT', '218', { ar: 0 })(w, h); upArrow(g, w - 48, h - 58, 1, .75); });
  S('services', 5, (w, h) => { g.fillStyle = '#14509a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 6; rr(g, 9, 9, w - 18, h - 18, 18); g.stroke(); g.fillStyle = '#fff'; g.font = `600 44px ${FONT}`; g.fillText('GAS', w / 2, 62); g.fillText('FOOD', w / 2, 122); g.fillText('NEXT RIGHT', w / 2, 188, 205); });
  S('gas', 6, (w, h) => { g.fillStyle = '#c8161d'; g.fillRect(0, 0, w, 84); g.fillStyle = '#fff'; fit(g, 'PRONTO', w / 2, 46, 226, 62, 900); g.fillStyle = '#f4f4ef'; g.fillRect(0, 84, w, h); ['REGULAR 2.65', 'PLUS       3.00', 'DIESEL    3.19'].forEach((t, i) => { g.fillStyle = i == 2 ? '#0b6b38' : '#17191c'; fit(g, t, w / 2, 118 + i * 52, 224, 40, 800); }); });
  S('median', 7, (w, h) => { g.fillStyle = '#8f9291'; g.fillRect(0, 0, w, h); g.fillStyle = '#7d8080'; for (let i = 1; i < 4; i++) g.fillRect(0, i * 64 - 3, w, 6); g.fillStyle = '#9da09e'; g.fillRect(40, 0, 10, h); g.fillRect(w - 50, 0, 10, h); });
  const shop = (bg, fg, t) => (w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; fit(g, t, w / 2, h / 2, w - 20, 74, 900); };
  [['#f2f2ee', '#c42a1d', 'BRISCO'], ['#1c3f77', '#fff', 'TEXARAIL'], ['#efefe9', '#1d5d39', 'HARGROVE'], ['#a51e22', '#fff', 'TILE BARN']].forEach((a, i) => cell('shop' + i, i * 256, 1792, 256, 96, shop(...a)));
  [['NORVANE', '#13262e', '#eef4f4'], ['CALDERA TRUST', '#f1eee6', '#17395f'], ['BRIGHTWELL', '#0f4f6e', '#fff'], ['OAKHOLLOW', '#22382c', '#e9e2c8'], ['HEXTON', '#17191c', '#ff6a2b'], ['PALISADE INN', '#7c1d24', '#fff3df'], ['ARDENT DENTAL', '#f4f4f0', '#0e7c86'], ['TOLLIVER AUTO', '#b3161c', '#fff'],
    ['DONUTS', '#f3e9da', '#d8377a'], ['TACO LOCO', '#f2b21a', '#8c1f14'], ['NAIL SPA', '#efeae4', '#7a2f86'], ['LIQUOR', '#f0ece2', '#c01f1a'], ['GYM 24', '#1a1b1e', '#ffd21f'], ['TIRES', '#f1efe9', '#1c1c1c'], ['PHO & GRILL', '#1f5a34', '#fbf3dc'], ['FURNITURE', '#ece6da', '#1c3a6b']]
    .forEach((a, i) => cell('n' + i, (i % 8) * 256, 1890 + (i >> 3) * 79, 256, 78, shop(a[1], a[2], a[0])));
  cell('clear', 1024, 1792, 256, 96, (w, h) => { g.fillStyle = '#f5b40d'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 5; rr(g, 6, 6, w - 12, h - 12, 10); g.stroke(); g.fillStyle = '#111'; g.font = `800 54px ${FONT}`; g.fillText('20 FT 6 IN', w / 2, h / 2 + 3, w - 30); });
  [['Calloway St'], ['Mesa Verona Pkwy'], ['Ironwood Ave']].forEach((a, i) => cell('st' + i, 1280 + i * 256, 1792, 256, 96, (w, h) => { g.fillStyle = '#0b6242'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 4; rr(g, 5, 5, w - 10, h - 10, 12); g.stroke(); g.fillStyle = '#fff'; fit(g, a[0], w / 2, h / 2 + 2, w - 34, 50); }));
}

/* ================= foliage ================= */
function leafTex() {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rng(77);
    for (let pass = 0; pass < 4; pass++) for (let i = 0; i < 900; i++) {
      const a = r() * 6.283, lob = 1 + .17 * Math.sin(a * 5 + 1) + .11 * Math.sin(a * 9) + .05 * Math.sin(a * 17), d = Math.min(248, Math.sqrt(r()) * 205 * lob * (.74 + r() * .5)), x = w / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d;
      const up = 1 - y / h, l = 46 + pass * 36 + up * 62 + r() * 44, warm = r(); g.fillStyle = `rgb(${l * (.92 + warm * .16) | 0},${l | 0},${l * (.9 - warm * .22) | 0})`;
      g.save(); g.translate(x, y); g.rotate(a + (r() - .5) * 2.4); const L = 6 + r() * 9, W = L * (.34 + r() * .2); g.beginPath(); g.moveTo(-L, 0); g.quadraticCurveTo(0, -W * 1.5, L, 0); g.quadraticCurveTo(0, W * 1.5, -L, 0); g.fill(); if (pass > 1) { g.fillStyle = 'rgba(0,0,0,.16)'; g.beginPath(); g.moveTo(-L, 0); g.quadraticCurveTo(0, W * 1.5, L, 0); g.fill(); } g.restore();
    }
  });
}
function treeGeo(lo) { // unit tree: 1 m tall, trunk at the origin; trunk uv sits on an opaque leaf area
  const r = rng(5), P = [], N = [], U = [], C = [], I = [];
  const blobs = [[0, .66, 0, .32], [.27, .56, .08, .25], [-.26, .58, -.1, .26], [.06, .5, .27, .25], [-.06, .54, -.28, .25], [.1, .82, -.06, .21], [-.17, .4, .2, .2], [.2, .38, -.16, .19]];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(0, 1, 0);
  for (const [bx, by, bz, br0] of blobs) for (let k = 0; k < (lo ? 1 : 4); k++) { const br = lo ? br0 * 1.32 : br0;
    const th = (k + r() * .7) / 4 * 6.283, ph = lo ? .1 + r() * .5 : -.25 + r() * 1.25; n.set(Math.cos(th) * Math.cos(ph), Math.sin(ph), Math.sin(th) * Math.cos(ph));
    const cx = bx + n.x * br * .42, cy = by + n.y * br * .4, cz = bz + n.z * br * .42; a.crossVectors(t, n).normalize(); if (a.lengthSq() < .1) a.set(1, 0, 0); b.crossVectors(n, a);
    const q = r() * 6.28, c = Math.cos(q), s = Math.sin(q), sz = br * (1.0 + r() * .25), o = P.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const uu = u * c - v * s, vv = u * s + v * c, x = cx + (a.x * uu + b.x * vv) * sz, y = cy + (a.y * uu + b.y * vv) * sz * .85, z = cz + (a.z * uu + b.z * vv) * sz;
      P.push(x, y, z); const nx = x * 1.2, ny = (y - .48) * 1.7, nz = z * 1.2, l = Math.hypot(nx, ny, nz) || 1; N.push(nx / l, ny / l, nz / l); U.push(u * .5 + .5, v * .5 + .5);
      const sh = .42 + .8 * THREE.MathUtils.clamp((y - .25) / .65, 0, 1); C.push(sh, sh, sh);
    }
    I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const limb = (x0, y0, z0, r0, x1, y1, z1, r1) => { const o = P.length / 3; for (let i = 0; i <= 4; i++) { const h = i / 4 * 6.283, c = Math.cos(h), s = Math.sin(h); P.push(x0 + c * r0, y0, z0 + s * r0, x1 + c * r1, y1, z1 + s * r1); N.push(c, 0, s, c, 0, s); U.push(.5, .5, .5, .52); C.push(.42, .3, .22, .36, .26, .19); } for (let i = 0; i < 4; i++) { const k = o + i * 2; I.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); } };
  limb(0, -.1, 0, .04, .01, .36, 0, .03); if (!lo) limb(.01, .34, 0, .028, .24, .6, .06,   .012); if (!lo) limb(.01, .32, 0, .028, -.22, .6, -.08, .012);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); return g;
}

/* ================= materials ================= */
const NOISE = `float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}`;
const FADE = `#ifdef FAR_FADE
 { float fd=smoothstep(800.,945.,vViewPosition.z); if(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<fd) discard; }
#endif`;
function patch(m, U, vert, frag) {
  const key = 'scn' + Object.keys(frag).join() + frag[Object.keys(frag)[0]].length; m.customProgramCacheKey = () => key;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = (vert.decl || '') + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (vert.main || ''));
    let f = 'uniform float uNight;\n' + (vert.fdecl || '') + NOISE + '\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + FADE);
    for (const k in frag) f = f.replace(`#include <${k}>`, frag[k]); sh.fragmentShader = f;
  };
  return m;
}
const pair = mk => { const a = mk(), b = mk(); b.defines = { ...b.defines, FAR_FADE: 1 }; return [a, b]; };

const solidMat = U => pair(() => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86, metalness: 0 }), U,
  { decl: 'varying vec3 vP;varying vec3 vN0;\n', main: 'vP=position;vN0=normal;', fdecl: 'varying vec3 vP;varying vec3 vN0;\n' }, {
    color_fragment: `#include <color_fragment>
     { vec2 q=abs(vN0.y)>.7?vP.xz:vec2(vP.x+vP.z,vP.y*.35); float n=vn(q*.55)*.6+vn(q*2.6)*.4; float near=1.-smoothstep(60.,260.,vViewPosition.z);
       float lum=dot(diffuseColor.rgb,vec3(.33)); diffuseColor.rgb*=mix(1.,.8+.38*n,near*smoothstep(.05,.3,lum)); }`,
    emissivemap_fragment: `float em=1.-vColor.a; vec3 eC=vColor.rgb; if(uNight>1.2) eC=mix(eC,vec3(.78,.82,1.12),smoothstep(.55,.7,eC.g/max(eC.r,.01))*.85); totalEmissiveRadiance+=eC*em*mix(.7,9.,uNight); if(uNight>1.2){ float cm=max(totalEmissiveRadiance.r,max(totalEmissiveRadiance.g,totalEmissiveRadiance.b)); totalEmissiveRadiance*=.45/(1.+cm*1.3); }` }));

const signMat = (U, tex) => pair(() => patch(new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .55 }), U, {}, {
  map_fragment: `diffuseColor*=texture2D(map,vMapUv,-.75);`,
  emissivemap_fragment: `totalEmissiveRadiance+=diffuseColor.rgb*(1.-vColor.a)*uNight*1.5; if(uNight>1.2){ float cm=max(totalEmissiveRadiance.r,max(totalEmissiveRadiance.g,totalEmissiveRadiance.b)); totalEmissiveRadiance*=.7/(1.+cm*.9); }` }));

const facadeMat = U => pair(() => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 }), U,
  { decl: 'attribute vec4 ex;varying vec4 vEx;varying vec2 vM;\n', main: 'vEx=ex;vM=uv;', fdecl: `varying vec4 vEx;varying vec2 vM;float fGlass=0.,fRough=.85;vec3 fEm=vec3(0.);vec2 fJ=vec2(0.);
   float band(float f,float a,float b,float w){float c=smoothstep(a-w*.5,a+w*.5,f)-smoothstep(b-w*.5,b+w*.5,f);return mix(c,b-a,smoothstep(.45,1.1,w));}\n` }, {
    color_fragment: `#include <color_fragment>
    { float st=floor(vEx.x+.001), sd=fract(vEx.x), H=vEx.y; vec2 cell=vec2(vEx.w,vEx.z), g=vM/cell, id=floor(g), f=fract(g), w=fwidth(g);
      vec3 wall=diffuseColor.rgb; float mw=max(w.x,w.y), far=smoothstep(.4,1.2,mw), det=1.-smoothstep(.07,.26,mw); vec2 pm=fwidth(vM);
      // view ray in wall space, per metre of depth: drives recesses and the rooms behind the glass
      vec3 upV=vec3(viewMatrix[1][0],viewMatrix[1][1],viewMatrix[1][2]), Nw=normalize(vNormal), Vr=normalize(-vViewPosition); vec2 ray=vec2(dot(Vr,cross(upV,Nw)),dot(Vr,upV))/max(-dot(Vr,Nw),.18);
      wall*=mix(vec3(.93,.97,1.05),vec3(1.06,1.,.92),fract(sd*23.7))*(.86+.26*fract(sd*11.3)); // no two buildings the same
      wall*=.84+.24*vn(vM*vec2(.3,.06)+sd*40.);
      float cl0=1.-smoothstep(.25,.9,pm.x*2.6); wall*=1.-.26*cl0*smoothstep(.52,.95,vn(vec2(vM.x*2.6+sd*31.,vM.y*.11)))*smoothstep(-4.,H,vM.y); // run-off streaks
      float r=h21(id+sd*91.7), rf=h21(vec2(id.y,sd*57.)); float win=0., open=0., rev=0.; vec3 gl=mix(vec3(.30,.38,.43),vec3(.42,.51,.55),fract(sd*7.3)); gl=mix(gl,mix(vec3(.10,.30,.34),vec3(.11,.23,.37),fract(sd*31.)),step(.3,fract(sd*13.1))); float litP=.3, metal=.85;
      bool shopF=st<2.5&&vM.y<cell.y&&vM.y>0.;
      if(shopF){ // street level: tall glazing, doors, lit fascia with awnings
        float bx=vM.x/4.6, bi=floor(bx), fx=fract(bx), fy=vM.y/cell.y, wx=pm.x/4.6, wy=pm.y/cell.y, h=h21(vec2(bi,sd*19.)); vec2 q=vec2(fx,fy)+ray*vec2(.35/4.6,.35/cell.y)*det;
        float o=band(fx,.05,.95,wx)*band(fy,.07,.70,wy), in2=band(q.x,.05,.95,wx)*band(q.y,.07,.70,wy); win=o*in2; rev=o-win;
        float mul=band(fract(q.x*3.),.03,.97,wx*3.); win*=mix(1.,mul,det); vec3 fasc=h<.3?vec3(.32,.05,.04):h<.5?vec3(.04,.12,.26):h<.7?vec3(.05,.16,.10):vec3(.08,.08,.085);
        float fs=band(fy,.73,.93,wy); wall=mix(wall*.8,fasc,fs*step(.25,h)); float lt=fs*band(fx,.22,.78,wx)*band(fy,.79,.87,wy)*step(.38,fract(vM.x*2.3+h*7.))*step(.25,h); wall=mix(wall,vec3(.8),lt*det); fEm+=mix(vec3(1.,.8,.5),fasc*4.,.4)*lt*(.5+det);
        wall*=1.-.45*band(fy,.66,.73,wy)*(1.-o); gl=vec3(.10,.12,.13); litP=.9; metal=.55; r=h; f=q; id=vec2(bi,0.);
      } else if(st<.5){ // curtain wall: proud mullions, spandrels
        vec2 q=f+ray*vec2(.10)/cell*det; open=band(f.x,.03,.97,w.x)*band(f.y,.04,1.,w.y); float m=open*band(q.x,.03,.97,w.x)*band(q.y,.04,1.,w.y); float sp=1.-band(f.y,.3,1.,w.y); win=m; rev=open-m; gl*=mix(1.,.42,sp); wall=mix(wall,vec3(.42),.4); litP=.26*(1.-step(.5,sp));
        float tr=det*(1.-band(f.y,.29,.31,w.y)); win*=mix(1.,.55+.45*tr,det); wall=mix(wall,vec3(.20,.24,.26),.55*step(.3,fract(sd*13.1)));
      } else if(st<1.5){ // ribbon windows
        vec2 q=f+ray*vec2(.30)/cell*det; open=band(f.y,.36,.9,w.y)*band(f.x,.015,.985,w.x); win=band(q.y,.36,.9,w.y)*band(q.x,.015,.985,w.x)*open; rev=open-win; float mu=band(fract(q.x*4.),.025,.975,w.x*4.); win*=mix(1.,.25+.75*mu,det); gl*=.55; gl*=mix(1.,.42+.58*smoothstep(.92,.74,f.y),det); litP=.34;
        wall*=1.-.13*(1.-band(f.y,.03,1.,w.y)); wall*=1.-.35*det*band(f.y,.29,.355,w.y); wall*=1.+.10*det*band(f.y,.90,.93,w.y); 
      } else if(st<2.5){ // punched, deep reveals, some with air conditioners
        vec2 q=f+ray*vec2(.34)/cell*det; open=band(f.x,.2,.8,w.x)*band(f.y,.24,.82,w.y); win=open*band(q.x,.2,.8,w.x)*band(q.y,.24,.82,w.y); rev=open-win; float mu=1.-band(abs(q.x-.5),-.1,.018,w.x)*1.; win*=mix(1.,.3+.7*mu,det); gl*=.5; gl*=mix(1.,.4+.6*smoothstep(.84,.62,f.y),det); litP=.3;
        wall*=1.-.2*band(f.x,.17,.83,w.x)*band(f.y,.18,.24,w.y); wall*=1.-det*.3*band(f.x,.2,.8,w.x)*smoothstep(.24,-.1,f.y)*step(f.y,.18)*smoothstep(.3,.8,vn(vec2(vM.x*5.,id.y)));
        float ac=step(fract(r*41.),.16)*det*band(f.x,.36,.66,w.x)*band(f.y,.2,.39,w.y); vec3 acc=vec3(.50,.49,.46)*(.55+.45*band(fract(f.y*34.),.3,1.,w.y*34.))*(1.-.4*band(f.y,.19,.215,w.y)); wall=mix(wall,acc,ac); win*=1.-ac; rev*=1.-ac; 
      } else if(st<3.5){ // parking deck: ledge, dark bay, tube lights, parked cars
        float o=band(f.y,.4,.93,w.y)*band(f.x,.05,.95,w.x); vec2 q=f+ray*vec2(2.2)/cell*det; vec3 in3=vec3(.028,.027,.026)*(1.+2.*smoothstep(.75,.9,f.y)); float tb=smoothstep(.8,.92,f.y)*band(f.x,.35,.65,w.x);
        float ci=floor(q.x*3.), cx=fract(q.x*3.)-.5, ch=h21(vec2(ci+id.x*3.,id.y+sd*9.)); float cb=step(.35,ch)*(1.-smoothstep(.36,.44,abs(cx)))*(1.-smoothstep(.50,.56,q.y+.16*smoothstep(.16,.4,abs(cx)))); in3=mix(in3,mix(vec3(.02),vec3(.22,.21,.2),fract(ch*7.))*(.6+.4*fract(ch*13.)),cb*det*.7);
        in3=mix(in3,vec3(.075),det*(1.-band(q.x,.06,.94,w.x))*step(q.x,1.)*step(0.,q.x)); wall*=1.-.28*det*band(f.y,.33,.4,w.y); wall*=1.+.08*band(f.y,.0,.05,w.y); wall=mix(wall,in3,o); fEm=vec3(1.,.72,.42)*o*(.22+.9*tb)*(1.-.6*cb*det);
      } else if(st<4.5){ // corrugated metal
        float k=1.-smoothstep(.2,.8,pm.x*3.), c=sin(vM.x*18.); wall*=1.+.13*c*k; fJ.x=c*.22*(1.-smoothstep(.1,.6,pm.x*3.)); fRough=.5;
        float lap=band(fract(vM.y/3.1),.0,.012,pm.y/3.1); wall*=1.-.25*lap; float ru=smoothstep(.66,.9,vn(vec2(vM.x*1.7+sd*9.,vM.y*.13)))*smoothstep(0.,H,vM.y); wall=mix(wall,vec3(.24,.12,.06),ru*.4*k); wall=mix(wall,vec3(.17,.15,.12),smoothstep(1.6,0.,vM.y+vn(vM*.8))*.5);
        float dx=vM.x/9., dr=step(vM.y,4.2)*band(fract(dx),.3,.72,w.x*.5)*step(.35,h21(vec2(floor(dx),sd))), dw=pm.y/.52; wall=mix(wall,vec3(.42,.43,.43)*(1.-.22*band(fract(vM.y/.52),.0,.12,dw)),dr); float df=band(fract(dx),.285,.735,w.x*.5)*step(vM.y,4.4)*step(.35,h21(vec2(floor(dx),sd)))-dr; wall=mix(wall,vec3(.05),max(df,0.)*.9); fJ.x*=1.-dr;
        wall=mix(wall,vec3(.05),dr*band(fract(dx),.33,.69,w.x*.5)*step(vM.y,1.1)*step(.8,vM.y)*k); float sp=band(fract(vM.x/12.),.0,.018,pm.x/12.); wall*=1.-.4*sp; 
        wall*=1.-.35*smoothstep(.0,.35,vM.y-(H-.5));
      } else { // house
        vec2 q=f+ray*vec2(.12)/cell*det; open=band(f.x,.3,.7,w.x)*band(f.y,.36,.8,w.y)*step(.35,r); win=open*band(q.x,.3,.7,w.x)*band(q.y,.36,.8,w.y); rev=open-win; float fr=band(f.x,.26,.74,w.x)*band(f.y,.32,.84,w.y)*step(.35,r)-open; wall=mix(wall,vec3(.75,.73,.68),max(fr,0.)*det); wall*=1.-.10*det*band(fract(vM.y*4.),.0,.18,pm.y*4.); gl*=.4; litP=.5; metal=.4;
      }
      if(st<2.5){ float pt=H-vM.y; if(pt<1.1){ win=rev=0.; float cop=1.-smoothstep(.2-pm.y,.2+pm.y,pt); wall*=1.+.22*cop-.42*band(pt,.2,.36,pm.y)*(1.-smoothstep(.15,.5,pm.y)); } if(vM.y<0.) win=rev=0.; }
      wall=mix(wall,wall*(.42+.25*smoothstep(-.4,.4,ray.x)),clamp(rev,0.,1.)); // shaded reveal
      if(st<2.5&&!shopF&&id.y<.5){ gl*=.55; litP=.75; }
      // street and lower city mirrored in the bottom panes
      float cl=9.+13.*h21(vec2(floor(vM.x/11.),sd*13.)); gl*=mix(.5,1.,smoothstep(cl-1.,cl+1.,vM.y));
      float bl=0.; if(!shopF){ float drop=fract(r*17.3); bl=step(st<.5?.8:.55,r)*smoothstep(1.-drop*.62-.02,1.-drop*.62+.02,f.y)*(1.-smoothstep(.15,.6,mw))*(st<.5?.55:1.); vec3 bc=mix(vec3(.44,.41,.35),vec3(.30,.32,.33),step(.5,fract(r*5.1)))*(1.-.35*det*band(fract(f.y*26.),0.,.35,w.y*26.)); gl=mix(gl,bc,bl*.55); }
      gl*=.82+.36*h21(id*1.7+sd*3.); // pane to pane tint
      gl*=.72+.62*smoothstep(.3,.75,vn(vM*vec2(.045,.07)+sd*60.))*(.6+.4*smoothstep(0.,H,vM.y)); // clouds and sky drifting across the glass
      fGlass=win*metal*(1.-.6*bl); fRough=mix(fRough,.06+.10*fract(r*7.),win); diffuseColor.rgb=mix(wall,gl,win);
      fJ+=((vec2(r,h21(id.yx+sd))-.5)*.05+(f-.5)*vec2(.016,.010)*(r-.4))*win*(1.-far); // every pane sits slightly differently, so sun and sky break up across it
      float runL=step(rf,.24), on=clamp(step(r,litP*.55)+runL*step(r,.86)*step(.01,litP),0.,1.); on=mix(on,litP*.8,far); if(shopF) on=step(r,.8);
      vec3 lc=mix(vec3(1.,.6,.27),vec3(.86,.9,.88),step(.74,fract(sd*17.3+rf*.5+r*.12)));
      if(uNight>1.01){ float q=fract(r*57.3+rf*3.); lc=q<.10?vec3(.35,.75,1.):q<.14?vec3(1.,.28,.55):lc; lc*=.75+.9*step(.9,fract(r*13.7)); lc*=shopF?.8:.05+.55*step(.52,fract(r*91.7)); if(st<2.5&&H>34.&&sd>.45){ float cr=smoothstep(H-1.15,H-1.,vM.y)*(1.-.7*far); fEm+=(sd>.82?vec3(.15,.9,1.):sd>.66?vec3(1.,.35,.12):vec3(.9,.92,1.))*cr*.8; } } // night: screens, colour, lit crowns
      float room=1.; if(uNight>.01&&det>.01&&win>.01&&st<2.5){ // rooms: ceiling with light strips, back wall with furniture, darker floor
        vec2 c2=shopF?vec2(4.6,cell.y):cell; vec2 q=f+ray*2.6/c2; float ce=smoothstep(.92,.96,q.y), fl=smoothstep(.12,.04,q.y); float cx=q.x*c2.x*1.1, fur=step(q.y,.18+.4*h21(vec2(floor(cx),id.x+id.y*7.+sd*5.)));
        room=.85-.55*fur*(1.-ce); room=mix(room,.75+1.5*step(.6,fract((q.y-.94)*3.+.25))*step(.25,fract(q.x*1.5)),ce); room=mix(room,.35,fl); room=mix(1.,room,det); room*=1.-.55*bl; }
      fEm+=lc*win*on*room*(.22+.75*fract(r*31.))*mix(mix(.55,1.2,f.y),.8,far);
      diffuseColor.rgb*=mix(.62,1.,smoothstep(0.,7.,vM.y)); }`,
    roughnessmap_fragment: 'float roughnessFactor=fRough;', metalnessmap_fragment: 'float metalnessFactor=fGlass;',
    normal_fragment_maps: `normal=normalize(normal+vec3(fJ,0.));`,
    emissivemap_fragment: `totalEmissiveRadiance+=fEm*uNight*1.5; if(uNight>1.2){ float cm=max(totalEmissiveRadiance.r,max(totalEmissiveRadiance.g,totalEmissiveRadiance.b)); totalEmissiveRadiance*=.45/(1.+cm*1.3); }` }));

const treeMat = (U, tex) => pair(() => patch(new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .9, alphaTest: .4, side: THREE.DoubleSide, envMapIntensity: .8 }), U, {}, {
  color_fragment: `float upl=step(2.,vColor.b/max(vColor.r,1e-3)); diffuseColor.rgb*=vec3(vColor.rg,mix(vColor.b,vColor.r*.45,upl));`,
  map_fragment: `vec4 lf=texture2D(map,vMapUv,-.4); vec3 leafT=lf.rgb; float wood=step(vMapUv.y,.53)*step(.499,vMapUv.x)*step(vMapUv.x,.501); diffuseColor.a*=lf.a; diffuseColor.rgb*=mix(lf.rgb*mix(vec3(.86,.98,.9),vec3(1.22,1.08,.62),smoothstep(.42,.86,lf.g)),vec3(.35),wood);`,
  alphatest_fragment: `{ float nr=1.-smoothstep(25.,140.,vViewPosition.z), dz=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5; if(clamp(diffuseColor.a*(1.+.5*(1.-nr)),0.,1.)+dz*.42<.42) discard; diffuseColor.a=1.; }`,
  normal_fragment_begin: 'vec3 normal=normalize(normalize(vNormal)+(vec3(leafT.r-leafT.b,leafT.g,leafT.b)*2.2-1.)*vec3(.35,.45,.2)*(1.-wood)*(1.-smoothstep(60.,220.,vViewPosition.z))); vec3 nonPerturbedNormal=normal;',
  emissivemap_fragment: `
  #if NUM_DIR_LIGHTS > 0
   { float th=max(dot(normalize(vViewPosition),-directionalLights[0].direction),0.), wr=max(dot(-normal,directionalLights[0].direction),0.); totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.15,1.3,.4)*directionalLights[0].color*(1.-wood)*(.035+.09*wr+.30*th*th*th)*smoothstep(.45,1.1,vColor.r+vColor.g*2.); }
  #endif
  if(upl>.5&&uNight>.01){ float dn=.5-.5*dot(normal,vec3(viewMatrix[1][0],viewMatrix[1][1],viewMatrix[1][2])); totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.74,.38)*uNight*(uNight>1.2?.55:1.)*(.03+.75*dn*dn); }` }));

/* ================= geometry writer ================= */
const lin = new THREE.Color(), colCache = new Map();
function linear(hex) { let c = colCache.get(hex); if (!c) { lin.set(hex); c = [lin.r * 255, lin.g * 255, lin.b * 255]; colCache.set(hex, c); } return c; }
class Buf {
  constructor(nv, ex) {
    this.cap = nv; this.p = new Float32Array(nv * 3); this.n = new Int8Array(nv * 3); this.c = new Uint8Array(nv * 4); this.u = new Float32Array(nv * 2); this.x = ex ? new Float32Array(nv * 4) : null; this.i = new Uint16Array(nv * 1.6 | 0);
    const g = this.geo = new THREE.BufferGeometry(), A = (n, a, k, norm) => { const b = new THREE.BufferAttribute(a, k, norm); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); };
    A('position', this.p, 3); A('normal', this.n, 3, true); A('color', this.c, 4, true); A('uv', this.u, 2); if (ex) A('ex', this.x, 4); g.setIndex(new THREE.BufferAttribute(this.i, 1).setUsage(THREE.DynamicDrawUsage)); g.boundingSphere = new THREE.Sphere();
    this.r = 200; this.g = 200; this.b = 200; this.a = 255; this.e = [0, 0, 1, 1];
    this.ox = this.oy = this.oz = 0; this.cs = 1; this.sn = 0; this.clear();
  }
  clear() { this.nv = 0; this.ni = 0; }
  // local frame: X right, Y up, Z back towards the rider
  frame(o) { this.ox = o.x; this.oy = o.y; this.oz = o.z; this.cs = o.cs; this.sn = o.sn; this.yaw = o.yaw || 0; return this; }
  color(hex, k = 1, a = 1) { const c = linear(hex); this.r = Math.min(255, c[0] * k); this.g = Math.min(255, c[1] * k); this.b = Math.min(255, c[2] * k); this.a = a * 255; return this; }
  v(x, y, z, nx, ny, nz, u, v) {
    const k = this.nv++, cs = this.cs, sn = this.sn, p = k * 3; if (k >= this.cap) { this.nv--; this.full = 1; return 0; }
    this.p[p] = this.ox + x * cs - z * sn; this.p[p + 1] = this.oy + y; this.p[p + 2] = this.oz + x * sn + z * cs;
    this.n[p] = (nx * cs - nz * sn) * 127; this.n[p + 1] = ny * 127; this.n[p + 2] = (nx * sn + nz * cs) * 127;
    const c = k * 4; this.c[c] = this.r; this.c[c + 1] = this.g; this.c[c + 2] = this.b; this.c[c + 3] = this.a; this.u[k * 2] = u; this.u[k * 2 + 1] = v; if (this.x) this.x.set(this.e, c); return k;
  }
  q(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, u0 = 0, v0 = 0, u1 = 1, v1 = 1) { // ccw quad
    if (this.nv + 4 > this.cap || this.ni + 6 > this.i.length) { this.full = 1; return; }
    let ex = bx - ax, ey = by - ay, ez = bz - az, fx = dx - ax, fy = dy - ay, fz = dz - az, nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx, l = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l;
    const o = this.v(ax, ay, az, nx, ny, nz, u0, v0); this.v(bx, by, bz, nx, ny, nz, u1, v0); this.v(cx, cy, cz, nx, ny, nz, u1, v1); this.v(dx, dy, dz, nx, ny, nz, u0, v1);
    const i = this.i, k = this.ni; i[k] = o; i[k + 1] = o + 1; i[k + 2] = o + 2; i[k + 3] = o; i[k + 4] = o + 2; i[k + 5] = o + 3; this.ni += 6;
  }
  box(cx, cy, cz, w, h, d, bottom = 0) { // cy = base
    const a = cx - w / 2, b = cx + w / 2, y = cy, t = cy + h, e = cz - d / 2, f = cz + d / 2;
    this.q(a, y, f, b, y, f, b, t, f, a, t, f, 0, 0, w, h); if (!this.cull || Math.abs(this.yaw) > .4) this.q(b, y, e, a, y, e, a, t, e, b, t, e, 0, 0, w, h);
    this.q(b, y, f, b, y, e, b, t, e, b, t, f, 0, 0, d, h); this.q(a, y, e, a, y, f, a, t, f, a, t, e, 0, 0, d, h);
    this.q(a, t, f, b, t, f, b, t, e, a, t, e, 0, 0, w, d); if (bottom) this.q(a, y, e, b, y, e, b, y, f, a, y, f, 0, 0, w, d); return this;
  }
  beam(x0, y0, z0, x1, y1, z1, r) { // thin square bar
    let dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; let sx, sy, sz;
    if (Math.abs(dy) > .9) { sx = 1; sy = 0; sz = 0; } else { const m = Math.hypot(dx, dz); sx = -dz / m; sy = 0; sz = dx / m; }
    const tx = (dy * sz - dz * sy) * r, ty = (dz * sx - dx * sz) * r, tz = (dx * sy - dy * sx) * r; sx *= r; sy *= r; sz *= r;
    for (let k = 0; k < 4; k++) { const a = k === 0 || k === 3 ? 1 : -1, b = k < 2 ? 1 : -1, c = k < 2 ? (k ? -1 : -1) : 1, k2 = (k + 1) % 4, a2 = k2 === 0 || k2 === 3 ? 1 : -1, b2 = k2 < 2 ? 1 : -1;
      const px = sx * a + tx * b, py = sy * a + ty * b, pz = sz * a + tz * b, qx = sx * a2 + tx * b2, qy = sy * a2 + ty * b2, qz = sz * a2 + tz * b2;
      this.q(x0 + px, y0 + py, z0 + pz, x0 + qx, y0 + qy, z0 + qz, x1 + qx, y1 + qy, z1 + qz, x1 + px, y1 + py, z1 + pz); }
    return this;
  }
  cyl(x, y, z, r0, r1, h, n = 8, cap = 0) {
    if (this.nv + n * 3 + 4 > this.cap) { this.full = 1; return this; }
    const o = this.nv, I = this.i;
    for (let i = 0; i <= n; i++) { const a = i / n * 6.28318, c = Math.cos(a), s = Math.sin(a); this.v(x + c * r0, y, z + s * r0, c, 0, s, a * r0, 0); this.v(x + c * r1, y + h, z + s * r1, c, 0, s, a * r0, h); }
    for (let i = 0; i < n; i++) { const k = o + i * 2; I[this.ni++] = k; I[this.ni++] = k + 1; I[this.ni++] = k + 2; I[this.ni++] = k + 2; I[this.ni++] = k + 1; I[this.ni++] = k + 3; }
    if (cap) { const m = this.v(x, y + h + (cap > 1 ? r1 * .22 : 0), z, 0, 1, 0, 0, 0), b = this.nv; for (let i = 0; i <= n; i++) { const a = i / n * 6.28318; this.v(x + Math.cos(a) * r1, y + h, z + Math.sin(a) * r1, 0, 1, 0, 0, 0); } for (let i = 0; i < n; i++) { I[this.ni++] = m; I[this.ni++] = b + i + 1; I[this.ni++] = b + i; } }
    return this;
  }
  prism(P, y0, y1, roofHex) { // P = [x,z,...] ccw from above; uv in metres
    let u = 0; const n = P.length / 2; let mx = 0, mz = 0;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, ax = P[i * 2], az = P[i * 2 + 1], bx = P[j * 2], bz = P[j * 2 + 1], l = Math.hypot(bx - ax, bz - az); if (bx - ax < -.8 * l && Math.abs(this.yaw) < .4) { u += l; mx += ax / n; mz += az / n; continue; } this.q(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az, u, y0, u + l, y1); u += l; mx += ax / n; mz += az / n; }
    return [mx, mz];
  }
  upload(mesh, cx, cy, cz, r) {
    const g = this.geo; for (const k in g.attributes) { const a = g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, this.nv) * a.itemSize); a.needsUpdate = true; } g.index.clearUpdateRanges(); g.index.addUpdateRange(0, Math.max(1, this.ni)); g.index.needsUpdate = true;
    g.setDrawRange(0, this.ni); g.boundingSphere.center.set(cx, cy, cz); g.boundingSphere.radius = r; mesh.visible = this.ni > 0;
  }
}

/* ================= module ================= */
export async function create(ctx) {
  const { scene, path } = ctx, group = new THREE.Group(); group.name = 'scenery'; scene.add(group);
  const U = { uNight: { value: 0 }, uPool: { value: 1 } }; // uNight: 0 day, 1 dusk, above 1 night. uPool scales the painted light pools (sky.js lights the road for real at night)
  const groundY = (s, x) => { const f = ctx.modules.road?.groundY; if (f) { const y = f(s, x); if (Number.isFinite(y)) return y; } return path.zone(s) === 'bridge' && (x > 11.5 || x < -30) ? -9 : 0; };
  const atlas = canvasTex(3072, 3072, g => { g.scale(1.5, 1.5); paintAtlas(g); }, { aniso: 16 }), leaves = leafTex(), tGeo = treeGeo(), tFar = treeGeo(true);
  const MS = solidMat(U), MF = facadeMat(U), MG = signMat(U, atlas), MT = treeMat(U, leaves);
  const wireMat = new THREE.LineBasicMaterial({ color: 0x17191c, transparent: true, opacity: .6 });

  /* ---- glow sprites + light pools, one instanced draw ---- */
  const GN = GLOWS * NC, gA = new THREE.InstancedBufferAttribute(new Float32Array(GN * 4), 4), gB = new THREE.InstancedBufferAttribute(new Float32Array(GN * 4), 4), gC = new THREE.InstancedBufferAttribute(new Float32Array(GN * 2), 2);
  const gGeo = new THREE.InstancedBufferGeometry(); gGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); gGeo.setIndex([0, 1, 2, 0, 2, 3]); gGeo.setAttribute('iA', gA); gGeo.setAttribute('iB', gB); gGeo.setAttribute('iC', gC); gGeo.instanceCount = GN;
  const gMat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `attribute vec4 iA,iB;attribute vec2 iC;uniform float uNight,uPool;varying vec2 vU;varying vec3 vC;varying float vT;
     void main(){ vU=position.xy; float ty=mod(iB.w,2.), al=step(1.5,iB.w); vT=ty; float on=max(uNight,al); vC=iB.rgb*on; if(uNight>1.2&&al<.5){ float q=smoothstep(.55,.65,iB.g/max(iB.r,.001)); if(ty>.5||iC.x<1.5) vC=mix(vC,vec3(.80,.82,1.12)*iB.r*on,q*(ty>.5||iC.x>.5?1.:.6)); else vC=vec3(1.5,.62,.16)*iB.r*on; }
      if(iA.w<=0.||on<.01){ gl_Position=vec4(2.,2.,2.,1.); return; }
      if(ty>.5){ float c=cos(iC.x),s=sin(iC.x); vec2 p=position.xy*iA.w*vec2(.72,1.); vec4 mv=viewMatrix*vec4(iA.x+c*p.x+s*p.y,iA.y+iC.y*p.y,iA.z+s*p.x-c*p.y,1.); vC*=exp(mv.z*.0045)*uPool; gl_Position=projectionMatrix*mv; }
      else { vec4 mv=viewMatrix*vec4(iA.xyz,1.); float d=-mv.z; mv.xyz*=1.-min(.6/max(d,1.),.2); mv.xy+=position.xy*(iA.w+d*.006); vC*=mix(.15,1.,smoothstep(8.,45.,d))*mix(.35,1.,exp(-d*.0016)); gl_Position=projectionMatrix*mv; } }`,
    fragmentShader: `uniform float uNight;varying vec2 vU;varying vec3 vC;varying float vT; void main(){ float d=dot(vU,vU); if(d>1.) discard; if(uNight>1.2&&vT<.5){ gl_FragColor=vec4((mix(vC,vec3(dot(vC,vec3(.33))),.5)*exp(-d*62.)*5.+vC*vec3(.62,.55,1.2)*(exp(-d*7.)*.22+exp(-d*24.)*.40))*(1.-d)*.5,0.); return; } float k=vT>.5?pow(1.-d,2.2):(exp(-d*7.)*.55+exp(-d*70.)*2.2)*(1.-d); gl_FragColor=vec4(vC*k,0.); }` });
  const glow = new THREE.Mesh(gGeo, gMat); glow.frustumCulled = false; glow.renderOrder = 5; group.add(glow);

  /* ---- distant skyline ring (follows the camera) ---- */
  const ring = makeRing(U); group.add(ring);

  /* ---- chunk pool ---- */
  const chunks = [];
  for (let k = 0; k < NC; k++) {
    const g = new THREE.Group(), near = new Buf(7600), far = new Buf(24000), fac = new Buf(2600, true), sig = new Buf(520); far.cull = 1;
    const mk = (b, m, cast) => { const o = new THREE.Mesh(b.geo, m); o.castShadow = cast; o.receiveShadow = cast; g.add(o); return o; };
    const ch = { k, c: -1, g, near, far, fac, sig, mN: mk(near, MS[0], true), mF: mk(far, MS[0], false), mB: mk(fac, MF[0], false), mS: mk(sig, MG[0], false), glowN: 0 };
    const im = ch.trees = new THREE.InstancedMesh(tGeo, MT[0], TREES); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(TREES * 3), 3); im.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 230); im.castShadow = true; g.add(im);
    const wg = new THREE.BufferGeometry(); ch.wp = new Float32Array(3 * 2 * 900); wg.setAttribute('position', new THREE.BufferAttribute(ch.wp, 3).setUsage(THREE.DynamicDrawUsage)); wg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 260); ch.wires = new THREE.LineSegments(wg, wireMat); g.add(ch.wires);
    group.add(g); chunks.push(ch);
  }

  /* ================= chunk building ================= */
  const org = new THREE.Vector3(), P = new THREE.Vector3(), Pq = new THREE.Vector3(), O = { x: 0, y: 0, z: 0, cs: 1, sn: 0 };
  const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), e3 = new THREE.Euler(), sc3 = new THREE.Vector3();
  let C, R, nT, nW, S0, zn, ar, own;             // current chunk context
  const at = (s, x, y = 0, yaw = 0) => { path.pos(s, x, y, P).sub(org); const h = path.heading(s) - yaw; O.x = P.x; O.y = P.y; O.z = P.z; O.cs = Math.cos(h); O.sn = Math.sin(h); O.yaw = yaw; return O; };
  const onG = (s, x, yaw = 0) => at(s, x, groundY(s, x), yaw);
  const rnd = (a, b) => a + R() * (b - a), pick = a => a[R() * a.length | 0];
  let FX = []; const cross = (s, d) => { for (const c of FX) if (Math.abs(s - c) < d) return true; return false; };
  const ramp = (s, x, pad = 0) => { for (const c of FX) { const d = s - c; if ((d > -334 - pad && d < -96 + pad && x > 27 - pad && x < 39 + pad) || (d > -274 - pad && d < 304 + pad && x < -32 + pad && x > -53 - pad)) return true; } return false; }; // where the low ends of the ramps climb: bushes only
  const nearDeck = (s, d) => path.overpasses(Math.max(0, s - d), s + d).length > 0;
  const nearOver = (s, d) => nearDeck(s, d) || path.tunnels(Math.max(0, s - d), s + d).length > 0 || cross(s, Math.max(d, 16)); // no gantries, lamps or poles in tunnels
  function glowAt(x, y, z, size, r, g, b, type = 0, h = 0, gr = 0) { // chunk-local position
    if (C.glowN >= GLOWS) return; const i = C.k * GLOWS + C.glowN++; gA.setXYZW(i, x + org.x, y + org.y, z + org.z, size); gB.setXYZW(i, r, g, b, type); gC.setXY(i, h, gr);
  }
  const loc = (o, x, y, z, out) => out.set(o.x + x * o.cs - z * o.sn, o.y + y, o.z + x * o.sn + z * o.cs);
  function pool(s, x, r, cr, cg, cb, always) { path.pos(s, x, .05, P).sub(org); glowAt(P.x, P.y, P.z, r, cr, cg, cb, always ? 3 : 1, path.heading(s), path.grade(s)); }
  function tree(s, x, h, sink = 0, y, wide = 1) {
    if (nT >= TREES) return; if (h > 3.1 && FX.length && Math.abs(x) < 76 && (cross(s, 17) || ramp(s, x, 1.5) || (cross(s, 92) && ((x > 12 && x < 26) || (x < -30 && x > -42))))) return; path.pos(s, x, (y ?? groundY(s, x)) - sink * h, P).sub(org); qt.setFromEuler(e3.set(0, R() * 6.28, 0)); const w = h * rnd(.8, 1.2) * wide; m4.compose(P, qt, sc3.set(w, h, w)); C.trees.setMatrixAt(nT, m4);
    const v = R(), k = rnd(.62, 1); const c = v < .62 ? [.21, .27, .1] : v < .85 ? [.32, .33, .15] : [.38, .27, .13]; C.trees.instanceColor.setXYZ(nT, c[0] * k, c[1] * k, c[2] * k + lit * 4); nT++;
  }
  let lit = 0; // 1: the tree stands over shop fronts and is lit from below at night (carried in the blue channel)
  const bush = (s, x, w) => tree(s, x, w, .34);
  function wire(x0, y0, z0, x1, y1, z1, sag, n = 8) { const w = C.wp; for (let i = 0; i < n && nW < 1800; i++) for (let j = 0; j < 2; j++) { const t = (i + j) / n, k = nW++ * 3; w[k] = x0 + (x1 - x0) * t; w[k + 1] = y0 + (y1 - y0) * t - sag * 4 * t * (1 - t); w[k + 2] = z0 + (z1 - z0) * t; } }
  function sign(o, cell, x, y, z, w, h, glow = .8, back = true) { // facing the rider (+z), centre x,y
    const b = C.sig.frame(o).color(0xffffff, 1, 1 - glow), c = CELLS[cell]; b.q(x - w / 2, y - h / 2, z, x + w / 2, y - h / 2, z, x + w / 2, y + h / 2, z, x - w / 2, y + h / 2, z, c[0], c[1], c[2], c[3]);
    if (back) { const m = CELLS.median; b.color(0xffffff, .9); b.q(x + w / 2, y - h / 2, z - .06, x - w / 2, y - h / 2, z - .06, x - w / 2, y + h / 2, z - .06, x + w / 2, y + h / 2, z - .06, m[0], m[1], m[2], m[3]); }
  }

  /* ---- props ---- */
  function lamp(s, x, dbl, h = 12) {
    const o = at(s, x, 0), b = C.near.frame(o).color(0x9a9d9e); b.box(0, 0, 0, .5, .9, .5); b.cyl(0, .9, 0, .13, .075, h - .9, 7);
    for (const d of dbl ? [1, -1] : [-Math.sign(x)]) {
      b.color(0x9a9d9e); b.beam(0, h - .7, 0, d * 1.3, h + .25, 0, .045); b.beam(d * 1.3, h + .25, 0, d * 2.9, h + .42, 0, .045); b.color(0x74787a).box(d * 3.2, h + .34, 0, .95, .17, .34);
      b.color(0xffe2ae, 1, 0); b.q(d * 3.2 - .38, h + .33, -.14, d * 3.2 + .38, h + .33, -.14, d * 3.2 + .38, h + .33, .14, d * 3.2 - .38, h + .33, .14);
      loc(o, d * 3.2, h + .28, 0, P); { const k = Math.round((s - 27) * 3 / 160) % 12; glowAt(P.x, P.y, P.z, 1.5, 1.5, 1.02, .56, 0, k === 7 || k === 8 ? 2 : 1); } pool(s, x + d * 5.2, 17, .115, .078, .04); // 1 = LED, 2 = sodium at night (sky.js lights the road to match)
    }
  }
  function highMast(s, x) { const o = onG(s, x), b = C.near.frame(o).color(0x9fa3a5); b.cyl(0, 0, 0, .34, .16, 30, 8); b.color(0x6d7173).cyl(0, 29.6, 0, 1.1, 1.1, .35, 10, 1); b.color(0xffe9c2, 1, 0); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; b.box(Math.cos(a) * 1.4, 29.4, Math.sin(a) * 1.4, .5, .22, .5, 1); } loc(o, 0, 29.4, 0, P); glowAt(P.x, P.y, P.z, 3.4, 2.6, 2.0, 1.25); }
  function gantry(s, i) {
    const r = rng(i * 13 + 5), o = at(s, 0), b = C.near.frame(o), full = r() < .4, x0 = full ? LSIDE : MEDIAN, x1 = RSIDE, y = 7.1, H = 1.25, D = .95, st = 0xa7aaab;
    b.color(st); for (const x of full ? [x0, MEDIAN, x1] : [x0, x1]) { b.box(x, 0, 0, .8, 1.0, 1.7); b.cyl(x, .9, -D / 2, .17, .15, y + H - .8, 8); b.cyl(x, .9, D / 2, .17, .15, y + H - .8, 8); for (let k = 0; k < 4; k++) { const a = k & 1 ? 1 : -1; b.beam(x, 1.2 + k * 1.5, a * D / 2, x, 2.7 + k * 1.5, -a * D / 2, .045); } }
    for (const yy of [y, y + H]) for (const zz of [-D / 2, D / 2]) b.beam(x0, yy, zz, x1, yy, zz, .075);
    const n = Math.round((x1 - x0) / 1.9), dx = (x1 - x0) / n; for (let k = 0; k < n; k++) { const a = x0 + k * dx, c = a + dx, f = k & 1; for (const zz of [-D / 2, D / 2]) b.beam(a, f ? y : y + H, zz, c, f ? y + H : y, zz, .04); b.beam(a, y, -D / 2, a, y, D / 2, .035); b.beam(a, y + H, f ? D / 2 : -D / 2, c, y + H, f ? -D / 2 : D / 2, .035); b.beam(a, y, D / 2, a, y + H, D / 2, .035); }
    // catwalk + sign lights
    b.color(0x7c8082).box(.4, y - 1.45, 1.35, 19, .07, .7, 1);
    const pr = [[0, 1], [4, 2], [7, 6], [0, 5], [4, 1], [3, 2]][i % 6]; const z = D / 2 + .28;
    sign(o, 'g' + pr[0], -3.4, y + .62, z, 6.6, 3.3, .45); sign(o, 'g' + pr[1], 5.3, y + .62, z, 6.6, 3.3, .45);
    if (full) { const o2 = at(s, -20, 0, Math.PI); sign(o2, 'g' + (pr[0] + 1) % 8, -4, y + .62, z, 6.2, 3.1, .3); sign(o2, 'g' + (pr[1] + 2) % 8, 4.4, y + .62, z, 6.2, 3.1, .3); }
    C.near.frame(at(s, 0)).color(0xfff0d0, 1, 0); for (const x of [-5, -1.8, 3.8, 6.9]) C.near.box(x, y - 1.36, 1.6, .5, .1, .2);
    for (const x of [-3.4, 5.3]) { loc(at(s, 0), x, y - 1.2, 1.5, P); glowAt(P.x, P.y, P.z, 1.0, .5, .42, .3); }
  }
  function roadSign(s, x, kind) {
    const y0 = 0, o = at(s, x, y0), b = C.near.frame(o).color(0x8d9193); b.box(0, 0, 0, .09, 3.4, .06);
    if (kind === 'merge' || kind === 'curve' || kind === 'bump') { // diamond
      const c = CELLS[kind], g = C.sig.frame(o).color(0xffffff, 1, .45), r = 1.08, y = 3.55, z = .07; g.q(0, y - r, z, r, y, z, 0, y + r, z, -r, y, z, c[0], c[1], c[2], c[3]); const m = CELLS.median; g.color(0xffffff, .9); g.q(0, y - r, z - .04, -r, y, z - .04, 0, y + r, z - .04, r, y, z - .04, m[0], m[1], m[2], m[3]);
      b.box(0, 3.3, 0, .09, 1.1, .06);
    } else if (kind === 'speed') sign(o, kind, 0, 3.3, .07, 1.25, 1.55, .5); else { b.box(-.7, 0, 0, .1, 4.6, .08); b.box(.7, 0, 0, .1, 4.6, .08); sign(o, kind, 0, 3.7, .08, 2.3, 2.1, .5); }
  }
  function billboard(s, x, i, h = 9) {
    const o = onG(s, x, x > 0 ? .16 : -.16), b = C.far.frame(o).color(0x5b5f62); b.cyl(0, -1, 0, .55, .5, h + 1, 10); b.color(0x43474a).box(0, h - .3, -.1, 14.4, .35, 1.6, 1); b.color(0x3a3d40).box(0, h, 0, 14.8, 4.2, .7);
    for (let k = -3; k <= 3; k += 2) b.beam(k * 2, h, -.4, k * 2, h + 4.1, -.4, .08); b.box(0, h - .15, 1.1, 14.4, .08, .7, 1); b.color(0xfff4dc, 1, 0); for (const k of [-4.5, 0, 4.5]) b.box(k, h - .3, 1.8, .7, .16, .3);
    sign(o, 'b' + i % 8, 0, h + 2.05, .4, 14.4, 3.8, .75, false); loc(o, 0, h, 1.8, P); glowAt(P.x, P.y, P.z, 1.6, .7, .62, .45);
  }
  function car(b, x, z, yaw90, c) { const l = 4.5, w = 1.8, L = yaw90 ? l : w, D = yaw90 ? w : l; b.color(c).box(x, .28, z, L, .62, D); b.color(0x15181b).box(x + (yaw90 ? .15 : 0), .9, z + (yaw90 ? 0 : .15), yaw90 ? 2.5 : 1.55, .5, yaw90 ? 1.55 : 2.5); b.color(c, .9); b.q(x - (yaw90 ? .8 : .7), 1.41, z + (yaw90 ? .7 : .95), x + (yaw90 ? 1.1 : .7), 1.41, z + (yaw90 ? .7 : .95), x + (yaw90 ? 1.1 : .7), 1.41, z - (yaw90 ? .7 : .65), x - (yaw90 ? .8 : .7), 1.41, z - (yaw90 ? .7 : .65)); }
  const CARC = [0xe8e9ea, 0xc9ccce, 0x2a2d31, 0x16181b, 0x7c8084, 0x8d1f1c, 0x24406b, 0xd9d6cc, 0x4b4f54];
  function lot(s, x, w, d) { // parking lot: w along x, d along the road
    const o = onG(s, x), b = C.far.frame(o); b.color(0x6e6c68); b.q(-w / 2, .06, d / 2, w / 2, .06, d / 2, w / 2, .06, -d / 2, -w / 2, .06, -d / 2);
    for (let z = -d / 2 + 4; z < d / 2 - 3; z += 11) for (let k = -w / 2 + 2; k < w / 2 - 2; k += 2.9) if (R() < .55) car(b, k, z, 0, pick(CARC));
  }
  const rect = (w, d) => [-w / 2, d / 2, w / 2, d / 2, w / 2, -d / 2, -w / 2, -d / 2];
  function rounded(w, d, r, n = 5) { const p = []; for (const [cx, cz, a0] of [[w / 2 - r, d / 2 - r, Math.PI / 2], [w / 2 - r, -d / 2 + r, 0], [-w / 2 + r, -d / 2 + r, -Math.PI / 2], [-w / 2 + r, d / 2 - r, -Math.PI]]) for (let i = 0; i <= n; i++) { const a = a0 - i / n * Math.PI / 2; p.push(cx + Math.cos(a) * r, cz + Math.sin(a) * r); } return p; }
  const chamfer = (w, d, c) => [-w / 2 + c, d / 2, w / 2 - c, d / 2, w / 2, d / 2 - c, w / 2, -d / 2 + c, w / 2 - c, -d / 2, -w / 2 + c, -d / 2, -w / 2, -d / 2 + c, -w / 2, d / 2 - c];
  function roof(b, P, y, hex) { b.color(hex); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const n = P.length / 2; for (let i = 0; i < n; i++) { x0 = Math.min(x0, P[i * 2]); x1 = Math.max(x1, P[i * 2]); z0 = Math.min(z0, P[i * 2 + 1]); z1 = Math.max(z1, P[i * 2 + 1]); } if (n === 4) b.q(x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0); else for (let i = 1; i < n - 1; i += 2) { const j = Math.min(i + 1, n - 1), k = Math.min(i + 2, n - 1); b.q(P[0], y, P[1], P[i * 2], y, P[i * 2 + 1], P[j * 2], y, P[j * 2 + 1], P[k * 2], y, P[k * 2 + 1]); } }
  const WALL = [0xcfc3ae, 0xbfb29b, 0xd8d2c5, 0xa99a86, 0x9b6a52, 0xc4bfb6, 0xb9a489];
  function block(o, shape, y0, y1, style, fh, bw, wall) { const f = C.fac.frame(o); f.color(wall); f.e[0] = style + .02 + R() * .95; f.e[1] = y1; f.e[2] = fh; f.e[3] = bw; f.prism(shape, y0, y1); roof(C.far.frame(o), shape, y1 - .4, 0x8f8c86); }
  function tower(s, x, w, d, h, yaw = 0) {
    const o = onG(s, x, yaw), t = R(), wall = pick(WALL), fh = rnd(3.6, 4.1); let tw = w, td = d;
    const shape = R() < .3 ? rounded(w, d, Math.min(w, d) * rnd(.2, .42)) : R() < .35 ? chamfer(w, d, rnd(3, 6)) : rect(w, d);
    if (t < .42) { block(o, shape, -4, h, 0, fh, rnd(1.5, 2.1), 0x9aa1a6); if (R() < .6) { const c = C.far.frame(o).color(wall, .95); c.box(-w / 2 + 1, -2, 0, 2.6, h + 5, Math.min(d * .35, 9)); } }
    else if (t < .74) { block(o, shape, -4, h, 1, fh, rnd(6, 8.5), wall); if (R() < .5) block(o, rect(w * .3, d + 1.2), -4, h + 3, 0, fh, 1.6, 0x8d9499); }
    else block(o, rect(w, d), -4, h, 2, fh, rnd(2.8, 3.6), wall);
    if (h > 55 && R() < .6) { tw = w * .72; td = d * .72; const h2 = h * rnd(1.15, 1.4); block(o, rect(tw, td), h - .5, h2, t < .42 ? 0 : 1, fh, 2, wall); h = h2; }
    const c = C.far.frame(o).color(0x9c9a95); c.box(rnd(-.1, .1) * tw, h - .4, rnd(-.1, .1) * td, tw * .42, 4.2, td * .38); c.color(0x7f8284); for (let i = 0; i < 3; i++) c.box(rnd(-.36, .36) * tw, h - .4, rnd(-.36, .36) * td, 2.4, 1.9, 3);
    if (h > 60) { c.color(0xb9bcbd).cyl(0, h + 3, 0, .25, .08, 16, 5); loc(o, 0, h + 19, 0, P); glowAt(P.x, P.y, P.z, 2.2, 2.2, .12, .06); }
    if (R() < .55) { const f = C.fac.frame(o); f.color(wall); f.e[0] = 1.5; f.e[1] = 7; f.e[2] = 7; f.e[3] = 5; f.prism(rect(w + 9, d + 8), -4, 7); roof(C.far.frame(o), rect(w + 9, d + 8), 6.9, 0xa19d95); }
  }
  function deckPark(s, x, w, d, n) { const o = onG(s, x); block(o, rect(w, d), -.0, n * 3.2 + 1, 3, 3.2, 8.4, 0xc7bca8); const b = C.far.frame(o); b.color(0xb8ad99).box(w * .3, 0, d / 2 - 3, 6, n * 3.2 + 4.5, 5.5); for (let i = 0; i < 9; i++) { b.oy = o.y + n * 3.2 + .5; car(b, rnd(-.42, .42) * w, rnd(-.4, .4) * d, 0, pick(CARC)); } b.oy = o.y; }
  function warehouse(s, x, w, d, h) {
    const o = onG(s, x), wall = pick([0xd9d6cd, 0xc8ccd0, 0xb4bcc4, 0xcdbfa6, 0xe3e1db]); block(o, rect(w, d), -3, h, 4, 4, 9, wall);
    const b = C.far.frame(o); const face = x > 0 ? -1 : 1; b.color(pick([0x1f4d86, 0x9c2b22, 0x4b5257, 0x2f6b46])).box(0, h - 1.3, 0, w + .4, .8, d + .4); b.color(0xc9cbca); for (let i = 0; i < 4; i++) b.box(rnd(-.4, .4) * w, h, rnd(-.4, .4) * d, 2.6, 1.4, 2.2);
    for (let i = 0; i < 4; i++) { const z = -d / 2 + 8 + i * 9; if (z > d / 2 - 5) break; b.color(pick([0xeceae5, 0xd8dbdd, 0x2f5d9b])).box(face * (w / 2 + 7.5), 1.1, z, 12.5, 2.8, 2.6); b.color(0x202224).box(face * (w / 2 + 8), .4, z, 11, .7, 2); }
    const o2 = onG(s + d / 2 + .3 - d, x, 0); // name on the wall towards the rider
    if (R() < .7) sign(o2, 'shop' + (R() * 4 | 0), 0, h - 4, .7, 10, 3.6, .7, false);
  }
  function tank(s, x, r, h) { const o = onG(s, x), b = C.far.frame(o); b.color(0xe2e0d8).cyl(0, -1, 0, r, r, h + 1, 20, 2); b.color(0x9a9c9b); for (let i = 0; i < 9; i++) { const a = i / 9 * 5; b.beam(Math.cos(a) * (r + .3), h * i / 9, Math.sin(a) * (r + .3), Math.cos(a + .55) * (r + .3), h * (i + 1) / 9, Math.sin(a + .55) * (r + .3), .09); } b.cyl(0, h - .1, 0, r + .05, r + .05, .3, 20); }
  const PY = [[-9, 24], [9, 24], [-7, 29.5], [7, 29.5], [-5.5, 35], [5.5, 35]];
  function pylon(s, x) {
    const o = onG(s, x), b = C.far.frame(o).color(0x858a8d), lv = [[0, 4], [8, 3], [15, 2.1], [22, 1.3], [30, 1], [36, .7], [40, .1]];
    for (let i = 0; i < 6; i++) { const [y0, r0] = lv[i], [y1, r1] = lv[i + 1]; for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) { b.beam(sx * r0, y0, sz * r0, sx * r1, y1, sz * r1, .11); if (i < 5) { const nx = sz * 1, nz = -sx * 1; b.beam(sx * r0, y0, sz * r0, nx * r1, y1, nz * r1, .06); b.beam(nx * r0, y0, nz * r0, sx * r1, y1, sz * r1, .06); } } }
    for (const [w, y] of [[9, 24.6], [7, 30], [5.5, 35.5]]) { b.beam(-w, y, 0, w, y, 0, .12); b.beam(-w, y, 0, 0, y + 1.8, 0, .07); b.beam(w, y, 0, 0, y + 1.8, 0, .07); }
    loc(o, 0, 40, 0, P); glowAt(P.x, P.y, P.z, 1.8, 2, .1, .05);
  }
  function pylonWires(s0, s1, x) { const w = [], g0 = groundY(s0, x), g1 = groundY(s1, x); for (const [dx, y] of PY) { path.pos(s0, x + dx, g0 + y, P).sub(org); path.pos(s1, x + dx, g1 + y, Pq).sub(org); wire(P.x, P.y, P.z, Pq.x, Pq.y, Pq.z, 5, 14); } }
  const hasPylon = c => { const z = path.zone(c * CL + 1); if (path.area(c * CL + 1) !== z) return false; return z === 'industrial' || z === 'bridge' || (z === 'open' && (c % 5) < 3); };
  // wooden distribution poles along the right frontage, 40 m pitch
  const PX = 21; const poleOk = j => { const s = j * 40 + 12, z = path.zone(s); return s > 0 && z !== 'bridge' && path.area(s) === z && !cross(s, 94); };
  function woodPole(j) {
    const s = j * 40 + 12, o = onG(s, PX), b = C.near.frame(o); b.color(0x5a4634).cyl(0, -1, 0, .17, .11, 12.5, 6); b.box(0, 10.4, 0, 2.5, .13, .13); b.box(0, 9.3, 0, 1.8, .12, .12); if (j % 3 === 0) b.color(0x84888a).cyl(.4, 7.7, .1, .27, .27, .95, 8, 1);
    if (!poleOk(j + 1)) return; const g0 = groundY(s, PX), g1 = groundY(s + 40, PX); for (const [dx, y] of [[-1.15, 10.6], [0, 10.6], [1.15, 10.6], [-.8, 9.5], [.8, 9.5], [0, 7.6]]) { path.pos(s, PX + dx, g0 + y, P).sub(org); path.pos(s + 40, PX + dx, g1 + y, Pq).sub(org); wire(P.x, P.y, P.z, Pq.x, Pq.y, Pq.z, .75, 6); }
  }
  function house(s, x, yaw) {
    const o = onG(s, x, yaw), w = rnd(11, 17), d = rnd(9, 12), h = R() < .35 ? 5.6 : 3.1, wall = pick([0xd9cdb8, 0xc7b79c, 0xa4705a, 0xe5e0d6, 0x8d6a56]); const f = C.fac.frame(o); f.color(wall); f.e[0] = 5.02 + R() * .9; f.e[1] = h; f.e[2] = 2.9; f.e[3] = 3; f.prism(rect(w, d), -1, h);
    const b = C.far.frame(o).color(pick([0x5b534c, 0x6e6259, 0x4b4a4b, 0x7b5a47])), e = .6, t = h + d * .3; b.q(-w / 2 - e, h - .1, d / 2 + e, w / 2 + e, h - .1, d / 2 + e, w / 2 - 1.5, t, 0, -w / 2 + 1.5, t, 0); b.q(w / 2 + e, h - .1, -d / 2 - e, -w / 2 - e, h - .1, -d / 2 - e, -w / 2 + 1.5, t, 0, w / 2 - 1.5, t, 0); b.q(w / 2 + e, h - .1, d / 2 + e, w / 2 + e, h - .1, -d / 2 - e, w / 2 - 1.5, t, -.01, w / 2 - 1.5, t, .01); b.q(-w / 2 - e, h - .1, -d / 2 - e, -w / 2 - e, h - .1, d / 2 + e, -w / 2 + 1.5, t, .01, -w / 2 + 1.5, t, -.01);
  }
  function gasStation(s, x) {
    const o = onG(s, x), b = C.far.frame(o); b.color(0x9d9a92); b.q(-20, .07, 28, 24, .07, 28, 24, .07, -28, -20, .07, -28); b.color(0xf2f1ec).box(0, 5, 0, 13, 1.1, 26, 1); b.color(0xc8161d).box(0, 5.35, 0, 13.1, .4, 26.1); b.color(0xfff1d4, 1, .35); for (const z of [-9, -3, 3, 9]) b.box(0, 4.93, z, 1, .08, 1, 1);
    for (const z of [-9, 0, 9]) for (const k of [-3.2, 3.2]) { b.color(0xe4e3de).box(k, 0, z, .4, 5, .4); b.color(0xc8161d).box(k, .15, z + 1.4, .8, 1.9, .6); b.color(0x2a4fa0).box(k, 0, z + 2.6, .2, 1.1, .2); }
    for (let i = 0; i < 6; i++) car(b, pick([-5.6, 5.6, -1, 1]), -11 + i * 4.6, 0, pick(CARC)); block(at(s, x + 19, groundY(s, x)), rect(12, 24), 0, 5, 1, 5, 4, 0xd8d2c5);
    for (const z of [-7, 7]) { loc(o, 0, 4.8, z, P); glowAt(P.x, P.y, P.z, 4, .9, .8, .6); }
    const p = onG(s - 26, x - 11), c = C.near.frame(p); c.color(0xd8dadb); c.box(-1.4, 0, 0, .4, 9, .4); c.box(1.4, 0, 0, .4, 9, .4); sign(p, 'gas', 0, 10.4, .3, 5.6, 5.6, .8, true);
  }
  function mast(s, x) { const o = onG(s, x), b = C.far.frame(o); for (let i = 0; i < 9; i++) { b.color(i & 1 ? 0xe6e4df : 0xb23324); const y = i * 5, r0 = 1.1 - i * .09, r1 = 1.01 - i * .09; for (let k = 0; k < 3; k++) { const a = k * 2.094, a2 = a + 2.094; b.beam(Math.cos(a) * r0, y, Math.sin(a) * r0, Math.cos(a) * r1, y + 5, Math.sin(a) * r1, .07); b.beam(Math.cos(a) * r0, y, Math.sin(a) * r0, Math.cos(a2) * r1, y + 5, Math.sin(a2) * r1, .04); } } b.color(0xe8e8e6); for (let k = 0; k < 6; k++) { const a = k * 1.047; b.box(Math.cos(a) * 1.3, 40, Math.sin(a) * 1.3, .35, 2.2, .35, 1); } loc(o, 0, 45.4, 0, P); glowAt(P.x, P.y, P.z, 2.2, 2.4, .12, .06); }

  /* ---- the corridor: office parks, hotels, strip malls, box stores, car lots ----
     modelled in a frame turned to the road: local +z = towards the road, local x = along it */
  const turn = (s, x, sd) => onG(s, x, sd > 0 ? -Math.PI / 2 : Math.PI / 2);
  const shift = (P, dx, dz) => { for (let i = 0; i < P.length; i += 2) { P[i] += dx; P[i + 1] += dz; } return P; };
  const PRE = [0xdccfb6, 0xe4dccb, 0xcdbb9c, 0xd9d3c6, 0xc9b291, 0xb98f6f], STUC = [0xeee9dd, 0xf1efe9, 0xe3d6bd, 0xd9c6a4, 0xe9e2d2];
  function plant(b, L, D, h, z = 0) { // roof: plant screen, stair head, air handlers, pipes
    const sw = L * rnd(.3, .5), sx = rnd(-.15, .15) * L; b.color(pick([0xb8b4aa, 0x8c9092, 0xcfc8b8])); b.box(sx, h - .4, z - D * .05, sw, 4, D * .42); b.color(0x6e7274); for (let k = 0; k < 3; k++) b.box(sx, h + .5 + k * 1.0, z - D * .05, sw + .12, .2, D * .42 + .12);
    b.color(0xa9adae); for (let i = 0; i < 4; i++) b.box(rnd(-.42, .42) * L, h - .4, z + rnd(-.36, .36) * D, rnd(1.8, 3.4), rnd(1.4, 2.2), rnd(1.8, 2.8)); if (R() < .5) b.color(0xc9cccd).cyl(rnd(-.3, .3) * L, h, z, .08, .05, rnd(5, 9), 5);
  }
  const RN = [0, 1, 2, 3, 4, 6]; // company names
  function names(o, s, x, sd, L, D, y, n, w = 10.5) { // on the road side and on the end wall the rider sees first
    const h = w * .305; sign(o, n, rnd(-.2, .2) * L, y, D / 2 + .34, w, h, .85, false); const e = onG(s - L / 2 - .34, x); e.y = o.y; sign(e, n, -sd * Math.max(0, D / 2 - w / 2 - 1.5), y, 0, Math.min(w, D - 1), Math.min(w, D - 1) * .305, .85, false);
  }
  function office(s, x, L, D, fl, sd, full = true) {
    const fh = rnd(3.7, 4.05), h = fl * fh + .8, t = R(), o = { ...turn(s, x, sd) }, b = C.far; let top = h;
    if (t < .52) { // dark glass box: sharp, rounded towards the road, or notched
      const q = R(), shape = q < .3 ? rounded(L, D, D * rnd(.28, .46)) : q < .5 ? chamfer(L, D, rnd(3, 5.5)) : rect(L, D), bw = rnd(1.5, 1.9); block(o, shape, -4, h, 0, fh, bw, pick([0x74848a, 0x5e6d74, 0x8d989b]));
      if (R() < .55) { top = h + fh * (1 + (R() * 3 | 0)); block(o, shift(rect(L * rnd(.34, .5), D * .8), L * rnd(-.2, .2), -D * .02), h - .5, top, 0, fh, bw, 0x6b7a80); }
      if (R() < .6) { const cx = (R() < .5 ? -1 : 1) * L * rnd(.3, .42); b.frame(o).color(pick(PRE), 1).box(cx, -3, D * .06, L * rnd(.12, .2), Math.max(h, top) + 5.4, D * .96); } // stone core
      b.frame(o); if (full && q >= .5) { b.color(0x8d999d); for (let k = 1; k <= fl; k++) b.box(0, k * fh - .07, 0, L + .34, .14, D + .34); }
    } else { // precast: dark ribbons or punched bays between real ledges and piers
      const ribbon = t < .82, wall = pick(PRE); block(o, rect(L, D), -4, h, ribbon ? 1 : 2, fh, ribbon ? 7.2 : 3.2, wall); b.frame(o).color(wall, 1.05);
      if (full) { for (let k = 1; k <= fl; k++) b.box(0, k * fh - (ribbon ? .35 : .16), 0, L + .7, ribbon ? .5 : .22, D + .7); const n = Math.max(2, Math.round(L / (ribbon ? 14.4 : 6.4))); b.color(wall, .97); for (let k = 0; k <= n; k++) b.box(-L / 2 + k * L / n, 0, 0, ribbon ? 1.2 : .6, h + .3, D + .95); }
      if (R() < .65) { const gw = L * rnd(.2, .34); top = h + 3.4; block(o, shift(R() < .5 ? rounded(gw, D + 3.4, Math.min(gw, D) * .3) : rect(gw, D + 3.4), L * rnd(-.24, .24), 0), -4, top, 0, fh, 1.6, 0x66757b); } // glass entrance bay
    }
    b.frame(o); plant(b, L, D, h);
    if (full) { // lobby canopy, steps, planters, path lights
      const px = L * rnd(-.15, .15); b.color(0xe6e1d6).box(px, 3.7, D / 2 + 3.2, 13, .5, 6.4, 1); b.color(0x9a9c9b); for (const k of [-5.6, 5.6]) b.box(px + k, 0, D / 2 + 5.8, .45, 3.7, .45); b.color(0xffe9c4, 1, .35).box(px, 3.62, D / 2 + 3, 9, .08, 2.4, 1); b.color(0xbdb4a4).box(0, -.6, 0, L + 9, .75, D + 12); b.color(0x3f5a2c); for (let k = -2; k <= 2; k++) if (k) b.box(k * L * .2, 0, D / 2 + 3.6, L * .14, .95, 1.5);
      loc(o, px, 3.4, D / 2 + 4, P); glowAt(P.x, P.y, P.z, 1.8, .9, .7, .42);
    }
    if (R() < .7) names(o, s, x, sd, L, D, h - 2.2, 'n' + pick(RN), Math.min(12, D * .8)); return h;
  }
  function hotel(s, x, L, D, fl, sd) { // long slab, one window per room, blank end walls carrying the name
    const fh = 3.05, h = fl * fh + 1.2, wall = pick([0xe2d6be, 0xd7c3a2, 0xcf9f7c]), o = { ...turn(s, x, sd) }, b = C.far; block(o, rect(L, D), -4, h, 2, fh, 3.7, wall); b.frame(o);
    b.color(wall, 1.1); const n = Math.round(L / 7.4); for (let k = 0; k <= n; k++) b.box(-L / 2 + k * L / n, 0, 0, .55, h + .1, D + .9); for (const y of [fh * 1.06, h - 1.2]) b.box(0, y, 0, L + 1.1, .5, D + 1.1); b.color(wall, .9); for (const e of [-1, 1]) { b.color(wall, .9).box(e * L / 2, -2, 0, .5, h + 2, D + .2); b.color(wall, 1.12); for (let k = 1; k < fl; k++) b.box(e * (L / 2 + .16), k * fh - .1, 0, .3, .22, D + .3); b.color(wall, .72).box(e * (L / 2 + .2), 0, -D * .17, .34, h + .4, 4.4); block(o, shift(rect(.5, 3), e * (L / 2 + .3), -D * .17), 0, h - 1.4, 0, fh, 1.5, 0x5e6d74); b.frame(o); }
    b.color(0x7c2229).box(L * .22, h - 1, 0, L * .24, 4.2, D + 1.2); plant(b, L * .8, D, h); b.color(0xe9e4d8).box(0, 3.9, D / 2 + 5, 15, .7, 10, 1); b.color(0xcbb890); for (const k of [-6.5, 6.5]) b.box(k, 0, D / 2 + 9, .9, 3.9, .9); b.color(0xffe9c4, 1, .3).box(0, 3.8, D / 2 + 5, 11, .1, 6, 1);
    loc(o, 0, 3.5, D / 2 + 6, P); glowAt(P.x, P.y, P.z, 2.2, 1.1, .8, .45); names(o, s, x, sd, L, D, h - 2.8, 'n5', Math.min(12, D * .92));
  }
  function poleSign(s, x, cell, h, w = 6.4) { if (ramp(s, x, 5) || cross(s, 20)) return; const o = { ...onG(s, x, x > 0 ? .12 : -.12) }, b = C.near.frame(o), a = cell[0] === 'n' ? .305 : .375, H = w * a; b.color(0xa4a8aa).cyl(0, -1, 0, .3, .22, h + 1, 8); b.color(0x36393c).box(0, h, 0, w + .5, H + .5, .7, 1); sign(o, cell, 0, h + .25 + H / 2, .37, w, H, .85, false); if (R() < .6) { const c = 'n' + (8 + (R() * 8 | 0)); b.color(0x36393c).box(0, h - 1.9, 0, w * .72, 1.7, .5, 1); sign(o, c, 0, h - 1.05, .27, w * .66, w * .2, .85, false); } loc(o, 0, h, .8, P); glowAt(P.x, P.y, P.z, 1.5, .5, .42, .3); }
  function lotLamp(s, x, h = 9) { if (ramp(s, x, 2)) return; const o = onG(s, x), b = C.near.frame(o).color(0x7d8285); b.cyl(0, 0, 0, .16, .09, h, 6); b.box(0, h, 0, 2.6, .1, .12); b.color(0xffe6bd, 1, 0); for (const k of [-1.2, 1.2]) b.box(k, h - .12, 0, .55, .12, .4, 1); loc(o, 0, h, 0, P); glowAt(P.x, P.y, P.z, 1.5, 1.2, .95, .62); }
  function truck(b, x, z, along, c = 0xf0f0ec) { const B = (cx, cy, cz, l, h, w) => along ? b.box(cx, cy, cz, l, h, w) : b.box(cx, cy, cz, w, h, l), Q = d => along ? [x + d, z] : [x, z + d]; let q = Q(0); b.color(c); B(q[0], 1.15, q[1], 11.5, 2.9, 2.55); b.color(0x1b1d1f); B(q[0], .35, q[1], 10.4, .7, 2.1); q = Q(-7.6); b.color(pick([0xf0f0ec, 0x9c2020, 0x274a86])); B(q[0], .6, q[1], 2.6, 2.4, 2.4); b.color(0x14171a); q = Q(-8.6); B(q[0], 1.9, q[1], .75, .9, 2.1); }
  function stripMall(s, x, L, D, sd) { // x = centre
    const H = 6.4, wall = pick(STUC), o = { ...turn(s, x, sd) }, f = C.fac.frame(o), b = C.far; f.color(wall); f.e[0] = 1.02 + R() * .95; f.e[1] = H; f.e[2] = H; f.e[3] = 5; f.prism(rect(L, D), -3, H); roof(b.frame(o), rect(L, D), H - .5, 0xbdb8ad);
    const acc = pick([0x8c4a2c, 0x2f5a4a, 0x35507a, 0x9b2d24, 0x6d675c]), n = Math.max(3, Math.round(L / 11)), uw = L / n; b.color(acc).box(0, 3.85, D / 2 + 1.5, L, .32, 3, 1); b.color(wall, 1.04).box(0, 4.15, D / 2 + 1.4, L + .3, .75, 2.9);
    b.color(wall, .95); for (let k = 0; k <= n; k++) b.box(-L / 2 + k * uw, 0, D / 2 + 2.7, .7, 3.9, .7); const off = R() * 8 | 0;
    for (let k = 0; k < n; k++) { const cx = -L / 2 + (k + .5) * uw, tall = (k + off) % 3 === 0; b.color(tall ? pick([wall, acc]) : wall, tall ? 1.06 : 1); const top = tall ? 3.3 : 1.35; b.box(cx, H - 1.7, D / 2 + .5, uw * .84, top + 1.4, 1.5); if (tall) b.color(wall, 1.12).box(cx, H + top - .35, D / 2 + .5, uw * .84 + .6, .4, 2.1); const w = Math.min(uw * .74, 8.4); sign(o, 'n' + (8 + (k * 3 + off) % 8), cx, H - .35 + (tall ? .9 : 0), D / 2 + 1.29, w, w * .305, .9, false); }
    b.color(0xa9adae); for (let i = 0; i < 5; i++) b.box(rnd(-.45, .45) * L, H - .5, rnd(-.4, .2) * D, 2.2, 1.5, 1.9); for (const k of [-.3, .3]) { loc(o, k * L, 3.7, D / 2 + 2, P); glowAt(P.x, P.y, P.z, 1.5, 1.0, .78, .48); }
  }
  function boxStore(s, x, L, D, sd) {
    const H = rnd(8.5, 10.5), wall = pick([0xf3f1ea, 0xeae4d6, 0xe8e9e8, 0xdccaa8]), i = R() * 4 | 0, br = [0xc42a1d, 0x1c3f77, 0x1d5d39, 0xa51e22][i], o = { ...turn(s, x, sd) }, b = C.far.frame(o); b.color(wall).box(0, -3, 0, L, H + 3, D); b.color(wall, .8).box(0, H - .7, 0, L + .3, .25, D + .3); b.color(wall, 1.12).box(0, H - .05, 0, L + .5, .4, D + .5); b.color(0xb7b3a9); b.q(-L / 2, H + .36, D / 2, L / 2, H + .36, D / 2, L / 2, H + .36, -D / 2, -L / 2, H + .36, -D / 2);
    b.color(wall, .86).box(0, -1, 0, L + .24, 2.1, D + .24); b.color(wall, .93); for (let k = 0; k < 6; k++) b.box(-L / 2 + (k + .5) * L / 6, 0, 0, .7, H - .2, D + .4); b.color(br).box(0, H - 2.5, 0, L + .3, .55, D + .3);
    const cx = L * rnd(-.16, .16), W = Math.min(20, L * .42); b.color(br).box(cx, -1, D / 2 + 1.2, W, H + 3.4, 3); b.color(wall, 1.1).box(cx, H + 2.3, D / 2 + 1.2, W + .7, .5, 3.6); const f = C.fac.frame(o); f.color(0x9aa1a6); f.e[0] = 1.2; f.e[1] = 5; f.e[2] = 5; f.e[3] = 3; f.prism(shift(rect(W * .72, 1), cx, D / 2 + 2.6), -1, 5); b.color(0xe9e6de).box(cx, 4.6, D / 2 + 4.6, W * .86, .5, 4, 1);
    const w = W * .8; sign(o, 'shop' + i, cx, H - .4, D / 2 + 2.75, w, w * .34, .9, false); b.color(0xa9adae); for (let k = 0; k < 7; k++) b.box(rnd(-.42, .42) * L, H, rnd(-.4, .3) * D, 2.6, 1.7, 2.2); for (let k = 0; k < 2; k++) truck(b, -sd * (L / 2 + 2.4 + k * 3.4), -D * .12, false);
    loc(o, cx, 4.4, D / 2 + 4, P); glowAt(P.x, P.y, P.z, 2.4, 1.1, .9, .62);
  }
  function dealer(s, x, L, sd, front) { // front = |x| where the car rows start
    const o = { ...turn(s, x, sd) }, D = 16, b = C.far, f = C.fac.frame(o); f.color(0xc9ced0); f.e[0] = .3 + R() * .6; f.e[1] = 7; f.e[2] = 7; f.e[3] = 3.2; f.prism(rect(L * .6, D), -3, 7); roof(b.frame(o), rect(L * .6, D), 6.6, 0xc9c6be); b.color(0xf1f1ee).box(0, 5.9, 1.4, L * .64, 1.7, D + 2.6, 1); b.color(0xb3161c).box(0, 6.1, 1.5, L * .64 + .1, .35, D + 2.7); sign(o, 'n7', 0, 8.7, D / 2 + 1.6, 9.6, 2.9, .9); b.color(0xe9e7e1).box(L * .42, -1, -1, L * .22, 6.4, D);
    const w = Math.abs(x) - D / 2 - front - 2, mid = sd * (front + w / 2), g = { ...onG(s, mid) }; b.frame(g).color(0x8b8780); b.q(-w / 2, .06, L / 2, w / 2, .06, L / 2, w / 2, .06, -L / 2, -w / 2, .06, -L / 2); for (let r = 0; r * 6.4 < w - 3; r++) for (let z = -L / 2 + 1.6; z < L / 2 - 1; z += 2.7) if (R() < .93) car(b, -w / 2 + 3 + r * 6.4, z, 1, pick(CARC));
    if (!ramp(s, sd * (front + 1), 3)) for (let k = 0; k < 4; k++) { const z = -L / 2 + (k + .5) * L / 4, c = pick([0xc8161d, 0x1d4fa0, 0xf2c21a]); b.color(0xc9cccd).box(-sd * (w / 2 - .6), 0, z, .12, 8, .12); b.color(c).box(-sd * (w / 2 - .6), 5.2, z + .5, .06, 2.7, .9); }
  }
  function fence(s0, s1, x, wood) { const b = C.far; for (let s = s0; s < s1 - 1; s += 8) { const o = onG(s + 4, x); b.frame(o); if (wood) { b.color(pick([0x8d6a48, 0x7c5c40, 0x96755a])).box(0, -.6, 0, .1, 2.5, 8); b.color(0x5f4630).box(0, 1.5, 0, .2, .12, 8); } else { b.color(0x8f9496); for (const z of [-3.9, 0]) b.box(0, -.5, z, .07, 2.5, .07); b.box(0, 1.95, 0, .05, .05, 8); b.box(0, 1.1, 0, .03, .03, 8); b.box(0, .2, 0, .03, .03, 8); } } }
  const oak = (s, x, h) => tree(s, x, h, .04, undefined, 1.28);
  const oaks = (s, d, x0, x1, n, h0 = 5.5, h1 = 9) => { if (zn === 'trench') { n = Math.ceil(n * .45); h0 *= .6; h1 *= .62; } for (let i = 0; i < n; i++) oak(s + ((i + R()) / n - .5) * d, rnd(x0, x1), rnd(h0, h1)); }; // over a deck the fronts are only seen above the wall: low planting

  // one side of the road, cut into plots. mix = [kind, weight, ...]
  const NEED = { office: 34, hotel: 40, retail: 36, box: 46, dealer: 34, gas: 54, shed: 36, tanks: 40, homes: 40, green: 8 }, SPAN = { office: [38, 58], hotel: [44, 60], retail: [40, 66], box: [52, 74], dealer: [38, 56], gas: [56, 58], shed: [40, 62], tanks: [40, 50], homes: [48, 70], green: [14, 30] };
  function plots(sd, mix, tall = 1) {
    let sum = 0; for (let i = 1; i < mix.length; i += 2) sum += mix[i]; const X = v => sd > 0 ? v : -v - 17, E = S0 + CL - 2; let s = S0 + rnd(1, 7), last = '';
    while (E - s > 9) {
      let q = R() * sum, i = 0; while (i < mix.length - 2 && (q -= mix[i + 1]) > 0) i += 2; let k = mix[i]; if (k === last && k !== 'office') k = mix[0]; let d = rnd(SPAN[k][0], SPAN[k][1]), hit;
      for (const c of FX) if (s < c + 18 && s + d > c - 18) hit = c; if (hit !== undefined) { if (hit - 18 - s < 10) { s = hit + 18; continue; } d = hit - 18 - s; } d = Math.min(d, E - s);
      if (k === 'gas' && sd > 0 && ramp(s + d / 2, 35, 40)) k = 'retail'; if (d < NEED[k]) { k = d > 40 ? 'retail' : d > 35 ? 'office' : 'green'; } const m = s + d / 2; last = k;
      if (k === 'office') { const D = rnd(19, 25), L = Math.min(d - 5, 52), x = (zn === 'trench' ? 38 : 50) + D / 2 + rnd(0, 9), deck = R() < .42; office(m, X(x), L, D, Math.max(4, Math.round((4 + R() * R() * 9.5) * tall)), sd); if (deck) deckPark(m, X(x + D / 2 + 22), 28, d - 6, 3 + (R() * 3 | 0)); else lot(m, X(x + D / 2 + 14), 22, d); oaks(m, d, X(26), X(34), Math.round(d / 6), 4.5, 7.5); oaks(m, d, X(35), X(44), Math.round(d / 7), 6, 9); lotLamp(m - d * .3, X(42)); }
      else if (k === 'hotel') { hotel(m, X(zn === 'trench' ? 50 : 59), Math.min(d - 4, 56), 17, Math.max(4, 5 + (R() * 5 | 0)), sd); lot(m, X(37), 14, d); oaks(m, d, X(26), X(28.5), Math.round(d / 7), 4.5, 7); lotLamp(m, X(43.5)); }
      else if (k === 'retail') { stripMall(m, X(57), d - 5, 18, sd); lot(m, X(37), 20, d); poleSign(m - d * .36, X(26.5), 'n' + (8 + (R() * 8 | 0)), rnd(8, 12)); lotLamp(m + d * .2, X(37)); oaks(m + d * .3, d * .3, X(26), X(28), 3, 4.5, 6); oaks(m, d, X(72), X(84), 7, 7, 11); if (R() < .6) office(m, X(100), Math.min(44, d), 22, 5 + (R() * 7 | 0), sd, false); }
      else if (k === 'box') { boxStore(m, X(70), d - 8, 34, sd); lot(m, X(39), 24, d); poleSign(m - d * .4, X(26.5), 'shop' + (R() * 4 | 0), rnd(10, 14), 7); lotLamp(m - d * .2, X(39)); lotLamp(m + d * .25, X(39)); oaks(m, d * .8, X(25.5), X(27), 4, 4.5, 6); oaks(m, d, X(92), X(100), 6, 7, 11); }
      else if (k === 'dealer') { dealer(m, X(62), d - 3, sd, Math.abs(X(26))); lotLamp(m - d * .3, X(40), 10); lotLamp(m + d * .3, X(40), 10); poleSign(m - d * .44, X(25.6), 'n7', 11, 7); oaks(m, d, X(76), X(86), 5); }
      else if (k === 'gas') { gasStation(m, X(46)); oaks(m, d, X(74), X(84), 6); }
      else if (k === 'shed') { const low = ramp(m, X(33), 30); warehouse(m, X(low ? 82 : 66), rnd(30, 40), d - 3, rnd(9, 13)); const b = C.far.frame(onG(m, X(38))); for (let j = 0; j < 4; j++) if (R() < .8 && !low) truck(b, rnd(-3, 3), -d / 2 + 7 + j * (d - 12) / 4, true); fence(m - d / 2, m + d / 2, X(27), false); for (let j = 0; j < 5; j++) bush(m + (R() - .5) * d, X(rnd(25, 28)), rnd(1.6, 2.8)); }
      else if (k === 'tanks') { for (let j = 0; j < 2; j++) tank(m - d / 4 + j * d / 2, X(rnd(52, 58)), rnd(7, 9), rnd(10, 15)); fence(m - d / 2, m + d / 2, X(28), false); oaks(m, d, X(30), X(36), 3, 4, 6); }
      else if (k === 'homes') { for (let j = 0; j < 3; j++) { house(m + (j - 1) * d / 3, X(rnd(50, 56)), 1.57); house(m + (j - 1) * d / 3 + 6, X(rnd(80, 90)), rnd(-.2, .2)); } fence(m - d / 2, m + d / 2, X(32), true); oaks(m, d, X(34), X(46), 6, 5.5, 9); }
      else { oaks(m, d, X(27), X(60), Math.round(d / 3.2), 5.5, 9.5); fence(m - d / 2, m + d / 2, X(26), R() < .5); }
      s += d + rnd(3, 9);
    }
  }
  function backRow(n, x0, x1, tallP) { for (const sd of [1, -1]) for (let i = 0; i < n; i++) { const s = S0 + (i + .5) * CL / n + rnd(-9, 9), x = sd > 0 ? rnd(x0, x1) : -rnd(x0, x1) - 17; if (R() < tallP) tower(s, x + sd * 35, rnd(26, 34), rnd(26, 34), rnd(48, 80), rnd(-.3, .3)); else if (R() < .75) office(s, x, rnd(32, 50), rnd(20, 26), 4 + (R() * 9 | 0), sd, false); else boxStore(s, x, 48, 34, sd); } }

  function overpass(s, i) {
    const con = 0xb9ad98, W = 15, x0 = -64, x1 = 46, len = x1 - x0, cx = (x0 + x1) / 2, yb = 6.45, o = at(s, 0), b = C.near.frame(o);
    // girders: own little facets so the soffit reads as beams in shadow
    for (let k = 0; k < 7; k++) { const z = -6.3 + k * 2.1, out = k === 0 || k === 6; b.color(con, out ? .92 : .4); const a = z - .28, c = z + .28; b.q(x0, yb, c, x1, yb, c, x1, yb + 1.25, c, x0, yb + 1.25, c); b.q(x1, yb, a, x0, yb, a, x0, yb + 1.25, a, x1, yb + 1.25, a); b.color(con, .34); b.q(x0, yb, a, x1, yb, a, x1, yb, c, x0, yb, c); }
    b.color(con, .24); b.q(x0, yb + 1.25, -W / 2, x1, yb + 1.25, -W / 2, x1, yb + 1.25, W / 2, x0, yb + 1.25, W / 2);
    b.color(con, 1.04); for (const sg of [-1, 1]) { b.box(cx, yb + 1.25, sg * (W / 2 - .02), len, .42, .3); b.color(con, 1.12).box(cx, yb + 1.67, sg * (W / 2 - .12), len, .86, .26); b.color(0x8f9496); b.beam(x0, yb + 3, sg * (W / 2 - .12), x1, yb + 3, sg * (W / 2 - .12), .05); b.beam(x0, yb + 2.76, sg * (W / 2 - .12), x1, yb + 2.76, sg * (W / 2 - .12), .035); for (let x = x0; x <= x1; x += 2.75) b.box(x, yb + 2.5, sg * (W / 2 - .12), .08, .52, .08); b.color(con, 1.04); }
    b.color(0x77746d); b.q(x0, yb + 1.68, W / 2 - .3, x1, yb + 1.68, W / 2 - .3, x1, yb + 1.68, -W / 2 + .3, x0, yb + 1.68, -W / 2 + .3);
    for (const x of [MEDIAN, RSIDE + .5, LSIDE - .2]) { b.color(con, .78).box(x, yb - .95, 0, 1.15, .95, W - 1.4, 1); for (const z of [-5, 0, 5]) { b.color(con, z > 0 ? .95 : .7).cyl(x, -.2, z, .41, .41, yb - .7, 12); } }
    for (const [x, d] of [[RSIDE + 5.5, 7], [LSIDE - 6, 7]]) { b.color(con, .72).box(x, -9, 0, d, yb + 9.6, W - .5); }
    // soffit lamps
    for (const [x, z] of [[-6.2, -3.2], [-6.2, 3.2], [2.5, -3.2], [2.5, 3.2], [9.6, 0], [-20, 0]]) { b.color(0x55585a).box(x, yb - .02, z, .5, .16, .85, 1); b.color(0xffbd72, 1, .25); b.q(x - .18, yb - .04, z - .35, x + .18, yb - .04, z - .35, x + .18, yb - .04, z + .35, x - .18, yb - .04, z + .35); loc(o, x, yb - .1, z, P); glowAt(P.x, P.y, P.z, .8, .55, .32, .13, 2); }
    pool(s, -1, 11, .05, .03, .012, true);
    sign(o, 'st' + i % 3, 6.4, yb + 1.95, W / 2 + .12, 4.6, 1.5, .5, false); sign(o, 'clear', -1.85, yb + .66, W / 2 - .85, 2.6, .9, .5, false);
    // traffic stopped on the bridge
    b.oy = o.y + yb + 1.4; for (const [x, z] of [[-24, 3], [-6, -3], [9, 3], [17, 3], [-37, -3]]) if (R() < .7) car(b, x, z, 1, pick(CARC)); b.oy = o.y;
    // street lights on the bridge
    for (const x of [-22, 18]) { b.color(0x8d9193).cyl(x, yb + 1.7, -W / 2 + .4, .09, .06, 7.5, 6); b.beam(x, yb + 9.1, -W / 2 + .4, x, yb + 9.4, -W / 2 + 2.6, .05); b.color(0xffe2ae, 1, 0).box(x, yb + 9.3, -W / 2 + 2.8, .3, .1, .8, 1); loc(o, x, yb + 9.2, -W / 2 + 2.8, P); glowAt(P.x, P.y, P.z, 1.3, 1.3, .9, .5); }
  }
  // parallel arched viaduct to the right of the bridge zone
  function viaduct(s0) {
    const con = 0xc2b7a2, VX = 44, W = 9, SP = 20, n = CL / SP, b = C.far, pt = (s, x, y, o) => path.pos(s, x, y, o).sub(org), top = -2.6; O.x = O.y = O.z = 0; O.cs = 1; O.sn = 0;
    for (let i = 0; i < n; i++) {
      const s = s0 + i * SP, g = groundY(s, VX), h = top - 1.1 - g; // arch springs near the ground
      const face = (x, dir) => { let px = 0; const K = 14; for (let k = 0; k < K; k++) { const f = t => { const u = Math.min(1, Math.max(0, (t - .1) / .8)); return (t < .1 || t > .9) ? g - 1 : g + h * (.28 + .66 * Math.sqrt(Math.max(0, 1 - (u * 2 - 1) ** 2))); }; const T = i => i === 0 ? 0 : i === K ? 1 : .5 - .3999 * Math.cos((i - 1) / (K - 2) * Math.PI), t0 = T(k), t1 = T(k + 1), solid = k === 0 || k === K - 1, y0 = solid ? g - 1 : f(t0), y1 = solid ? g - 1 : f(t1);
          b.frame(O).color(con, dir ? 1.05 : .9); const a = pt(s + t0 * SP, x, 0, P), c = pt(s + t1 * SP, x, 0, Pq); if (!dir) b.q(c.x, c.y + y1, c.z, a.x, a.y + y0, a.z, a.x, a.y + top, a.z, c.x, c.y + top, c.z); else b.q(a.x, a.y + y0, a.z, c.x, c.y + y1, c.z, c.x, c.y + top, c.z, a.x, a.y + top, a.z);
          if (!dir) { const ax = a.x, ay = a.y, az = a.z, cx = c.x, cy = c.y, cz = c.z; pt(s + t0 * SP, x + W, 0, P); pt(s + t1 * SP, x + W, 0, Pq); if (!solid) { b.color(con, .42); b.q(ax, ay + y0, az, cx, cy + y1, cz, Pq.x, Pq.y + y1, Pq.z, P.x, P.y + y0, P.z); } } } };
      face(VX, false); face(VX + W, true);
      // pier sides, deck and balustrade
      for (const t of [.1, .9]) { b.color(con, .6); pt(s + t * SP, VX, 0, P); pt(s + t * SP, VX + W, 0, Pq); if (t < .5) b.q(Pq.x, Pq.y + g - 1, Pq.z, P.x, P.y + g - 1, P.z, P.x, P.y + g + h * .3, P.z, Pq.x, Pq.y + g + h * .3, Pq.z); else b.q(P.x, P.y + g - 1, P.z, Pq.x, Pq.y + g - 1, Pq.z, Pq.x, Pq.y + g + h * .3, Pq.z, P.x, P.y + g + h * .3, P.z); }
      const strip = (xa, xb, y, c, k, th) => { const a = pt(s, xa, y, new THREE.Vector3()), a2 = pt(s, xb, y, new THREE.Vector3()), c1 = pt(s + SP, xa, y, P), c2 = pt(s + SP, xb, y, Pq); b.color(c, k); b.q(a.x, a.y, a.z, a2.x, a2.y, a2.z, c2.x, c2.y, c2.z, c1.x, c1.y, c1.z); if (th) { b.color(c, k * .95); b.q(c1.x, c1.y - th, c1.z, a.x, a.y - th, a.z, a.x, a.y, a.z, c1.x, c1.y, c1.z); b.color(c, k * .8); b.q(a2.x, a2.y - th, a2.z, c2.x, c2.y - th, c2.z, c2.x, c2.y, c2.z, a2.x, a2.y, a2.z); } };
      strip(VX - .35, VX + W + .35, top + .25, 0x8d877c, 1, .5); for (const x of [VX - .2, VX + W - .1]) { strip(x, x + .3, top + 1.25, con, 1.12, .26); for (let k = 0; k < 12; k++) { b.frame(at(s + (k + .5) * SP / 12, x + .15, top + .25)).color(con, k === 0 ? 1.1 : .98).box(0, 0, 0, .24, .8, k === 0 ? 1.1 : .42); } b.frame({ x: 0, y: 0, z: 0, cs: 1, sn: 0 }); O.x = O.y = O.z = 0; O.cs = 1; O.sn = 0; }
      if (i % 2 === 0) { const o = at(s + 10, VX + .2, top + .3); b.frame(o).color(0x5c6062).cyl(0, 0, 0, .1, .07, 6.5, 6); b.color(0xffe2ae, 1, 0).box(0, 6.5, 0, .45, .55, .45); loc(o, 0, 6.8, 0, P); glowAt(P.x, P.y, P.z, 1.0, 1.0, .7, .38); O.x = O.y = O.z = 0; O.cs = 1; O.sn = 0; }
    }
    for (let i = 0; i < 3; i++) { const o = at(s0 + rnd(0, 160), VX + pick([2.6, 6.2]), top + .28); car(C.far.frame(o), 0, 0, 0, pick(CARC)); }
  }

  
  function build(ch, c) {
    buildIt(ch, c);
  }
  function buildIt(ch, c) {
    C = ch; ch.c = c; S0 = c * CL; R = rng(c * 7919 + 11); path.pos(S0, 0, 0, org); ch.g.position.copy(org); nT = nW = 0; ch.glowN = 0; FX = path.flyovers ? path.flyovers(Math.max(0, S0 - 330), S0 + CL + 360) : FX; zn = path.zone(S0 + CL / 2); ar = path.area(S0 + CL / 2); own = ar !== zn; // own: metro, market, downtown, cable bring their own roadside (avenue.js, skyway.js)
    ch.near.clear(); ch.far.clear(); ch.fac.clear(); ch.sig.clear(); const gated = (a, b) => a >= S0 && a < S0 + CL;
    /* roadside furniture, all zones */
    for (let i = 0; i < 3; i++) { const s = S0 + 27 + i * CL / 3; if (nearOver(s, 13)) continue; if (ar === 'metro') { lamp(s, 12.1, false, 10.5); lamp(s + 26, -30.6, false, 10.5); continue; } lamp(s, MEDIAN, true, 12.5); if (zn === 'bridge' && i !== 1) lamp(s + 24, 12.1, false, 11); }
    for (let i = Math.floor(S0 / 560) - 1; i <= S0 / 560 + 1; i++) { if (i < 0) continue; let s = 330 + i * 560 + (rng(i + 40)() * 120 | 0); const veil = () => path.flyovers && path.flyovers(Math.max(0, s - 26), s + 92).length > 0; while (nearOver(s, 45) || veil()) s += 60; if (gated(s) && ar !== 'metro' && ar !== 'cable') gantry(s, i); }
    for (const o of path.overpasses(S0, S0 + CL)) overpass(o, Math.round(o / 100));
    const RS = ['speed', 'merge', 'curve', 'exit', 'services', 'bump']; { const s = S0 + rnd(20, 70); if (!nearOver(s, 12)) roadSign(s, 12.3, RS[c % 6]); const s2 = S0 + rnd(95, 145); if (!nearOver(s2, 12)) roadSign(s2, c % 2 ? 12.3 : MEDIAN, c % 2 ? RS[(c * 5 + 2) % 6] : pick(['speed', 'curve', 'merge'])); }
    for (let j = Math.floor(S0 / 40); j * 40 + 12 < S0 + CL; j++) if (j * 40 + 12 >= S0 && poleOk(j) && !nearOver(j * 40 + 12, 9)) woodPole(j);
    if (hasPylon(c)) { pylon(S0 + 60, -140); if (hasPylon(c + 1)) pylonWires(S0 + 60, S0 + 60 + CL, -140); }
    (ZB[ar] || ZB[zn])();
    if (ar !== 'cable' && ar !== 'coast' && ar !== 'causeway') for (let i = 0; i < 26; i++) { const sd = i & 1 ? 1 : -1, s = S0 + (i + R()) * CL / 26, x = sd * rnd(215, 300), h = rnd(10, 16); if (ar !== 'ocean' || sd < 0) tree(s, x, h); } // far tree belt closes the horizon
    if (c % 4 === 2 && !own && zn !== 'bridge' && !cross(S0 + 110, 20) && !ramp(S0 + 110, -36, 2)) highMast(S0 + 110, -36);
    if (c % 5 === 3 && !own) { const s = S0 + rnd(30, 130), x = pick([68, -120, 96]); if (!cross(s, 22)) mast(s, x); }
    /* upload */
    const mid = path.pos(S0 + CL / 2, 0, 0, P).sub(org), mx = mid.x, my = mid.y, mz = mid.z;
    ch.near.upload(ch.mN, mx, my + 5, mz, 118); ch.far.upload(ch.mF, mx, my, mz, 330); ch.fac.upload(ch.mB, mx, my, mz, 400); ch.sig.upload(ch.mS, mx, my, mz, 110);
    ch.trees.count = nT; ch.trees.visible = nT > 0; ch.trees.instanceMatrix.needsUpdate = true; ch.trees.instanceColor.needsUpdate = true; ch.trees.boundingSphere.center.copy(mid);
    const wg = ch.wires.geometry; wg.setDrawRange(0, nW); wg.attributes.position.needsUpdate = true; wg.boundingSphere.center.copy(mid); ch.wires.visible = nW > 0;
    for (let i = ch.glowN; i < GLOWS; i++) gA.setW(ch.k * GLOWS + i, 0);
    gA.needsUpdate = gB.needsUpdate = gC.needsUpdate = true; ch.fade = -1;
    if (ch.near.full || ch.far.full || ch.fac.full || ch.sig.full) { console.warn('scenery chunk overflow', c, zn, ch.near.nv, ch.far.nv, ch.fac.nv, ch.sig.nv); ch.near.full = ch.far.full = ch.fac.full = ch.sig.full = 0; }
  }

  const bushes = n => { for (const sd of [1, -1]) for (let k = 0; k < n; k++) bush(S0 + R() * CL, sd > 0 ? rnd(14.5, 24) : rnd(-33, -41), rnd(1.3, 2.7)); };
  const bill = (s, x, i, h) => { if (!cross(s, 34) && !ramp(s, x, 9)) billboard(s, x, i, h); };
  const ZB = {
    downtown() {}, cable() {}, // built by skyway.js
    ocean() {}, causeway() {}, palms() {}, coast() {}, // built by miami.js and losangeles.js
    metro() { // avenue.js builds the railway and the shops; here the planting: median bushes between the piers, street trees
      const d0 = S0 % path.ZONE_LEN, off = s => { const d = s - S0 + d0; return d < 122 || d > 678; };
      for (let s = S0 + 3; s < S0 + CL - 2; s += 3.1) { const d = (s - S0 + d0 - 22) % 28; if (d > 2.4 && d < 25.6) tree(s, -11.2 + rnd(-.12, .12), rnd(.9, 1.5), .1, .3, .8); }
      for (let s = S0 + rnd(4, 12); s < S0 + CL - 4; s += rnd(19, 36)) { lit = 1; tree(s, 16.2 + rnd(-.3, .3), rnd(4.8, 7), .02, .2, 1.05); if (!off(s)) tree(s + 5, -32.2, rnd(4.6, 6.6), .02, .2, 1.05); lit = 0; }
      for (let i = 0; i < 12; i++) tree(S0 + (i + R()) * CL / 12, i & 1 ? rnd(56, 90) : -rnd(74, 80), rnd(8, 13)); for (let i = 0; i < 4; i++) pool(S0 + 20 + i * 40, 12.5, 7, .09, .055, .02);
    },
    market() { // avenue.js builds the street; here the trees and the wires between its poles
      for (let s = S0 + rnd(6, 18); s < S0 + CL - 5; s += rnd(17, 34)) { const d = s - S0 + S0 % path.ZONE_LEN; lit = 1; if (d < 392 || d > 450) tree(s, 15.7, rnd(4.8, 7.2), .02, .2, 1.05); if (R() < .6 && !ramp(s, -33, 4)) tree(s + 9, -32.6, rnd(4.6, 6.6), .02, .2, 1.05); lit = 0; }
      for (let i = 0; i < 14; i++) tree(S0 + (i + R()) * CL / 14, i & 1 ? rnd(54, 90) : -rnd(74, 90), rnd(8, 13)); for (let i = 0; i < 5; i++) pool(S0 + 16 + i * 32, 11.8, 8, .11, .065, .024);
      const w = (s0, x0, y0, s1, x1, y1, sag, n) => { path.pos(s0, x0, y0, P).sub(org); path.pos(s1, x1, y1, Pq).sub(org); wire(P.x, P.y, P.z, Pq.x, Pq.y, Pq.z, sag, n); };
      for (let d = 16; d < CL; d += 32) for (const x of [14.9, -31.4]) for (const [dx, y] of [[-.85, 9.2], [0, 9.65], [.85, 9.2], [-.55, 8.4], [.55, 8.4]]) if (d < CL - 32 || path.area(S0 + CL + 1) === 'market') w(S0 + d, x + dx, y, S0 + d + 32, x + dx, y, .6 + Math.abs(dx) * .3, 6);
      for (const d of [16, 80, 144]) w(S0 + d, 14.9, 9.3, S0 + d, -31.4, 9.3, 1.5, 22); for (let k = 0; k < 6; k++) { const s = S0 + 10 + k * 26, q = s - S0 + S0 % path.ZONE_LEN; if (q < 385 || q > 444) w(s, 14.9, 5.2, s + 12, 14.9, 5.2, .9, 8); }
    },
    city() {
      for (const sd of [1, -1]) plots(sd, ['office', 5, 'retail', 1.7, 'hotel', 1.1, 'box', .8, 'dealer', .7, 'green', .5], 1.15);
      backRow(3, 128, 160, .16); bushes(9); if (S0 % 480 === 0) bill(S0 + 90, 33, S0 / 160, 10);
    },
    industrial() {
      const k = S0 / CL; for (const sd of [1, -1]) plots(sd, ['shed', 3, 'office', 1.1, 'box', 1.2, 'dealer', 1.1, 'retail', 1.2, 'tanks', .9, 'green', .5], .6);
      backRow(2, 125, 165, 0); bushes(10); bill(S0 + 64, 31, k + 3, 10); if (k & 1) bill(S0 + 130, -46, k, 11);
    },
    open() {
      const k = S0 / CL; for (const sd of [1, -1]) plots(sd, ['green', 2, 'retail', 1.8, 'dealer', 1.3, 'homes', 1.4, 'box', 1.1, 'office', 1, 'gas', .8, 'hotel', .4], .7);
      backRow(1, 135, 160, 0); bushes(11); for (const sd of [1, -1]) for (let i = 0; i < 7; i++) tree(S0 + (i + R()) * CL / 7, sd * rnd(110, 210), rnd(8, 13));
      if (k % 3 === 0) bill(S0 + 130, 30, k + 1, 9); if (k % 5 === 3) bill(S0 + 50, -44, k + 2, 10);
      if (k % 4 === 2) { const o = onG(S0 + 60, 118), b = C.far.frame(o); b.color(0xdfe4e6); b.cyl(0, 0, 0, 1.6, 1.3, 26, 10); b.cyl(0, 26, 0, 1.4, 8, 5, 18); b.cyl(0, 31, 0, 8, 8, 5, 18); b.cyl(0, 36, 0, 8, 1, 4, 18, 1); }
    },
    bridge() {
      viaduct(S0);
      for (const sd of [1, -1]) {
        const a = sd > 0 ? 66 : -44; for (let i = 0; i < 9; i++) { const s = S0 + (i + R()) * CL / 9, x = a + sd * rnd(0, 150); if (R() < .3) lot(s, x + sd * 8, 30, 26); else if (R() < .45) warehouse(s, x + sd * 14, rnd(22, 38), rnd(20, 34), rnd(5, 9)); else house(s, x, rnd(-.6, .6)); }
        for (let i = 0; i < 40; i++) tree(S0 + R() * CL, a + sd * (R() * R() * 190 - 4), rnd(5, 9.5)); for (let i = 0; i < 8; i++) tree(S0 + R() * CL, sd > 0 ? rnd(17, 38) : rnd(-35, -44), rnd(4, 7));
        for (let i = 0; i < 2; i++) if (R() < .7) office(S0 + 40 + i * 80, a + sd * rnd(130, 170), rnd(34, 50), rnd(20, 26), 5 + (R() * 8 | 0), sd, false);
        for (let i = 0; i < 6; i++) { path.pos(S0 + R() * CL, a + sd * R() * 190, groundY(S0 + 80, a) + 6, P).sub(org); const w = R(); glowAt(P.x, P.y, P.z, .7, 1, w < .7 ? .66 : .9, w < .7 ? .3 : .95); }
      }
    },
    trench() {
      for (const sd of [1, -1]) { let k = 0; for (const c of path.overpasses(S0 - 30, S0 + CL + 30)) k = 1; if (!k) plots(sd, sd < 0 ? ['office', 4, 'hotel', 1.8, 'green', .25] : ['office', 4, 'hotel', 1.6, 'retail', 1.1, 'green', .5], sd < 0 ? 1.15 : .8); else { const x0 = sd > 0 ? 62 : -78; for (const q of [30, 80, 130]) if (!nearDeck(S0 + q, 32)) office(S0 + q, x0, 40, 22, 4 + (R() * 5 | 0), sd); oaks(S0 + 80, CL, sd > 0 ? 24 : -42, sd > 0 ? 38 : -56, 9, 5, 8); } }
      backRow(1, 130, 160, .1); for (const sd of [1, -1]) for (let k = 0; k < 8; k++) { const q = S0 + R() * CL; if (!nearDeck(q, 11)) bush(q, sd > 0 ? rnd(16, 20) : rnd(-35, -39), rnd(1.4, 2.4)); }
    },
  };

  /* ================= streaming ================= */
  let first = true;
  function stream(s, all) {
    const c0 = Math.max(0, Math.floor(s / CL) - BACK); let built = 0; const tn = path.inTunnel(s) ? path.tunnels(s, s + 1)[0] : null, hide = tn && tn.kind !== 'deck' ? tn.b - 6 : -1; // a deck is open on the left: the town stays visible
    for (let c = c0; c < c0 + NC; c++) { const ch = chunks[c % NC]; if (ch.c !== c && (all || !built)) { build(ch, c); built++; } if (ch.c === c) { const f = ch.c * CL + CL - s > 780 ? 1 : 0; if (f !== ch.fade) { ch.fade = f; ch.mN.material = ch.mF.material = MS[f]; ch.mB.material = MF[f]; ch.mS.material = MG[f]; ch.trees.material = MT[f]; } ch.g.visible = c * CL + CL > hide; ch.trees.geometry = c * CL - s > 230 ? tFar : tGeo; ch.trees.castShadow = ch.mN.castShadow = c <= s / CL + 1.01 && c * CL + CL > s - 60; } else ch.g.visible = false; }
  }
  const fogC = ring.material.uniforms.uFog.value; const cam = ctx.camera;
  return {
    update(dt, st) { stream(st.s, first); first = false; ring.position.set(cam.position.x, path.elev(st.s), cam.position.z); if (scene.fog) fogC.copy(scene.fog.color); },
    setTheme(t) { const n = t === 'night'; U.uNight.value = n ? 1.45 : t !== 'day' ? 1 : 0; U.uPool.value = n ? .16 : 1; wireMat.opacity = t !== 'day' ? .75 : .6; ring.material.uniforms.uDay.value.set(n ? 0x07060c : t !== 'day' ? 0x2b3038 : 0x7d8a99); if (scene.fog) fogC.copy(scene.fog.color); },
    reset(st) { stream(st.s, true); first = false; },
    stats: () => chunks.map(c => [c.c, c.near.ni / 3, c.far.ni / 3, c.fac.ni / 3, c.sig.ni / 3, c.trees.count]), group,
  };
}

/* ================= skyline ring ================= */
function makeRing(U) { // canvas channels: R shade, G lit window, B haze, A coverage. Covers pi radians, repeated behind.
  const R0 = 2600, W = 4096, H = 256, VM = 1.25, BASE = 44, X = h => (h + 1.25) / Math.PI * W; // horizontal 2 m/px
  const tex = canvasTex(W, H, g => {
    const r = rng(2024), y0 = H - BASE; const rec = (x, y, w, h, sh, lit, hz) => { g.fillStyle = `rgb(${sh | 0},${lit | 0},${hz | 0})`; g.fillRect(x, y, w, h); if (x < 0) g.fillRect(x + W, y, w, h); if (x + w > W) g.fillRect(x - W, y, w, h); };
    const tower = (x, w, hm, hz, top = 0) => {
      const h = hm / VM, sh = 60 + r() * 120, L = Math.max(2, w * .32) | 0; x |= 0; w |= 0; rec(x, y0 - h, w, h + 6, sh, 0, hz); rec(x, y0 - h, L, h + 6, sh * .62, 0, hz);
      if (top === 1) { rec(x + w * .2, y0 - h - 9, w * .6, 10, sh * .9, 0, hz); rec(x + w * .38, y0 - h - 17, w * .24, 9, sh * .9, 0, hz); rec(x + w * .5 - 1, y0 - h - 44, 2, 28, sh * .8, 0, hz); }
      if (top === 2) for (let i = 0; i < w; i++) rec(x + i, y0 - h - i * .9, 1, i * .9 + 1, i < L ? sh * .62 : sh, 0, hz);
      if (top === 3) { rec(x, y0 - h - 16, w * .3, 17, sh * .62, 0, hz); rec(x + w * .7, y0 - h - 16, w * .3, 17, sh, 0, hz); }
      if (top === 4) { g.fillStyle = `rgb(${sh | 0},0,${hz})`; g.beginPath(); g.ellipse(x + w / 2, y0 - h + 1, w / 2, 15, 0, Math.PI, 0); g.fill(); }
      const st = r(); if (st < .5) for (let yy = y0 - h + 3; yy < y0; yy += 3) rec(x, yy, w, 1, sh * .74, 0, hz); else for (let xx = x + 1; xx < x + w; xx += 3) rec(xx, y0 - h + 2, 1, h, sh * .76, 0, hz);
      for (let yy = y0 - h + 4; yy < y0 - 3; yy += 3) { const run = r() < .16; for (let xx = x + 1; xx < x + w - 1; xx += 2) if (r() < (run ? .75 : .17)) rec(xx, yy, 1.4, 1.2, sh, 130 + r() * 125, hz); }
    };
    // far haze: rolling low ground + scattered mid-rises
    for (let x = 0; x < W; x += 3) rec(x, y0 - 6 - 4 * Math.sin(x * .0061) - 2 * Math.sin(x * .021), 3, 60, 90, 0, 205);
    for (let i = 0; i < 90; i++) tower(r() * W, 8 + r() * 14, 22 + r() * r() * 70, 190);
    // invented downtown, dead ahead on the average heading
    const D = X(.27); for (let i = 0; i < 34; i++) { const o = (r() + r() + r() - 1.5) * 260; tower(D + o, 12 + r() * 13, 60 + r() * 110 * Math.exp(-o * o / 30000), 165); }
    [[-132, 20, 172, 2], [-86, 23, 226, 3], [-44, 17, 190, 4], [-12, 26, 292, 1], [30, 22, 214, 0], [62, 24, 252, 2], [104, 19, 178, 1], [146, 24, 150, 0]].forEach(a => tower(D + a[0], a[1], a[2], 128, a[3]));
    for (let i = 0; i < 20; i++) tower(D - 210 + r() * 420, 14 + r() * 16, 34 + r() * 50, 108);
    // second, smaller cluster
    const E = X(-.52); for (let i = 0; i < 16; i++) tower(E + (r() - .5) * 230, 12 + r() * 14, 40 + r() * 90, 150); const F = X(1.12); for (let i = 0; i < 14; i++) tower(F + (r() - .5) * 260, 13 + r() * 15, 34 + r() * 66, 140);
    // nearer belt: roofs, then trees
    for (let i = 0; i < 260; i++) { const h = 9 + r() * 14, x = r() * W, w = 10 + r() * 30, sh = 110 + r() * 110; rec(x, y0 - h, w, h + 8, sh, 0, 150); if (r() < .7) for (let k = 0; k < 3; k++) rec(x + r() * w, y0 - h + 3 + r() * 5, 1.6, 1.3, sh, 160 + r() * 95, 150); }
    for (let x = 0; x < W; x += 2) { const h = 11 + 5 * Math.sin(x * .013) * Math.sin(x * .0047 + 1) + 4 * Math.abs(Math.sin(x * .11 + Math.sin(x * .05) * 2)) + r() * 3; const c = 34 + r() * 26; g.fillStyle = `rgb(${c | 0},0,172)`; g.fillRect(x, y0 - h, 3, h + 60); }
    for (let i = 0; i < 700; i++) rec(r() * W, y0 - 1 - r() * 9, 1.5, 1.3, 60, 120 + r() * 135, 160);
    g.globalCompositeOperation = 'destination-out'; const fd = g.createLinearGradient(0, y0 - 1, 0, y0 + 9); fd.addColorStop(0, 'rgba(0,0,0,0)'); fd.addColorStop(1, 'rgba(0,0,0,1)'); g.fillStyle = fd; g.fillRect(0, y0 - 1, W, BASE + 1); g.globalCompositeOperation = 'source-over';
  }, { srgb: false, aniso: 4 });
  tex.wrapS = THREE.RepeatWrapping; tex.premultiplyAlpha = true; tex.needsUpdate = true;
  const P = [], UV = [], I = [], n = 96; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, u = (a + 1.25) / Math.PI; for (const v of [0, 1]) { P.push(Math.sin(a) * R0, (v * H - BASE) * VM, -Math.cos(a) * R0); UV.push(u, v); } if (i < n) { const k = i * 2; I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { map: { value: tex }, uFog: { value: new THREE.Color(0xaec4dc) }, uDay: { value: new THREE.Color(0x7d8a99) }, uNight: U.uNight },
    vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D map;uniform vec3 uFog,uDay;uniform float uNight;varying vec2 vU;void main(){vec4 t=texture2D(map,vU);if(t.a<.01)discard;t.rgb/=t.a;vec3 c=uDay*(.25+1.5*t.r);c=mix(c,uFog,clamp(t.b*mix(.95,.82,uNight),0.,1.));c+=(uNight>1.2?vec3(.22,.165,.13):vec3(1.,.68,.36)*1.1)*t.g*uNight;gl_FragColor=vec4(c,t.a);}` });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = -1; return o;
}
