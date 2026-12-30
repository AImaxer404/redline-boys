import * as THREE from 'three';
import * as path from './path.js';
import { ROAD } from './path.js';
import { clamp, damp, lerp, smooth } from './util.js';
import * as bikes from './bikes.js';

/* ---------- debug params ----------
 ?auto=1            skip the menu, autopilot rides (used for screenshots)
 &s=500 &x=1.85 &speed=55 (m/s) &theme=day|dusk|night &mode=race|free
 &only=bike,road    load just these modules   &skip=post
 &cam=x,y,z,tx,ty,tz  debug camera, bike-local metres (x right, y up, z BACKWARD)
 &lean=0.4 &wheelie=0.3  force pose
 &bike=toxin  ride this bike (see bikes.js)   &garage=1  open the garage at boot
*/
const Q = new URLSearchParams(location.search);
const num = (k, d) => (Q.has(k) ? +Q.get(k) : d);
const AUTO = Q.has('auto');

/* ---------- renderer ---------- */
const canvas = document.getElementById('gl');
/* phones and tablets: touch controls (touch.js), landscape while riding, their own picture settings. ?touch=1 to try it on a laptop */
const mobile = Q.has('touch') || (navigator.maxTouchPoints > 0 && (matchMedia('(pointer:coarse)').matches || (matchMedia('(any-pointer:coarse)').matches && Math.min(screen.width, screen.height) <= 540)));
// the picture's own size. rot: the page is upright, so the picture lies on its side in it and the rider turns the phone
const view = { w: innerWidth, h: innerHeight, rot: false, ride: false };
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping; // post.js tone-maps
renderer.info.autoReset = false;
const scene = new THREE.Scene();      // world: gets motion blur
const bikeScene = new THREE.Scene();  // cockpit + rider: drawn sharp over the blurred world
const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 4000);
const bikeRoot = new THREE.Group();   // origin = ground contact mid-wheelbase, faces -Z
const steerRoot = new THREE.Group();  // bars/forks/clamp: rotates about the steering axis
bikeRoot.add(steerRoot); bikeScene.add(bikeRoot);

const state = {
  t: 0, s: num('s', 20), x: num('x', 1.85), speed: num('speed', 0), xv: 0, accel: 0, rpm: 1300, gear: 1,
  throttle: 0, brake: 0, clutch: 0, steer: 0, lean: 0, wheelie: 0, theme: Q.get('theme') || 'day', mode: Q.get('mode') || 'race',
  phase: 'menu', // menu | countdown | ride | crash | finish | paused
  score: 0, combo: 1, nearMiss: 0, inTunnel: 0, position: 4, racers: 4, dist: 0, raceLen: 12000, raceTime: 0, topSpeed: 0,
  gfx: 'auto', mph: 0, shifting: 0, tunnel: 0, zone: 'city', quality: 1, bike: Q.has('bike') ? bikes.byId(Q.get('bike')) : bikes.load(),
};
const input = { throttle: 0, brake: 0, left: 0, right: 0, wheelie: 0 };
const ctx = { THREE, renderer, scene, bikeScene, bikeRoot, steerRoot, camera, path, ROAD, state, input, bikes, mobile, view };
window.__game = { ctx, state, renderer, input }; // debug / test handle

/* ---------- modules (each optional so they can be developed alone) ---------- */
const NAMES = ['net', 'sky', 'road', 'scenery', 'avenue', 'skyway', 'miami', 'losangeles', 'flyovers', 'tunnel', 'traffic', 'rivals', 'bike', 'guest', 'rider', 'dash', 'post', 'audio', 'garage', 'ui', 'touch', 'room'];
const only = Q.get('only')?.split(','), skip = Q.get('skip')?.split(',') || [];
const M = {}; ctx.modules = M;
for (const n of NAMES) {
  if ((only && !only.includes(n)) || skip.includes(n)) continue;
  try { const mod = await import(`./${n}.js`); const t0 = performance.now(); M[n] = await mod.create(ctx); if (Q.has('prof')) console.log('[prof]', n, Math.round(performance.now() - t0)); }
  catch (e) { console.error(`[module ${n}]`, e); }
}
const each = (fn, ...a) => { for (const n in M) if (M[n]?.[fn]) try { M[n][fn](...a); } catch (e) { if (!M[n]._err) { M[n]._err = 1; console.error(`[${n}.${fn}]`, e); } } };
if (!M.sky) { // fallback light so modules can be viewed alone
  for (const sc of [scene, bikeScene]) { const d = new THREE.DirectionalLight(0xffffff, 3); d.position.set(-3, 6, 2); sc.add(d, new THREE.HemisphereLight(0xbfd8ff, 0x555048, 1.2)); }
  scene.background = new THREE.Color(0x7fb0e8);
}
if (!M.road) { const g = new THREE.GridHelper(4000, 1000, 0x444444, 0x777777); scene.add(g); }

