// Live TFT instrument + shift lights. Static art is pre-rendered per palette; a redraw is a handful of drawImage/fill calls,
// capped at 30 fps and skipped when nothing visible changed. About 130 px wide in play, so: few, bold elements.
import * as THREE from 'three';
import { clamp, lerp, damp } from './util.js';

const W = 768, H = 440, MAX = 14000, RED = 12800, X0 = 30, X1 = 690;
const FONT = '"Helvetica Neue","Arial",sans-serif', TAU = Math.PI * 2;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const PAL = {
  day: { bg: ['#e9eef1', '#c3ccd2'], ink: '#07090b', sub: '#3d4850', off: '#a3adb4', band: ['#0a3fae', '#0b62d6', '#0a86e6', '#0aa0ee'], gear: '#0650c8', red: '#e0120c', redOff: '#dc8f8a', thr: '#07993a', brk: '#e0120c', line: '#07090b' },
  dark: { bg: ['#0a1017', '#010203'], ink: '#f6fafc', sub: '#93a7b2', off: '#20282d', band: ['#0a4fc0', '#0f7fe0', '#1badea', '#4fdcf5'], gear: '#45d8f2', red: '#ff2a1c', redOff: '#7a1410', thr: '#25d366', brk: '#ff2a1c', line: '#f6fafc' },
};

// another bike: same layout, its own colours. Day tones are darkened and night tones lifted until they read against the panel
const hexOf = c => '#' + c.getHexString(), lum = c => .2126 * c.r + .7152 * c.g + .0722 * c.b;
const deep = (h, l) => { const c = new THREE.Color(h), y = lum(c); return y > l ? c.multiplyScalar(l / y) : c; }, lift = (h, l) => { const c = new THREE.Color(h), w = new THREE.Color(1, 1, 1); for (let i = 0; i < 12 && lum(c) < l; i++) c.lerp(w, .12); return c; };
function palettes(S) {
  if (S.pattern === 'stock') return PAL; const C = new THREE.Color(S.dash), hot = C.r > .8 && C.g < .3 && C.b < .3, red = hot ? '#ffffff' : null, k = (h, a) => hexOf(deep(h, a)), n = (h, a, m = 1) => hexOf(lift(h, a).multiplyScalar(m)), wash = (h, a) => hexOf(new THREE.Color(h).lerp(C, a));
  return {
    day: { ...PAL.day, bg: [wash('#e9eef1', .06), wash('#c3ccd2', .12)], band: [k(S.dash, .035), k(S.dash, .075), k(S.dash, .12), k(S.dash, .17)], gear: k(S.dash, .095) },
    dark: { ...PAL.dark, bg: [hexOf(C.clone().multiplyScalar(.022)), '#010203'], off: hexOf(new THREE.Color('#20282d').lerp(C, .035)), sub: wash('#93a7b2', .18), band: [n(S.dash, .02, .16), n(S.dash, .05, .38), n(S.dash, .15, .75), n(S.col.accent, .40)], gear: n(S.dash, .30), ...(red && { red, redOff: '#8d8d92', thr: '#ffb04a', brk: '#ff2a1c' }) },
  };
}

/* rev band: thin and flat on the left, climbing and fattening to the right */
const ease = t => .62 * t * t * (3 - 2 * t) + .38 * t;
const bx = t => lerp(X0, X1, t), top = t => lerp(330, 78, ease(t)), thick = t => lerp(18, 92, Math.pow(t, .9));
function band(g, a = 0, b = 1) {
  g.beginPath();
  for (let i = 0; i <= 60; i++) { const t = lerp(a, b, i / 60); g.lineTo(bx(t), top(t)); }
  for (let i = 60; i >= 0; i--) { const t = lerp(a, b, i / 60); g.lineTo(bx(t), top(t) + thick(t)); }
  g.closePath();
}

