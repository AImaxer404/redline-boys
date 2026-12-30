// Riding on a phone or tablet: thumb pad or tilt steering, brake, wheelie, gas (automatic or a button), full screen in landscape.
// main.js turns the picture on its side if the page is upright (ctx.view.rot); everything here is in the turned picture's own axes.
import { clamp } from './util.js';

const CSS = `
.touch{position:absolute;inset:0;opacity:0;transition:opacity .3s;-webkit-touch-callout:none}
.touch.on{opacity:1}
.touch>*{pointer-events:none;touch-action:none;-webkit-tap-highlight-color:transparent}
#ui .touch.on .hit{pointer-events:auto}
.zone{position:absolute;left:0;bottom:0;width:46%;height:68%}
.pad{position:absolute;left:calc(var(--l) + 2px);bottom:var(--b);width:176px;height:92px;border-radius:46px;background:rgba(10,11,13,.3);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.38);display:flex;align-items:center;justify-content:space-between;padding:0 14px;will-change:transform}
.pad svg{width:26px;height:26px;fill:none;stroke:#fff;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;opacity:.8}
.pad i{position:absolute;left:50%;top:50%;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgba(255,255,255,.2);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.7);will-change:transform}
.pad.dn i{background:rgba(255,255,255,.44)}
#ui .tz{position:absolute;display:grid;place-items:center;border-radius:16px;background:rgba(10,11,13,.3);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.42);font:italic 800 20px/1 var(--disp)}
#ui .tz::after{content:"";position:absolute;inset:-7px}
#ui .tz.dn{background:rgba(255,255,255,.34)}#ui .tz.gas.dn{background:var(--red)}
.tz.gas{right:var(--r);bottom:var(--b);width:88px;height:112px}
.tz.brk{right:calc(var(--r) + 102px);bottom:var(--b);width:84px;height:84px}
.tz.whl{right:calc(var(--r) + 102px);bottom:calc(var(--b) + 98px);width:84px;height:50px}
#ui .touch.auto .gas{display:none}
.touch.auto .brk{right:var(--r);width:104px;height:104px}.touch.auto .whl{right:calc(var(--r) + 118px);width:84px;height:62px}
.touch.tilt .zone,.touch.tilt .pad{display:none}
.lvl{position:absolute;left:50%;bottom:var(--b);width:120px;height:4px;margin-left:-60px;border-radius:2px;background:rgba(255,255,255,.3);display:none}.touch.tilt .lvl{display:block}
.lvl i{position:absolute;left:50%;top:-4px;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.35)}
.turn{position:absolute;left:50%;top:50%;width:230px;padding:16px 0 18px;margin:-75px 0 0 -115px;border-radius:18px;background:rgba(8,9,11,.86);pointer-events:none;transform:rotate(-90deg);text-align:center;font:italic 800 27px/1 var(--disp);opacity:0;transition:opacity .3s;text-shadow:0 1px 8px rgba(0,0,0,.8)}
.turn svg{display:block;margin:0 auto 8px;width:76px;height:76px;fill:none;stroke:#fff;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 1px 4px rgba(0,0,0,.7))}
.turn.on{opacity:1}
/* the two switches in the menu and on the pause screen */
.ctl{display:flex;gap:8px;margin-top:14px}
#ui .ctl button{flex:1 1 0;min-width:0;height:52px;padding:0 14px;border-radius:3px;background:rgba(255,255,255,.12);text-align:left}
.ctl small{display:block;color:var(--dim);font-size:14px;font-weight:500;line-height:1}.ctl b{display:block;margin-top:4px;font:italic 800 23px/1 var(--disp);white-space:nowrap}
#ui.coarse .ib{width:46px;height:46px}#ui.coarse .tools{gap:8px}
/* phone on its side: the menu and the pause screen in two columns, nothing to scroll */
@container ui (max-height:520px) and (orientation:landscape){
 #ui.coarse [data-e=menu],#ui.coarse [data-e=pause]{display:grid;grid-template-columns:minmax(0,372px) minmax(0,300px);column-gap:24px;align-content:center;background:linear-gradient(90deg,rgba(8,9,11,.92) 0,rgba(8,9,11,.8) 55%,rgba(8,9,11,.35) 100%)}
 #ui.coarse [data-e=menu]>*,#ui.coarse [data-e=pause]>*{grid-column:1;width:100%}
 #ui.coarse [data-e=menu]>h1{grid-column:1/3;font-size:56px}#ui.coarse [data-e=menu]>.lede{display:none}
 #ui.coarse [data-e=menu]>.opts{margin-top:12px}#ui.coarse [data-e=menu]>.two{grid-column:2;grid-row:3;margin:0;align-self:end}#ui.coarse [data-e=menu]>.ctl{grid-column:2;grid-row:4;margin:0;align-self:end}
 #ui.coarse [data-e=menu]>.two{margin-bottom:8px}#ui.coarse [data-e=menu]>.foot{grid-column:2;margin:8px 0 0;align-self:end;line-height:1.1}
 #ui.coarse [data-e=menu] .two .gb{height:44px;padding:0 12px}#ui.coarse .opts span{padding:9px 12px 8px}#ui.coarse [data-e=menu] .two .gb b{font-size:22px}
 #ui.coarse [data-e=pause]>.ctl{grid-column:2;grid-row:3;margin:12px 0 0;height:50px}#ui.coarse [data-e=pause]>.foot{grid-column:2;grid-row:4;margin:8px 0 0}
 #ui.coarse .crash{padding-bottom:4cqh}
}
/* Safari with its bars showing: under 300 px are left */
@container ui (max-height:345px) and (orientation:landscape){
 .tz.brk,.touch.auto .brk{width:92px;height:80px}.touch.auto .whl{right:calc(var(--r) + 104px);bottom:var(--b);height:56px}.tz.whl{bottom:calc(var(--b) + 92px);height:42px}.tz.gas{height:92px}.pad{height:78px}
 #ui.coarse .pos{font-size:46px;margin-top:4px}#ui.coarse .score{font-size:32px}#ui.coarse .meta{margin-top:4px;font-size:15px}#ui.coarse .tools{margin-top:-12px;margin-bottom:0}
 #ui.coarse [data-e=menu]>h1{font-size:38px}#ui.coarse [data-e=menu]>.opts{margin-top:7px}#ui.coarse .opts legend{margin-bottom:2px;font-size:14px;line-height:1.1}#ui.coarse .opts span{padding:7px 12px 6px}#ui.coarse .cta{height:44px;margin-top:9px}
 #ui.coarse .panel{padding-top:10px;padding-bottom:max(10px,env(safe-area-inset-bottom))}#ui.coarse [data-e=pause]>h2{font-size:44px}
}
@container ui (max-width:640px) and (orientation:landscape){#ui.coarse .opts strong{font-size:21px;white-space:nowrap}#ui.coarse [data-e=menu] .opts span{padding-left:9px;padding-right:6px}#ui.coarse [data-e=menu] .two .gb{padding:0 9px;gap:8px}#ui.coarse [data-e=menu] .two .gb b{font-size:20px}}
@container ui (max-width:700px) and (max-height:520px) and (orientation:landscape){.pad{width:156px}.tz.brk,.touch.auto .brk{width:84px;height:84px}.touch.auto .whl{right:calc(var(--r) + 98px)}}
`;
const PAD = 58, DEAD = 5, TILT = 20, TDEAD = 1.6; // px of thumb travel for full lean, px and degrees of nothing around the middle, degrees for full lean
const key = 'redline-boys:', read = k => { try { return localStorage.getItem(key + k); } catch { return null; } }, write = (k, v) => { try { localStorage.setItem(key + k, v); } catch { /* private mode */ } };