/* bike shadow on the road: invisible proxies living in the world scene */
const proxy = new THREE.Group(); {
  const m = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const add = (w, h, d, x, y, z, rx = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.x = rx; b.castShadow = true; proxy.add(b); };
  add(.16, .62, .62, 0, .33, -.72); add(.18, .62, .62, 0, .33, .72); add(.4, .55, 1.1, 0, .72, -.1); add(.44, .62, .34, 0, 1.2, .3, -.5);
  add(.26, .28, .28, 0, 1.52, .05); add(.86, .06, .1, 0, 1.0, -.42); add(.24, .16, .5, 0, .92, .7); scene.add(proxy);
}

function setTheme(t) { state.theme = t; each('setTheme', t); }

/* ---------- input ---------- */
const keys = { KeyW: 'throttle', ArrowUp: 'throttle', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'wheelie', ShiftLeft: 'wheelie' };
addEventListener('keydown', e => {
  if (keys[e.code]) { input[keys[e.code]] = 1; if (state.phase !== 'menu') e.preventDefault(); }
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) togglePause();
  if (e.code === 'KeyR' && !e.repeat && state.phase !== 'menu' && state.phase !== 'garage') again();
});
document.addEventListener('visibilitychange', () => { if (document.hidden && mobile && !AUTO && state.phase === 'ride') { for (const k in input) input[k] = 0; togglePause(); } }); // iPhones send no blur when the app is left
addEventListener('keyup', e => { if (keys[e.code]) input[keys[e.code]] = 0; });
addEventListener('blur', () => { for (const k in input) input[k] = 0; if (!AUTO && state.phase === 'ride') togglePause(); });
let resumePhase = 'ride';
function togglePause() {
  if (state.phase === 'paused') { state.phase = resumePhase; if (live()) invuln = Math.max(invuln, 2.5); each('event', 'resume'); }
  else if (state.phase === 'ride' || state.phase === 'countdown') { resumePhase = state.phase; state.phase = 'paused'; each('event', 'pause'); }
}