/* our own numerals: centre lines on a 60 x 100 cell. Round bowls against flat, chiselled tops, so no digit can pass for a letter */
const GLYPH = [
  'M30 9C46 9 51 18 51 33V67C51 82 46 91 30 91C14 91 9 82 9 67V33C9 18 14 9 30 9Z', 'M11 27L35 10V100', 'M8 32C8 16 16 9 30 9C44 9 51 17 51 29C51 43 43 52 12 91H56',
  'M6 9H49L27 41C43 40 51 50 51 65C51 82 43 91 28 91C16 91 9 85 6 74', 'M40 100V9L8 69H58', 'M53 9H17L12 49C18 42 24 39 31 39C45 39 51 49 51 64C51 82 43 91 28 91C16 91 9 85 6 74',
  'M45 5L15 49C10 56 9 60 9 66C9 83 17 91 30 91C43 91 51 83 51 66C51 50 43 42 30 42C23 42 17 45 13 51', 'M4 9H51L22 100',
  'M30 9C43 9 49 16 49 27C49 39 42 46 30 46C18 46 11 39 11 27C11 16 17 9 30 9ZM30 46C44 46 51 54 51 68C51 83 44 91 30 91C16 91 9 83 9 68C9 54 16 46 30 46Z',
  'M15 95L45 51C50 44 51 40 51 34C51 17 43 9 30 9C17 9 9 17 9 34C9 50 17 58 30 58C37 58 43 55 47 49',
];
function digits(w, h, sw, color) { // atlas of 0-9
  const pad = 8, sl = .15, cw = Math.ceil(w + h * sl + pad * 2), ch = h + pad * 2, c = mk(cw * 10, ch), g = c.getContext('2d');
  g.strokeStyle = color; g.lineJoin = 'miter'; g.miterLimit = 3; g.lineCap = 'butt';
  for (let d = 0; d < 10; d++) {
    const p = new Path2D(); p.addPath(new Path2D(GLYPH[d]), new DOMMatrix([w / 60, 0, -sl * h / 100, h / 100, cw * d + pad + h * sl, pad]));
    g.save(); g.beginPath(); g.rect(cw * d, pad, cw, h); g.clip(); g.lineWidth = sw; g.stroke(p); g.restore();
  }
  return { c, cw, ch, pad };
}
const put = (g, a, d, x, y) => g.drawImage(a.c, a.cw * d, 0, a.cw, a.ch, x - a.pad, y - a.pad, a.cw, a.ch);
function wing(g, x, y, s) { // VANTA mark: a flat V with swept blades
  g.beginPath(); g.moveTo(x - 60 * s, y - 9 * s); g.lineTo(x - 12 * s, y - 5 * s); g.lineTo(x, y + 9 * s); g.lineTo(x + 12 * s, y - 5 * s); g.lineTo(x + 60 * s, y - 9 * s);
  g.lineTo(x + 15 * s, y + 2 * s); g.lineTo(x, y + 19 * s); g.lineTo(x - 15 * s, y + 2 * s); g.closePath(); g.fill();
}
const LX = 400, LY = 432, LR = 84, la = d => -Math.PI / 2 + clamp(d, -60, 60) * Math.PI / 180 * 1.25; // lean arc

function skin(P) { // everything static for one palette
  const bg = mk(W, H), g = bg.getContext('2d'), l = g.createLinearGradient(0, 0, 0, H); P.bg.forEach((c, i) => l.addColorStop(i, c)); g.fillStyle = l; g.fillRect(0, 0, W, H);
  band(g); g.fillStyle = P.off; g.fill(); band(g, RED / MAX, 1); g.fillStyle = P.redOff; g.fill();
  g.strokeStyle = P.line; g.lineWidth = 7; g.beginPath(); for (let i = 0; i <= 80; i++) g.lineTo(bx(i / 80), top(i / 80) - 7); g.stroke();
  g.textAlign = 'right'; g.font = `italic 900 42px ${FONT}`;
  for (let k = 2; k <= 14; k += 2) { const t = k / 14, x = bx(t), y = top(t); g.strokeStyle = g.fillStyle = k > 12 ? P.red : P.line; g.lineWidth = 7; g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x, y - 22); g.stroke(); if (k > 7 && k < 14) g.fillText(k, x - 6, y - 22); }
  g.fillStyle = P.sub; g.textAlign = 'left'; g.font = `italic 900 34px ${FONT}`; g.fillText('MPH', 342, 100);
  g.lineWidth = 11; g.strokeStyle = P.off; g.beginPath(); g.arc(LX, LY, LR, la(-60), la(60)); g.stroke();
  g.fillStyle = P.sub; for (const d of [-45, -30, 30, 45]) { const a = la(d); g.beginPath(); g.arc(LX + Math.cos(a) * (LR + 14), LY + Math.sin(a) * (LR + 14), 3.5, 0, TAU); g.fill(); }
  g.fillStyle = P.off; g.fillRect(710, 190, 18, 226); g.fillRect(738, 190, 18, 226);
  const fillOf = stops => { const c = mk(W, H), q = c.getContext('2d'), m = q.createLinearGradient(X0, 0, X1, 0); stops.forEach((s, i) => m.addColorStop(i / (stops.length - 1), s)); band(q); q.fillStyle = m; q.fill(); return c; };
  return { P, bg, fill: fillOf(P.band), fillRed: fillOf([P.red, P.red]), big: digits(92, 142, 25, P.ink), gear: digits(96, 152, 27, P.gear), gearR: digits(96, 152, 27, P.red) };
}

