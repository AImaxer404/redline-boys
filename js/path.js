// Shared track maths. The road is a centreline parametrised by distance s (metres).
// World axes: at heading 0 forward = -Z, right = +X, up = +Y. Heading h>0 turns RIGHT.
// An object modelled facing -Z is aligned to the road with rotation.y = -heading(s).
import * as THREE from 'three';

export const ROAD = {
  LANES: [-5.55, -1.85, 1.85, 5.55], LANE_W: 3.7,
  YELLOW_X: -7.4,            // solid yellow edge line (left)
  WHITE_X: 7.4,              // solid white edge line (right)
  LEFT_WALL: -9.8,           // inner face of median barrier
  RIGHT_WALL: 10.8,          // inner face of right barrier
  OPP_LANES: [-14.6, -18.3, -22.0, -25.7], // oncoming carriageway lane centres
  OPP_EDGE: -29.5,           // far edge of the oncoming carriageway
};
export const ZONE_LEN = 800;
// open: grass & distant skyline; city: glass towers near; bridge: elevated viaduct, white tube rails;
// trench: retaining walls either side + overpasses crossing above; industrial: warehouses, billboards, pylons
// Newer areas stand on one of those bases (road profile, walls, ground) and bring their own roadside:
// metro: elevated railway on pillars along the median, shops below (avenue.js); market: low shopfronts, signs, petrol station (avenue.js);
// downtown: towers close to the road, neon, screens (skyway.js); cable: cable-stayed bridge over water (skyway.js)
// Miami: ocean (beach drive, art deco hotels), causeway (low bridge over a turquoise bay), both miami.js. LA: palms (boulevard under the hills), coast (cliff road above the sea), both losangeles.js
const AREAS = [
  'city', 'palms', 'palms', 'trench', 'metro', 'downtown', 'causeway', 'causeway', 'ocean', 'ocean', 'trench', 'coast', 'coast', 'market', 'downtown',
  'bridge', 'open', 'industrial', 'cable', 'metro', 'trench', 'city', 'ocean', 'ocean', 'ocean', 'causeway', 'causeway', 'downtown', 'downtown', 'trench',
  'palms', 'palms', 'palms', 'market', 'city', 'coast', 'coast', 'coast', 'trench', 'open', 'cable', 'industrial', 'metro', 'downtown', 'bridge',
  'palms', 'palms', 'ocean', 'ocean', 'causeway', 'trench', 'coast', 'coast', 'market', 'city', 'cable', 'downtown', 'trench', 'open', 'bridge',
]; // 48 km, then it repeats. A race is the first 12
const BASE = { metro: 'city', market: 'city', downtown: 'city', cable: 'bridge', ocean: 'city', causeway: 'bridge', palms: 'city', coast: 'bridge' };
const ZONES = AREAS.map(a => BASE[a] || a);
const COVERED = [3, 10, 29, 38, 50]; // these trench zones are roofed over, no overpasses
const DECKED = [3, 38]; // of those: running under a highway deck, open to daylight on the left ('deck'); the rest are lamp-lit tubes ('tube')
export const TUNNEL = { from: 90, to: 690, roof: 6.6 }; // metres from the zone start; soffit height above the road
export const zoneIndex = s => Math.floor(Math.max(0, s) / ZONE_LEN);
// tunnels overlapping [a,b): list of {a,b} = portal positions along s
export function tunnels(a, b) {
  const out = [];
  for (let i = Math.max(0, zoneIndex(a) - 1); i <= zoneIndex(b); i++) if (COVERED.includes(i % ZONES.length)) { const p = i * ZONE_LEN + TUNNEL.from, q = i * ZONE_LEN + TUNNEL.to; if (q > a && p < b) out.push({ a: p, b: q, kind: DECKED.includes(i % ZONES.length) ? 'deck' : 'tube' }); }
  return out;
}
// allocation-free: 0 outside, 1 when s is at least `ramp` metres inside a tunnel
export function inTunnel(s, ramp = 0) {
  const i = zoneIndex(s); if (s < 0 || !COVERED.includes(i % ZONES.length)) return 0;
  const d = Math.min(s - i * ZONE_LEN - TUNNEL.from, i * ZONE_LEN + TUNNEL.to - s); return d <= 0 ? 0 : ramp ? Math.min(1, d / ramp) : 1;
}
export const zone = s => ZONES[zoneIndex(s) % ZONES.length]; // the base kind
export const area = s => AREAS[zoneIndex(s) % AREAS.length]; // the real name, e.g. 'metro' where zone() says 'city'
// areas of one kind overlapping [a,b): list of {a,b} along s
export function areas(kind, a, b) { const out = []; for (let i = zoneIndex(a); i <= zoneIndex(b); i++) if (AREAS[i % AREAS.length] === kind) out.push({ a: i * ZONE_LEN, b: (i + 1) * ZONE_LEN }); return out; }
// s positions of overpasses crossing above the road, in [a,b)
export function overpasses(a, b) {
  const out = [];
  for (let i = zoneIndex(a); i <= zoneIndex(b); i++) {
    if (ZONES[i % ZONES.length] !== 'trench' || COVERED.includes(i % ZONES.length)) continue;
    for (const o of [220, 520]) { const s = i * ZONE_LEN + o; if (s >= a && s < b) out.push(s); }
  }
  return out;
}
// stations where a high flyover ramp crosses above the road (flyovers.js builds it, scenery.js keeps clear), in [a,b)
export function flyovers(a, b) {
  const out = [], at = { city: 560, open: 330, industrial: 420 };
  for (let i = zoneIndex(a); i <= zoneIndex(b); i++) { const o = at[AREAS[i % AREAS.length]]; if (o === undefined) continue; const s = i * ZONE_LEN + o; if (s >= a && s < b) out.push(s); }
  return out;
}
const STEP = 2, X = [0], Y = [0], Z = [0], H = [0];
export function curv(s) { // 1/m, + = right
  if (s < 0) return 0;
  const f = Math.min(1, Math.max(0, (s - 150) / 400));
  return f * (0.00105 * Math.sin(s / 310) + 0.0007 * Math.sin(s / 173 + 1.3) + 0.00035 * Math.sin(s / 97 + 4));
}
export function elev(s) {
  const f = Math.min(1, Math.max(0, s / 300));
  return f * (3.2 * Math.sin(s / 260) + 1.6 * Math.sin(s / 141 + 2));
}
function ensure(i) {
  while (X.length <= i + 1) {
    const n = X.length, s = n * STEP, h = H[n - 1] + curv(s - STEP / 2) * STEP, hm = (h + H[n - 1]) / 2;
    H.push(h); X.push(X[n - 1] + Math.sin(hm) * STEP); Z.push(Z[n - 1] - Math.cos(hm) * STEP); Y.push(elev(s));
  }
}
const lerp = (a, b, t) => a + (b - a) * t;
export function heading(s) { if (s <= 0) return 0; const f = s / STEP, i = f | 0; ensure(i); return lerp(H[i], H[i + 1], f - i); }
// world position of track coords (s along, x right, y above the road surface)
export function pos(s, x = 0, y = 0, out = new THREE.Vector3()) {
  if (s <= 0) return out.set(x, y, -s);
  const f = s / STEP, i = f | 0, t = f - i; ensure(i);
  const h = lerp(H[i], H[i + 1], t);
  return out.set(lerp(X[i], X[i + 1], t) + Math.cos(h) * x, lerp(Y[i], Y[i + 1], t) + y, lerp(Z[i], Z[i + 1], t) + Math.sin(h) * x);
}
export function grade(s) { return (elev(s + 1) - elev(s - 1)) / 2; } // slope (rise/run)
// place & orient an Object3D that is modelled facing -Z
export function place(obj, s, x = 0, y = 0) {
  pos(s, x, y, obj.position); obj.rotation.set(Math.atan(grade(s)), -heading(s), 0, 'YXZ');
}