/* ---------- game flow ---------- */
let countdown = 0, crashT = 0, invuln = 0, wheelieT = 0, comboT = 0, shake = 0;
const START_S = 20;
let startS = START_S;                                  // where my own distance counts from
const live = () => !!ctx.net?.live;                    // riding with friends (net.js)
const again = () => { if (!live()) start({ mode: state.mode, theme: state.theme }); else if (ctx.net.isHost) ctx.net.startGame({ mode: state.mode, theme: state.theme }); };
export function start({ mode = 'race', theme = state.theme, net = false, late = false } = {}) {
  let s0 = START_S, x0 = 1.85, place = 4, field = 4; startS = START_S;
  if (net) { // shared grid: two rows of three; somebody who comes later starts behind the last friend
    const i = Math.max(0, ctx.net.game.grid.indexOf(ctx.net.myId)); x0 = [-1.85, 1.85, 5.55][i % 3]; s0 = i < 3 ? 26 : 20; place = i < 3 ? 1 : 4; field = ctx.net.game.grid.length;
    if (late) { let back = 1e12; for (const p of ctx.net.remotes) if (p.in && p.phase !== 'paused') back = Math.min(back, p.s); if (back < 1e12) s0 = startS = Math.max(START_S, back - 40); }
    if (garageOn || state.phase === 'garage') { garageOn = false; M.garage?.close?.(); resize(); }
    ctx.net.enter();
  } else if (live()) ctx.net.exit();
  Object.assign(state, { mode, s: s0, x: x0, xv: 0, speed: 0, gear: 1, rpm: 1300, lean: 0, wheelie: 0, steer: 0, score: 0, combo: 1, nearMiss: 0, dist: 0, raceTime: 0, topSpeed: 0, position: place, racers: field });
  if (theme !== state.theme) setTheme(theme);
  state.phase = 'countdown'; resize(); countdown = net ? Math.max(.01, -ctx.net.T()) : 3.2; invuln = net ? 4 : 2; crashT = 0; each('reset', state); each('event', 'start');
  if (net && late && s0 > START_S) { state.speed = 25; state.gear = 2; }
}
// choose a bike: modules repaint themselves in setBike(spec), without new shader programs
function setBike(id, keep = true) { state.bike = bikes.byId(id); if (keep) bikes.save(state.bike.id); each('setBike', state.bike); }
// the garage draws its own scene instead of the road while it is open (garage.js: open(), close(), render(dt))
let garageOn = false;
async function garage(on) {
  if (on && state.phase !== 'menu') return;
  if (on) { state.phase = 'garage'; resize(); each('event', 'garage'); await M.garage?.open?.(); garageOn = state.phase === 'garage' && !!M.garage?.render; if (state.phase !== 'garage') M.garage?.close?.(); }
  else if (state.phase === 'garage') { garageOn = false; M.garage?.close?.(); state.phase = 'menu'; resize(); each('event', 'menu'); }
}
ctx.actions = { start, again, togglePause, setTheme, setBike, garage, menu() { if (live()) ctx.net.exit(); startS = START_S; state.phase = 'menu'; resize(); state.s = START_S; state.speed = 0; each('reset', state); each('event', 'menu'); } };