export async function create(ctx) {
  const { bikeRoot } = ctx, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const skins = { day: skin(PAL.day), dark: skin(PAL.dark), pal: PAL }; let S = skins.day;
  let name = 'VANTA RR'; const splash = mk(W, H), drawSplash = tone => { const g = splash.getContext('2d'); g.fillStyle = '#020304'; g.fillRect(0, 0, W, H); g.fillStyle = '#f6fafc'; wing(g, W / 2, 170, 3.4); g.textAlign = 'center'; g.font = `italic 900 84px ${FONT}`; g.fillText(name, W / 2, 330); if (tone) { g.fillStyle = tone; g.fillRect(W / 2 - 150, 362, 300, 8); } }; drawSplash();
  const cv = mk(W, H), g = cv.getContext('2d', { alpha: false }), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;

  /* ---- meshes ---- */
  // additive light that leaves the cockpit pass's coverage alpha alone (post composites it premultiplied)
  const ADD = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, depthWrite: false, fog: false };
  const root = new THREE.Group(); root.position.set(0, 1.03, -.58); root.rotation.x = -.75; bikeRoot.add(root);
  const geo = new THREE.PlaneGeometry(.205, .118), mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false });
  const screen = new THREE.Mesh(geo, mat); screen.position.z = .002; root.add(screen);
  // cover glass: black additive sheet showing only the environment. Sun, street and tunnel lamps are dropped so no hotspot can hide the numbers
  const glassM = new THREE.MeshStandardMaterial({ color: 0, roughness: .12, metalness: 0, envMapIntensity: .5, ...ADD });
  glassM.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular = vec3(0.); reflectedLight.indirectSpecular = min(reflectedLight.indirectSpecular, vec3(.12));'); };
  const glass = new THREE.Mesh(geo, glassM); glass.position.z = .0035; glass.renderOrder = 2; root.add(glass);
  // ghost of the display in the windscreen, upside down as in a real reflection
  const gg = new THREE.PlaneGeometry(.17, .075, 1, 4), uv = gg.attributes.uv, col = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) { const v = uv.getY(i), f = Math.sin(v * Math.PI) ** .7; uv.setY(i, 1 - v); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = f; }
  gg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ghostMat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, toneMapped: false, ...ADD });
  const ghost = new THREE.Mesh(gg, ghostMat); ghost.position.set(.055, 1.148, -.672); ghost.rotation.set(-.62, -.16, -.1); ghost.renderOrder = 6; bikeRoot.add(ghost);
  // shift lights: one strip, the shader cuts it into 12 lenses. uOn = lit count, uFlash = all blue
  const led = { uOn: { value: 0 }, uFlash: { value: 0 }, uGain: { value: 5 } };
  const leds = new THREE.Mesh(new THREE.PlaneGeometry(.180, .0066), new THREE.ShaderMaterial({ uniforms: led, toneMapped: false, fog: false,
    vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vU; uniform float uOn,uFlash,uGain; void main(){
      float x=vU.x*12., i=floor(x); vec2 q=vec2(fract(x)-.5,vU.y-.5)*vec2(1.,.44); vec2 e=abs(q)-vec2(.26,.08); float d=length(max(e,0.))+min(max(e.x,e.y),0.)-.10, w=fwidth(x)*.8+1e-4;
      float lens=1.-smoothstep(-w,w,d); vec3 c=i<5.?vec3(.04,1.,.16):i<8.?vec3(1.,.42,.02):vec3(1.,.03,.02); c=mix(c,vec3(.05,.22,1.),uFlash);
      float on=max(uFlash,step(i+.5,uOn)), hot=1.-smoothstep(-.2,.02,d);
      gl_FragColor=vec4(mix(vec3(.004),mix(c*.02+.012,c*uGain*(.55+.45*hot)+uGain*.10*hot,on),lens),1.); }` }));
  leds.position.set(0, .0672, .0079); root.add(leds);
  // display light spilling on the clamp, tank and gloves: one short-range, shadowless lamp
  const spill = new THREE.PointLight(0x9fdcff, 0, .75, 2); spill.position.set(0, 1.085, -.50); bikeRoot.add(spill);

  /* ---- live values ---- */
  const look = (dark, lvl, gh, gain, gl, env) => { S = dark ? skins.dark : skins.day; dirty = true; mat.color.setScalar(lvl); ghostMat.color.setScalar(gh); led.uGain.value = gain; glow = gl; glassM.envMapIntensity = env; };
  let day = true, inT = false, glow = 0, boot = -1, acc = 1, dirty = true, tT = 0, gearA = 1, gearOld = 1, gearDir = 1, lean = 0, maxL = 0, maxR = 0;
  let pPx = -1, pMph = -1, pGear = 0, pFlash = false, pMin = -1, pLean = 99, pThr = -1, pBrk = -1, pProg = -1, pMode = '', sClock = '', sLeft = '';
  const now = new Date(), COLD = new THREE.Color(0x9fdcff), HOT = new THREE.Color(0xff5a48);
  function draw(px, mph, gear, over, splashA, thr, brk, ln, prog) {
    const P = S.P; g.globalAlpha = 1; g.drawImage(S.bg, 0, 0);
    // race: distance bar with a rider marker; free ride: clock and name
    g.font = `italic 900 38px ${FONT}`;
    if (prog >= 0) {
      g.fillStyle = P.off; g.fillRect(30, 15, 540, 14); g.fillStyle = P.gear; g.fillRect(30, 15, 540 * prog, 14); g.fillStyle = P.ink; const m = 30 + 540 * prog; g.beginPath(); g.moveTo(m - 13, 6); g.lineTo(m + 13, 6); g.lineTo(m, 38); g.closePath(); g.fill();
      for (let i = 0; i < 8; i++) if ((i + (i >> 2)) & 1) g.fillRect(558 + (i & 3) * 6, 11 + (i >> 2) * 11, 6, 11);
      g.textAlign = 'right'; g.fillText(sLeft, 756, 36);
    } else { g.textAlign = 'left'; g.fillStyle = P.ink; g.fillText(sClock, 30, 38); g.textAlign = 'right'; g.fillStyle = P.gear; g.fillText(name, 752, 38); }
    if (px > X0 + 1) { g.drawImage(over ? S.fillRed : S.fill, 0, 0, px, H, 0, 0, px, H); const t = (px - X0) / (X1 - X0); g.fillStyle = P.ink; g.fillRect(px - 9, top(t) - 3, 9, thick(t) + 6); }
    const h = mph / 100 | 0, d = (mph / 10 | 0) % 10; if (h) put(g, S.big, h, 14, 62); if (h || d) put(g, S.big, d, 116, 62); put(g, S.big, mph % 10, 218, 62);
    // gear slides like a drum counter
    const e = 1 - (1 - gearA) ** 3; g.save(); g.beginPath(); g.rect(552, 246, 150, 172); g.clip();
    if (e < 1) { g.globalAlpha = 1 - e; put(g, S.gear, gearOld, 564, 256 - e * 150 * gearDir); g.globalAlpha = 1; }
    put(g, over ? S.gearR : S.gear, gear, 564, 256 + (1 - e) * 150 * gearDir); g.restore();
    // throttle and brake
    g.fillStyle = P.thr; g.fillRect(710, 416 - 226 * thr, 18, 226 * thr); g.fillStyle = P.brk; g.fillRect(738, 416 - 226 * brk, 18, 226 * brk);
    // lean: arc fills from upright toward the lean side, red hooks mark the biggest lean each way
    const a0 = -Math.PI / 2, a = la(ln); g.lineWidth = 15; g.strokeStyle = Math.abs(ln) > 42 ? P.red : P.gear; if (ln) { g.beginPath(); g.arc(LX, LY, LR, Math.min(a0, a), Math.max(a0, a)); g.stroke(); }
    g.strokeStyle = P.red; g.lineWidth = 6; for (const m of [-maxL, maxR]) if (m) { const b = la(m), c = Math.cos(b), q = Math.sin(b); g.beginPath(); g.moveTo(LX + c * (LR - 12), LY + q * (LR - 12)); g.lineTo(LX + c * (LR + 16), LY + q * (LR + 16)); g.stroke(); }
    g.save(); g.translate(LX, LY); g.rotate(a + Math.PI / 2); g.fillStyle = P.ink; g.beginPath(); g.moveTo(0, -LR - 11); g.lineTo(8, -LR + 16); g.lineTo(-8, -LR + 16); g.closePath(); g.fill(); g.restore();
    g.textAlign = 'center'; g.fillStyle = P.ink; g.font = `italic 900 56px ${FONT}`; g.fillText(Math.abs(ln) + '°', LX + 8, LY - 4);
    g.font = `italic 900 36px ${FONT}`; g.fillStyle = P.sub; g.textAlign = 'left'; g.fillText('L ' + maxL, 32, 390); g.fillText('R ' + maxR, 28, 427);
    if (splashA > 0) { g.globalAlpha = splashA; g.drawImage(splash, 0, 0); g.globalAlpha = 1; }
    tex.needsUpdate = true;
  }
  return {
    screen,
    update(dt, st) {
      if (day && inT !== st.inTunnel > .5) { inT = !inT; inT ? look(true, 1.2, .13, 3.5, .012, .3) : look(false, .95, .035, 7, 0, .35); } // auto night mode inside tunnels
      acc += dt; if (boot >= 0) boot += dt; if (gearA < 1) { gearA = Math.min(1, gearA + dt / .2); dirty = true; }
      let rpm = clamp(st.rpm, 0, MAX), mph = Math.min(299, Math.round(st.mph)), sp = 0;
      const over = rpm > RED && boot < 0;
      if (boot >= 0) { // logo, then needle sweep up and back, then live
        const q = clamp((boot - .55) / 1.15, 0, 1), sw = Math.sin(q * Math.PI); sp = clamp((.75 - boot) * 5, 0, 1); dirty = true;
        if (q < 1) { rpm = Math.max(sw * MAX, q > .5 ? rpm : 0); mph = Math.round(sw * 299); } else boot = -1;
      }
      // shift lights run every frame; the blue flash means a shift is due, so top gear just holds red
      const due = over && st.gear < 6, blink = due ? (calm ? 1 : (st.t * 11 | 0) % 2) : 0;
      led.uFlash.value = blink; led.uOn.value = due && !blink ? 0 : Math.ceil(clamp((rpm - 7600) / (RED - 7600), 0, 1) * 12);
      spill.color.copy(COLD).lerp(HOT, over ? .6 : 0); spill.intensity = glow * (over ? 1.5 : 1);
      lean = damp(lean, st.lean * 180 / Math.PI, 14, dt);
      if (acc < 1 / 31) return;
      tT -= acc; if (tT <= 0) { tT = 1; now.setTime(Date.now()); const m = now.getHours() * 60 + now.getMinutes(); if (m !== pMin) { pMin = m; sClock = `${m / 60 | 0}:${String(m % 60).padStart(2, '0')}`; dirty = true; } }
      const ln = Math.round(lean); if (st.phase === 'ride' && st.speed > 6 && Math.abs(ln) < 61) { if (-ln > maxL) maxL = -ln; if (ln > maxR) maxR = ln; }
      const race = st.mode === 'race', prog = race ? Math.round(clamp(st.dist / st.raceLen, 0, 1) * 200) / 200 : -1;
      if (st.mode !== pMode) { pMode = st.mode; dirty = true; }
      if (st.gear !== pGear) { if (pGear) { gearOld = pGear; gearDir = st.gear > pGear ? 1 : -1; gearA = calm ? 1 : 0; } pGear = st.gear; dirty = true; }
      const px = Math.round(lerp(X0, X1, rpm / MAX) / 3) * 3, thr = Math.round(st.throttle * 16) / 16, brk = Math.round(st.brake * 16) / 16;
      if (!dirty && px === pPx && mph === pMph && over === pFlash && ln === pLean && thr === pThr && brk === pBrk && prog === pProg) { acc = 0; return; }
      if (race) sLeft = `${(Math.max(0, st.raceLen - st.dist) / 1609.34).toFixed(1)} mi`;
      pPx = px; pMph = mph; pFlash = over; pLean = ln; pThr = thr; pBrk = brk; pProg = prog; dirty = false; acc = 0; draw(px, mph, st.gear, over, sp, thr, brk, ln, prog);
    },
    setBike(B) {
      const was = S === skins.dark, P = palettes(B); if (P !== skins.pal) { skins.day = skin(P.day); skins.dark = skin(P.dark); skins.pal = P; } S = was ? skins.dark : skins.day;
      name = B.name; drawSplash(P === PAL ? '' : P.dark.gear); COLD.set(P === PAL ? 0x9fdcff : B.dash); if (P !== PAL) COLD.lerp(HOT.clone().setRGB(1, 1, 1), .25); dirty = true;
    },
    setTheme(t) {
      day = t === 'day'; inT = false; // the panel dims with the light: white by day, dark at dusk, dark and low at night
      if (day) look(false, .95, .035, 7, 0, .35); else if (t === 'dusk') look(true, 1.7, .2, 5, .010, .5); else look(true, .95, .12, 2.6, .016, .3);
    },
    event(n) { if (n === 'start') { boot = 0; dirty = true; } },
    reset() { dirty = true; tT = 0; maxL = maxR = 0; gearA = 1; pGear = 0; },
  };
}