export async function create(ctx) {
  const { input, state, view } = ctx, ui = ctx.modules.ui; if (!ctx.mobile || !ui) return {};
  const { E, root, ICON } = ui, st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  E.touch.innerHTML = `<div class="zone hit"></div><div class="pad">${ICON.l}<i></i>${ICON.r}</div>
<button class="tz whl hit" data-k="wheelie" tabindex="-1">Wheelie</button><button class="tz brk hit" data-k="brake" tabindex="-1">Brake</button><button class="tz gas hit" data-k="throttle" tabindex="-1">Gas</button>
<div class="lvl"><i></i></div>`;
  root.insertAdjacentHTML('beforeend', `<div class="turn" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="10.5" y="2.5" width="8" height="14.5" rx="1.6"/><rect x="2.5" y="13" width="14.5" height="8" rx="1.6" fill="#0a0b0d" fill-opacity=".55"/><path d="M8 4.5a6 6 0 0 0-4 5M4 9.5l-1.3-2M4 9.5l2-1.2"/></svg>Turn your phone</div>`);
  const $ = s => E.touch.querySelector(s), zone = $('.zone'), pad = $('.pad'), knob = $('.pad i'), dot = $('.lvl i'), turn = root.querySelector('.turn');
  const autoGas = () => gas === 'auto'; let gas = read('gas') === 'button' ? 'button' : 'auto', steer = read('steer') === 'tilt' ? 'tilt' : 'thumb';

  /* ---- steering: one number, -1 left to 1 right ---- */
  let keysUsed = false; addEventListener('keydown', () => { keysUsed = true; }); // a tablet with a keyboard
  const lean = v => { input.left = v < 0 ? -v : 0; input.right = v > 0 ? v : 0; };
  const curve = (d, dead, full) => { const a = clamp((Math.abs(d) - dead) / (full - dead), 0, 1); return Math.sign(d) * (a * .45 + a * a * .55); };
  // along and across the picture, whichever way it is turned
  const at = e => (view.rot ? [e.clientY, view.h - e.clientX] : [e.clientX, e.clientY]);
  const box = el => { const r = el.getBoundingClientRect(); return view.rot ? [(r.top + r.bottom) / 2, view.h - (r.left + r.right) / 2] : [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; };
  let finger = null, cx = 0, home = null;
  const place = (x, y) => { pad.style.transform = x || y ? `translate(${x}px,${y}px)` : ''; };
  function move(e) { if (e.pointerId !== finger) return; const d = at(e)[0] - cx, k = clamp(d, -PAD, PAD); knob.style.transform = `translateX(${k}px)`; lean(curve(d, DEAD, PAD)); }
  function lift(e) { if (e && e.pointerId !== finger) return; finger = null; pad.classList.remove('dn'); knob.style.transform = ''; place(0, 0); lean(0); }
  zone.addEventListener('pointerdown', e => {
    if (finger !== null) return; e.preventDefault(); finger = e.pointerId; try { zone.setPointerCapture(finger); } catch { /* synthetic */ }
    place(0, 0); home = box(pad); const [x, y] = at(e); cx = home[0]; pad.classList.add('dn');
    if (Math.abs(x - home[0]) > 100 || Math.abs(y - home[1]) > 62) { const dx = Math.max(x, 96) - home[0], dy = Math.min(y, view.h - 50) - home[1]; cx = home[0] + dx; place(dx, dy); } // thumb landed elsewhere: the pad comes to it
    move(e);
  });
  zone.addEventListener('pointermove', move); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(n, lift);
  /* ---- buttons ---- */
  const btns = E.touch.querySelectorAll('.tz'), up = b => { if (!b.classList.contains('dn')) return; b.classList.remove('dn'); input[b.dataset.k] = 0; };
  btns.forEach(b => {
    b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* synthetic */ } b.classList.add('dn'); input[b.dataset.k] = 1; });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => up(b));
  });
  const release = () => { btns.forEach(up); if (finger !== null) lift(); };
  E.touch.addEventListener('contextmenu', e => e.preventDefault());
  E.touch.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); // no magnifier, no swipe back from the edge
  addEventListener('blur', release);
  addEventListener('gesturestart', e => { if (view.ride) e.preventDefault(); }); // iPhone: no pinch zoom while riding

  /* ---- tilt ---- */
  let tiltOn = false, tiltAt = 0, tiltV = 0, asked = 0;
  function onTilt(e) {
    if (e.beta === null || e.gamma === null) return; tiltAt = performance.now(); const b = e.beta * Math.PI / 180, g = e.gamma * Math.PI / 180;
    const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), a = view.rot ? 90 : ((screen.orientation?.angle ?? window.orientation ?? 0) + 360) % 360; // which way is up, seen by the phone
    const r = a === 90 ? -uy : a === 270 ? uy : a === 180 ? -ux : ux; // the same along the picture's right-hand side
    tiltV = Math.asin(clamp(-r, -1, 1)) * 180 / Math.PI;
  }
  async function tilt(on) {
    if (!on) { removeEventListener('deviceorientation', onTilt); tiltOn = false; return true; }
    if (tiltOn) return true;
    try { const D = window.DeviceOrientationEvent; if (!D) return false; if (D.requestPermission && await D.requestPermission() !== 'granted') return false; } catch { return false; }
    if (!tiltOn) { tiltOn = true; tiltAt = 0; asked = performance.now(); addEventListener('deviceorientation', onTilt); } return true;
  }
  const noTilt = () => { tilt(false); set('steer', 'thumb', false); ui.pop('N', 'Thumb steering', 'Tilt is not available here'); };

  /* ---- the two switches ---- */
  const html = `<div class="ctl"><button data-a="tSteer"><small>Steering</small><b class="cS"></b></button><button data-a="tGas"><small>Gas</small><b class="cG"></b></button></div>`;
  E.menu.querySelector('.two').insertAdjacentHTML('afterend', html); E.pause.querySelector('.foot').insertAdjacentHTML('beforebegin', html);
  function paint() { root.querySelectorAll('.cS').forEach(b => { b.textContent = steer === 'tilt' ? 'Tilt the phone' : 'Thumb'; }); root.querySelectorAll('.cG').forEach(b => { b.textContent = autoGas() ? 'Automatic' : 'Button'; }); E.touch.classList.toggle('auto', autoGas()); E.touch.classList.toggle('tilt', steer === 'tilt'); }
  function set(k, v, keep = true) { if (k === 'steer') { steer = v; lean(0); } else { gas = v; input.throttle = 0; } if (keep) write(k, v); paint(); }
  ui.act.tSteer = async () => { if (steer === 'tilt') { tilt(false); set('steer', 'thumb'); } else if (await tilt(true)) set('steer', 'tilt'); else root.querySelectorAll('.cS').forEach(b => { b.textContent = 'Tilt is blocked'; }); };
  ui.act.tGas = () => set('gas', autoGas() ? 'button' : 'auto');
  paint();

  /* ---- full screen, held in landscape, where the browser can (Android). iPhones cannot: there the picture itself is turned ---- */
  let wide = false;
  function widen() { // needs a tap
    if (steer === 'tilt' && !tiltOn && view.ride) tilt(true).then(ok => { if (!ok) noTilt(); });
    const el = document.documentElement; if (wide || document.fullscreenElement || !el.requestFullscreen) { if (document.fullscreenElement) hold(); return; }
    wide = true; try { el.requestFullscreen({ navigationUI: 'hide' }).then(hold, () => {}); } catch { /* not allowed here */ }
  }
  const hold = () => { if (document.fullscreenElement) try { screen.orientation.lock('landscape').catch(() => {}); } catch { /* not supported */ } };
  root.addEventListener('click', e => { const a = e.target.closest('[data-a]')?.dataset.a; if (a === 'mute' || a === 'gfx' || a === 'tSteer' || a === 'tGas') return; setTimeout(widen, 0); }); // after the button has done its work
  E.touch.addEventListener('pointerup', widen); // a guest did not press Ride: the host did

  let turnT = 0, kx = 0, lay = false;
  return {
    update() {
      const riding = state.phase === 'ride';
      if (autoGas()) { if (riding) input.throttle = input.brake ? 0 : 1; else if (!keysUsed) input.throttle = 0; }
      if (steer === 'tilt' && tiltOn) {
        const now = performance.now(); if (now - tiltAt > 1500 && now - asked > 2500 && riding) return noTilt(); // nothing comes
        lean(curve(tiltV, TDEAD, TILT)); const x = Math.round(clamp(tiltV / TILT, -1, 1) * 54); if (x !== kx) { kx = x; dot.style.transform = `translateX(${x}px)`; }
      }
      if (view.rot !== lay) { lay = view.rot; if (lay && window.__ready) { turn.classList.add('on'); clearTimeout(turnT); turnT = setTimeout(() => turn.classList.remove('on'), 2200); } else if (lay) lay = false; else turn.classList.remove('on'); }
    },
    event(n) {
      if (n === 'start') { wide = false; hold(); }
      if (n === 'pause' || n === 'menu' || n === 'crash' || n === 'finish') release();
    },
    get steer() { return steer; }, get gas() { return gas; }, get tiltV() { return tiltV; }, set,
  };
}