/* ---------- physics ---------- */
const TOP0 = [36, 48, 59, 68, 77, 88], TOP = TOP0.slice(); // m/s at redline per gear
const REDLINE = 14000, G = 9.81;
function physics(dt) {
  const B = state.bike.stat; for (let i = 0; i < 6; i++) TOP[i] = TOP0[i] * B.top;
  const riding = state.phase === 'ride' || state.phase === 'finish';
  let thr = riding ? input.throttle : 0, brk = riding ? input.brake : 0, st = riding ? input.right - input.left : 0, wh = riding ? input.wheelie : 0;
  if (state.phase === 'finish') { thr = 0; brk = .5; st = 0; }
  if (state.phase === 'countdown') thr = input.throttle * .6; // rev on the line
  if (AUTO || state.phase === 'menu') { // autopilot
    const want = num('speed', 42); thr = state.speed < want ? 1 : .35; brk = state.speed > want + 4 ? .4 : 0;
    st = clamp((autoLane() - state.x) * .5 - state.xv * .25, -1, 1); wh = 0;
  }
  state.throttle = damp(state.throttle, thr, 9, dt); state.brake = damp(state.brake, brk, 10, dt); state.steer = damp(state.steer, st, 6, dt);
  const v = state.speed, moving = state.phase !== 'countdown' && state.phase !== 'paused';
  let a = -0.00093 / (B.top * B.top * B.top) * v * v - .35;
  if (moving) {
    if (state.shifting <= 0) a += state.throttle * Math.min(10.2 * B.acc, 535 * B.acc / Math.max(v, 8)) * (1 - .15 * state.wheelie);
    a -= state.brake * 11.5 * B.brake + (1 - state.throttle) * Math.min(2.2, v * .05);
  } else a = 0;
  if (state.phase === 'crash') a = -16;
  state.accel = damp(state.accel, a, 8, dt);
  state.speed = Math.max(0, v + a * dt); state.mph = state.speed * 2.23694; state.topSpeed = Math.max(state.topSpeed, state.mph);
  // auto box with quickshifter
  state.shifting = Math.max(0, state.shifting - dt);
  const r = state.speed / TOP[state.gear - 1];
  if (state.shifting <= 0 && moving) {
    const up = lerp(.62, .955, state.throttle);
    if (r > up && state.gear < 6) { state.gear++; state.shifting = .11; each('event', 'shiftUp'); shake = Math.max(shake, .25); }
    else if (state.gear > 1 && state.speed / TOP[state.gear - 2] < lerp(.42, .72, state.throttle)) { state.gear--; state.shifting = .09; each('event', 'shiftDown'); }
  }
  const idle = state.phase === 'countdown' ? 1300 + state.throttle * 11500 + (state.throttle > .4 ? Math.sin(state.t * 38) * 500 : 0) : 1300;
  state.rpm = damp(state.rpm, clamp(Math.max(idle, state.speed / TOP[state.gear - 1] * REDLINE), 1200, REDLINE + 300), state.shifting > 0 ? 14 : 18, dt);

  // lateral: arcade, but with real curve load so fast corners need countersteer
  const k = path.curv(state.s), auth = smooth(0, 9, state.speed);
  const target = state.steer * (4.2 + state.speed * .085) * auth * B.turn - v * v * k * (AUTO || state.phase === 'menu' ? 0 : .3);
  const ax = (target - state.xv) * 3.4 * B.turn; state.xv += ax * dt; state.x += state.xv * dt;
  const wantLean = Math.atan((v * v * k + ax * .5) / G) + state.xv * .014 * auth;
  state.lean = Q.has('lean') ? num('lean') : damp(state.lean, clamp(wantLean, -.86, .86), 7, dt);

  // wheelie
  const canW = wh && state.throttle > .3 && state.speed > 6 && state.brake < .2;
  state.wheelie = Q.has('wheelie') ? num('wheelie') : damp(state.wheelie, canW ? .36 + Math.sin(state.t * 1.7) * .03 : clamp(state.accel * .0035, -.03, .035), canW ? 2.1 : 4.5, dt);
  if (state.wheelie > .16 && state.phase === 'ride') { wheelieT += dt; addScore(state.speed * dt * 2.2); } else if (wheelieT > 0) { if (wheelieT > .7) each('event', 'wheelie', { time: wheelieT }); wheelieT = 0; }

  // walls
  for (const [lim, sgn] of [[ROAD.LEFT_WALL + .45, -1], [ROAD.RIGHT_WALL - .45, 1]]) if ((state.x - lim) * sgn > 0) {
    const hit = Math.abs(state.xv); state.x = lim; state.xv = -sgn * Math.max(1.2, hit * .35);
    if (state.speed > 5) { shake = 1; state.speed *= 1 - clamp(hit * .035, .02, .3); state.combo = 1; each('event', 'scrape', { side: sgn, hit }); if (hit > 9.5 && state.speed > 30) crash(); }
  }
  state.s += state.speed * dt; if (riding) { state.dist = state.s - startS; }
  state.zone = path.zone(state.s);
  const op = path.overpasses(state.s - 14, state.s + 14); state.inTunnel = path.inTunnel(state.s, 12); state.tunnel = damp(state.tunnel, op.length || state.inTunnel ? 1 : 0, 10, dt);
}
let laneT = 0, laneX = num('x', 1.85);
function autoLane() { // pick the clearest lane
  if (Q.has('x')) return num('x'); if (state.t < laneT) return laneX; laneT = state.t + .6; let best = -1;
  for (const l of ROAD.LANES) { let gap = 200; for (const c of cars()) if (Math.abs(c.x - l) < 2.2 && c.s > state.s - 6) gap = Math.min(gap, c.s - state.s); gap -= Math.abs(l - laneX) * 3; if (gap > best) { best = gap; laneX = l; } } return laneX;
}
const cars = () => M.traffic?.vehicles || [];
function addScore(v) { state.score += v * state.combo; }
function crash() {
  if (invuln > 0 || state.phase !== 'ride' || AUTO) return;
  state.phase = 'crash'; crashT = 2.2; shake = 2.2; state.combo = 1; each('event', 'crash');
}
function interactions(dt) {
  invuln -= dt; comboT -= dt; if (comboT <= 0 && state.combo > 1) { state.combo = 1; each('event', 'comboLost'); }
  if (state.phase !== 'ride') return;
  for (const c of cars()) {
    const ds = c.s - state.s, dx = Math.abs(c.x - state.x) - c.width / 2 - .38, hl = c.len / 2 + .95;
    if (Math.abs(ds) < hl && dx < 0) { if (invuln <= 0) { crash(); return; } }
    if (Math.abs(ds) < hl && dx < 1.15 && !c._near && state.speed - c.speed > 6) {
      c._near = 1; state.nearMiss++; state.combo = Math.min(10, state.combo + 1); comboT = 4.5;
      const pts = Math.round(100 * (1.6 - dx)); addScore(pts); each('event', 'nearMiss', { gap: dx, points: pts * state.combo, side: Math.sign(c.x - state.x), kind: c.kind });
    }
    if (Math.abs(ds) > 60) c._near = 0;
  }
  const rs = M.rivals?.riders || [];
  for (const r of rs) if (Math.abs(r.s - state.s) < 1.9 && Math.abs(r.x - state.x) < .75) { const d = Math.sign(state.x - r.x) || 1; state.xv += d * 3; shake = Math.max(shake, .6); r.bump?.(-d); each('event', 'bump'); }
  if (live()) state.raceTime = Math.max(0, ctx.net.T()); else state.raceTime += dt; // friends share one clock
  if (state.mode === 'race') {
    let p = 1, n = 1; const field = state.racers; if (live()) { for (const o of ctx.net.remotes) if (o.in) { n++; o.ahead = o.finish > 0 || o.s > state.s + (o.ahead ? -2 : 2); if (o.ahead) p++; } } else { n += rs.length; for (const r of rs) if (r.s > state.s) p++; } state.racers = n;
    if (n !== field) state.position = p; // somebody left or came in: not an overtake
    if (p !== state.position) { each('event', p < state.position ? 'overtake' : 'overtaken', { position: p }); if (p < state.position) addScore(500); state.position = p; }
    if (state.dist >= state.raceLen) { state.phase = 'finish'; each('event', 'finish', { position: p, time: state.raceTime, score: Math.round(state.score) }); }
  }
}

/* ---------- POV camera: helmet cam, the only view ---------- */
export const POV = { pos: new THREE.Vector3(0, 1.44, 0.06), pitch: -0.471, fov: 72 };
ctx.POV = POV;
const camL = new THREE.Vector3(), eul = new THREE.Euler(0, 0, 0, 'YXZ'), qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), v3 = new THREE.Vector3(), look = new THREE.Vector3(), m4 = new THREE.Matrix4();
const rearPivot = new THREE.Vector3(0, 0, .72);
let headX = 0, headY = 0, headPitch = 0, yawLook = 0;
const dbgCam = Q.get('cam')?.split(',').map(Number);
function pose(dt) {
  const t = state.t, sp = state.speed, vib = (state.rpm / 14000) * .0006 + sp * .000014;
  const buzz = Math.sin(t * 91) * vib, bump = (Math.sin(t * 17.3) + Math.sin(t * 29.7 + 1)) * sp * .00003;
  path.pos(state.s, state.x, 0, bikeRoot.position);
  const yaw = -path.heading(state.s) - Math.atan2(state.xv, Math.max(sp, 6)) * .8;
  eul.set(Math.atan(path.grade(state.s)), yaw, 0); qA.setFromEuler(eul);           // road frame
  // bike: lean about the ground line, wheelie about the rear contact patch
  eul.set(state.wheelie, 0, -state.lean, 'ZYX'); qB.setFromEuler(eul);
  bikeRoot.quaternion.copy(qA).multiply(qB);
  v3.copy(rearPivot).applyQuaternion(qB); bikeRoot.position.add(look.set(-v3.x, -v3.y, rearPivot.z - v3.z).applyQuaternion(qA));
  bikeRoot.updateMatrixWorld();
  steerRoot.position.y = buzz * .6 + bump;
  proxy.position.copy(bikeRoot.position); proxy.quaternion.copy(bikeRoot.quaternion);
  // rider's head: lags the bike, tucks under power, looks into the corner
  headX = damp(headX, state.lean * .055 + state.steer * .02, 5, dt); headY = damp(headY, -smooth(40, 85, sp) * .05, 3, dt);
  headPitch = damp(headPitch, clamp(-state.accel * .0028, -.025, .045) - state.wheelie * .55 + state.throttle * .008, 5, dt); yawLook = damp(yawLook, state.lean * .1 + state.steer * .015, 4, dt);
  shake = Math.max(0, shake - dt * 1.8); const sh = shake * shake * .02;
  camL.set(POV.pos.x + headX + (Math.sin(t * 47) * sh), POV.pos.y + headY + buzz + bump * 1.6 + Math.sin(t * 61) * sh, POV.pos.z + clamp(state.accel * .0035, -.04, .035));
  if (dbgCam) {
    camera.position.set(dbgCam[0], dbgCam[1], dbgCam[2]).applyMatrix4(bikeRoot.matrixWorld);
    camera.up.set(0, 1, 0); camera.lookAt(look.set(dbgCam[3], dbgCam[4], dbgCam[5]).applyMatrix4(bikeRoot.matrixWorld)); camera.fov = num('fov', 45);
  } else {
    camera.position.copy(camL).applyMatrix4(bikeRoot.matrixWorld);
    eul.set(POV.pitch + headPitch + Math.sin(t * 53) * sh, -yawLook, state.lean * .22 + Math.sin(t * 2.1) * .002 * Math.min(1, sp / 30), 'YXZ'); qB.setFromEuler(eul); // head stays ~22% more upright than the bike
    camera.quaternion.copy(bikeRoot.quaternion).multiply(qB);
    camera.fov = damp(camera.fov, POV.fov + smooth(25, 85, sp) * 7, 3, dt);
  }
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}

/* ---------- resolution: adaptive for fanless MacBook Air ---------- */
const MAX_SCALE = Math.min(devicePixelRatio, mobile ? clamp(Math.sqrt(1.9e6 / (innerWidth * innerHeight)), 1.25, 2) : 1.5), FLOOR = Math.min(devicePixelRatio, mobile ? 1.25 : 1.15); // never softer than this, however busy the machine is
 let scale = MAX_SCALE, ceil = MAX_SCALE, slow = 0, fast = 0;
// phones: everything in landscape. Only the two forms with a text field stay upright, because the phone's keyboard does
const lying = (W, H) => mobile && H > W && !(state.phase === 'menu' && ['join', 'create'].includes(M.ui?.screen));
/* graphics setting. auto: measured at the start and adjusted while riding. The others stay exactly as chosen */
const DPR = devicePixelRatio, SHADOW = mobile ? 1536 : 2048, GFX = { // sharpness, effects (post.js level), shadow detail
  low: [DPR > 1 ? 1 : .8, 0, 1024], medium: [Math.min(DPR, mobile ? 1.5 : 1.25), 1, 1536], high: [Math.min(DPR, mobile ? 2 : 1.5), 3, 2048], ultra: [DPR > 1 ? Math.min(DPR, mobile ? 2.5 : 2) : 1.3, 3, 4096] };
let picked = [MAX_SCALE, 3]; // what auto measured
function setGraphics(id, keep = true) {
  const G = GFX[id]; state.gfx = G ? id : 'auto'; if (keep) try { localStorage.setItem('redline-boys:graphics', state.gfx); } catch { /* private mode */ }
  const [s, l, m] = G || [...picked, SHADOW]; scale = s; ceil = G || mobile ? s : MAX_SCALE; slow = fast = 0; M.post?.setLevel?.(l, !!G, mobile ? l : 3); M.sky?.setShadow?.(m); resize(); each('setGraphics', state.gfx);
}
ctx.actions.setGraphics = setGraphics;
view.sync = () => { if (lying(innerWidth, innerHeight) !== view.rot) resize(); };
function resize() {
  const W = innerWidth, H = innerHeight; view.ride = state.phase !== 'menu' && state.phase !== 'garage'; view.rot = lying(W, H); view.w = view.rot ? H : W; view.h = view.rot ? W : H; const { w, h } = view;
  const d = document.documentElement; if (d.classList.contains('rot') !== view.rot) d.classList.toggle('rot', view.rot); if (view.rot) { d.style.setProperty('--vw', w + 'px'); d.style.setProperty('--vh', h + 'px'); }
  renderer.setPixelRatio(scale); renderer.setSize(w, h, false); camera.aspect = w / h; M.post?.setSize?.(w, h, scale);
}
addEventListener('resize', resize); if (mobile) addEventListener('orientationchange', () => setTimeout(resize, 250)); resize();
let acc = 0, frames = 0; state.fps = 60;
function adapt(raw) {
  acc += raw; if (++frames < 45) return; const ms = acc / frames * 1000; acc = 0; frames = 0; state.fps = 1000 / ms; if (AUTO || document.hidden || state.gfx !== 'auto') return;
  // changing resolution costs a hitch, so only react to sustained load, and climb back only while nobody is riding
  if (state.hz === 30 && ms < 24) state.hz = 60; // low power mode was switched off, or the start was just busy
  const step = 1000 / (state.hz || 60); if (ms > step * 1.23) { fast = 0; if (++slow >= 5 && scale > FLOOR) { ceil = Math.max(FLOOR, scale * .97); scale = Math.max(FLOOR, scale * .92); slow = 0; resize(); } }
  else { slow = 0; if (ms < step * 1.044) fast++; if (fast > 8 && state.phase !== 'ride' && scale < ceil - .01) { scale = Math.min(ceil, scale * 1.12); fast = 0; resize(); } }
}

/* ---------- loop ---------- */
let last = performance.now(), avgDt = 1 / 60, owed = 0;
function pace(raw) { // timer jitter reads as judder at 150 mph: move by the average frame and pay back any drift slowly
  if (raw > avgDt * 1.6 || raw < avgDt * .4) { avgDt += (raw - avgDt) * .04; owed = 0; return raw; }
  avgDt += (raw - avgDt) * .04; owed += raw - avgDt; const pay = clamp(owed * .1, -.0008, .0008); owed -= pay; return avgDt + pay;
}
function frame(now) {
  requestAnimationFrame(frame);
  const raw = Math.max(0, Math.min(.1, (now - last) / 1000)); last = now; adapt(raw);
  if (raw > 1 / 20 && live() && state.phase !== 'paused') { const g = window.__game, q = g.noRender; g.noRender = true; tick(raw - 1 / 20); g.noRender = q; } // friends' clocks do not wait for a slow frame
  tick(pace(Math.min(raw, 1 / 20)));
}
function tick(dt) {
  if (garageOn) { state.t += dt; ctx.net?.update?.(dt, state); M.garage.render(dt, state); return; }
  if (state.phase === 'paused') { ctx.net?.update?.(dt, state); each('paused', dt); render(0); return; }
  state.t += dt;
  if (state.phase === 'countdown') { const b = Math.ceil(countdown); if (live()) countdown = -ctx.net.T(); else countdown -= dt; const n = Math.ceil(countdown); if (n !== b && n > 0 && n <= 3) each('event', 'count', { n }); if (countdown <= 0) { state.phase = 'ride'; each('event', 'go'); } }
  if (state.phase === 'crash') { crashT -= dt; if (crashT <= 0) { state.phase = 'ride'; state.speed = 14; state.gear = 1; state.xv = 0; let best = 1.85, gap = -1; for (const l of ROAD.LANES) { let g = 999; for (const c of cars()) if (Math.abs(c.x - l) < 2) g = Math.min(g, Math.abs(c.s - state.s)); if (g > gap) { gap = g; best = l; } } state.x = best; invuln = 3; each('event', 'respawn'); } }
  physics(dt); interactions(dt); pose(dt);
  for (const n in M) if (M[n].update) try { M[n].update(dt, state); } catch (e) { if (!M[n]._err) { M[n]._err = 1; console.error(`[${n}.update]`, e); } }
  render(dt);
}
function render(dt) {
  if (window.__game.noRender) return;
  renderer.info.reset();
  if (M.post) M.post.render(dt, state);
  else { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.autoClear = true; renderer.render(scene, camera); renderer.autoClear = false; renderer.clearDepth(); renderer.render(bikeScene, camera); renderer.autoClear = true; }
}
setTheme(state.theme); each('setBike', state.bike); each('reset', state);
if (AUTO) { state.phase = 'ride'; state.speed = num('speed', 42); state.gear = 5; each('event', 'go'); state.t = 0; const t0 = performance.now(); for (let i = 0; i < num('warm', 30); i++) { const a = performance.now(); tick(1 / 60); if (Q.has('prof') && i < 4) console.log('[prof] tick', i, Math.round(performance.now() - a)); } if (Q.has('prof')) console.log('[prof] warm total', Math.round(performance.now() - t0)); } else each('event', 'menu');
resize(); tick(1 / 60);
if (!AUTO) { // visit the city and the first tunnel once so their shaders are ready before anyone rides there
  const hold = state.s;
  for (const at of [300, path.tunnels(0, 1e4)[0].a - 70]) { window.__game.noRender = true; state.s = at; for (let i = 0; i < 20; i++) tick(1 / 60); window.__game.noRender = false; for (let i = 0; i < 3; i++) tick(1 / 60); }
  window.__game.noRender = true; state.s = hold; state.speed = 0; each('reset', state); for (let i = 0; i < 14; i++) tick(1 / 60);
  window.__game.noRender = false; tick(1 / 60);
  // pick the resolution now, behind the boot screen, from real GPU timings, so it does not have to change during a ride
  const gl = renderer.getContext(), px = new Uint8Array(4), cost = () => { const a = []; for (let i = 0; i < 9; i++) { const t0 = performance.now(); tick(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); a.push(performance.now() - t0); } return a.slice(2).sort((x, y) => x - y)[mobile ? 1 : 3]; };
  if (mobile) { // sharpness first, then reflections, then contact shading. The menu may be upright: the number of pixels is the same
    window.__game.noRender = true; const hz = await new Promise(ok => { const a = []; let p = 0; const f = t => { if (p) a.push(t - p); p = t; if (a.length < 14) requestAnimationFrame(f); else ok(1000 / a.sort((x, y) => x - y)[2]); }; requestAnimationFrame(f); setTimeout(() => ok(60), 900); }); window.__game.noRender = false;
    state.hz = hz < 45 ? 30 : 60; const budget = state.hz === 30 ? 27 : 13.5;
    const use = (s, l) => { scale = ceil = Math.min(MAX_SCALE, s); M.post?.setLevel?.(l); resize(); }; let first = 0, c = 0;
    for (const [s, l] of [[2, 3], [1.75, 3], [1.5, 3], [1.5, 2], [1.35, 2], [1.35, 1], [1.25, 1], [1.25, 0]]) { if (s > MAX_SCALE + .2) continue; use(s, l); c = cost(); first ||= c; if (c < budget) break; }
    if (c >= budget && c > first * .7) use(1.5, 3); // a plainer picture was hardly faster: the phone is busy with something else, so keep the good one
  } else for (const s of [1.5, 1.38, 1.25]) { scale = Math.min(MAX_SCALE, s); resize(); if (cost() < 14.2) break; }
  picked = [scale, M.post?.level ?? 3]; let g = null; try { g = localStorage.getItem('redline-boys:graphics'); } catch { /* private mode */ } if (GFX[g]) { setGraphics(g, false); tick(1 / 60); }
}
if (ctx.net?.on) { // the host pressed Start: everybody goes to the grid
  ctx.net.on('game', () => { const g = ctx.net.game; if (g && g.grid.includes(ctx.net.myId)) start({ mode: g.mode, theme: g.theme, net: true }); });
}
document.getElementById('boot').classList.add('off');
if (mobile) canvas.addEventListener('webglcontextlost', () => { const b = document.getElementById('boot'); b.textContent = 'The phone cleared the picture. Tap to load it again.'; b.classList.remove('off'); b.onclick = () => location.reload(); }); // happens after a long time in the background
Object.assign(window.__game, { tick, M, POV }); window.__ready = true; document.title += ''; requestAnimationFrame(frame); if (Q.has('garage')) garage(true);
