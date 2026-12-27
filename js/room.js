// Playing with friends: join screen, lobby, results in a room, name tags on the road. The connection itself lives in net.js.
// Everything a friend sends (names above all) is written with textContent only.
import { clamp, damp } from './util.js';
import { LENS } from './post.js';

const CSS = `
#ui input[type=text]{font:inherit;color:#fff;width:100%;min-width:0;height:52px;padding:0 14px;border:0;border-radius:3px;background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.3);user-select:text;-webkit-user-select:text;pointer-events:auto;outline:0;-webkit-appearance:none;appearance:none}
#ui input[type=text]:focus{box-shadow:inset 0 0 0 2.5px #fff;background:rgba(255,255,255,.18)}
#ui input[type=text]::placeholder{color:rgba(255,255,255,.5)}
#ui button:disabled{opacity:.45;cursor:default}
.fld{display:block;margin-top:18px}.fld>span,.fcode>label{display:block;margin-bottom:6px;color:var(--dim);font-size:16px}
#ui .fld input{font-size:21px}
.fcode{margin-top:22px;padding-top:16px;border-top:1px solid rgba(255,255,255,.2)}
.fcode>div{display:flex;gap:8px}#ui .fcode input{flex:1;font:italic 800 32px/1 var(--disp);letter-spacing:.12em;text-transform:uppercase}#ui .fcode input::placeholder{letter-spacing:.12em}
#ui .fcode .sec{margin:0;height:52px;flex:none;width:112px;text-align:center}
.oops{margin:14px 0 0;color:var(--amber);font-size:18px}
.rcode{display:flex;align-items:flex-end;justify-content:space-between;gap:14px}
.rcode small{display:block;color:var(--dim);font-size:16px;margin-bottom:8px}
.panel .rcode h2{font-size:clamp(64px,12vh,96px);letter-spacing:.04em;user-select:text;-webkit-user-select:text}
#ui .rcode .sec{margin:0;flex:none;padding:0 18px;min-width:122px;text-align:center}
.rlink{margin-top:10px}#ui .rlink input{height:42px;font-size:16px}
.seats{margin:16px 0 0;padding:0;list-style:none;font-size:17px}
.seats li{display:flex;align-items:center;gap:10px;height:33px;border-top:1px solid rgba(255,255,255,.2)}
.seats .sw{width:28px;height:18px}.seats b{font-weight:700;flex:none;max-width:132px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;line-height:1.35}
.seats li.me b,.res li.me b{box-shadow:inset 0 -2px var(--red-hi)}
.seats em{font:600 13px/1 var(--text);font-style:normal;padding:3px 6px;border-radius:3px;background:rgba(255,255,255,.18);flex:none}
.seats small{font-size:15px;color:var(--dim);flex:1 1 0;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.seats span{margin-left:auto;flex:none;color:var(--dim);font-size:16px}
.seats li.no{opacity:.45}.seats li.no .sw{background:none;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.5)}.seats li.no b{font-weight:500}
.linfo{margin:12px 0 0;color:#fff;font-size:18px}
.lcol{display:contents}.lcol>*{width:min(372px,100%);flex:none}.lob .opts{margin-top:12px}.lob .opts legend{margin-bottom:4px;font-size:15px}.lob .opts span{padding:9px 12px 8px}.lob .opts small{display:none}
#ui .lob .cta{margin-top:14px}#ui .lob .cta:not([hidden])+.cta,#ui .cta+.sec{margin-top:8px}#ui .sec kbd{display:none}
#ui .lob .two{margin-top:8px}#ui .lob .two .gb{height:48px}#ui .lob .gb small{display:block}#ui .lob .two .sec{margin:0;flex:none;padding:0 18px}
.res{margin:20px 0 0;padding:0;list-style:none;font-size:18px}
.res li{display:grid;grid-template-columns:20px minmax(0,1fr) 72px 66px 62px;gap:6px;align-items:center;height:38px;border-top:1px solid rgba(255,255,255,.2)}
.res li>*{text-align:right;white-space:nowrap}.res li>:first-child{text-align:left;color:var(--dim)}.res b{text-align:left!important;justify-self:start;max-width:100%;overflow:hidden;text-overflow:ellipsis;font-weight:700;line-height:1.35}
.res i{font:italic 800 23px/1 var(--disp)}.res li.on i:first-of-type{color:var(--dim);font-size:20px}
.res li.hd{height:24px;border:0;font-size:15px;color:var(--dim)}.res li.out{opacity:.5}
/* name tags over the road */
.tags{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.tag{position:absolute;left:0;top:0;width:220px;margin:-20px 0 0 -110px;height:20px;text-align:center;line-height:20px;white-space:nowrap;will-change:transform,opacity;opacity:0}
.tag b{font-weight:700;font-size:18px}.tag span{margin-left:6px;font-size:15px;color:var(--dim)}
.tag i{display:inline-block;width:14px;height:11px;margin-right:6px;border-radius:1px;background:linear-gradient(112deg,var(--c1) 0 46%,var(--c2) 46% 74%,var(--c3) 74%);box-shadow:0 0 0 1px rgba(0,0,0,.35)}
@media (max-width:760px) and (orientation:landscape){.res li{grid-template-columns:16px minmax(56px,1fr) 62px 52px}.res li>:nth-child(4){display:none}}
@media (max-width:760px) and (orientation:portrait){
 .panel.jn,.panel.lob,.panel.rs{justify-content:flex-start;background:linear-gradient(rgba(8,9,11,.84) 0,rgba(8,9,11,.8) 40%,rgba(8,9,11,.94) 74%)}
 .net .gaps{position:fixed;left:var(--l);top:22.5vh;margin:0;font-size:14px}.net .gaps li{grid-template-columns:12px 66px auto;line-height:1.3}.net .pop.L{top:40%}.net .pop.N{top:48%}
 .tag b{font-size:16px}.tag span{font-size:14px}
 .lcol>*{width:100%}.panel.jn .lede,.panel.rs .lede{margin-bottom:0}.panel.lob .linfo{margin-top:auto;padding-top:12px}.panel.rs .rend{margin-top:auto}
}
@media (max-height:640px) and (orientation:landscape){
 #ui input[type=text]{height:44px}#ui .fcode .sec{height:44px}.fld{margin-top:10px}.fcode{margin-top:12px;padding-top:10px}.oops{margin-top:8px;font-size:16px}
 .panel .rcode h2{font-size:54px}.rcode small{margin-bottom:4px}.seats{margin-top:10px;font-size:16px}.seats li{height:27px}.linfo{margin-top:8px;font-size:16px}#ui .lob .gb small{display:none}#ui .lob .two .gb{height:42px}
 .panel.jn,.panel.lob,.panel.rs{display:grid;grid-template-columns:minmax(0,372px) minmax(0,330px);column-gap:28px;align-content:start;background:linear-gradient(90deg,rgba(8,9,11,.92) 0,rgba(8,9,11,.84) 60%,rgba(8,9,11,.5) 100%)}
 .panel.jn>*,.panel.rs>*{grid-column:1;width:100%}.panel.jn>.lede{grid-column:1/3}.panel.jn>.fcode{grid-column:2;grid-row:3;margin-top:10px;padding:0;border:0}#ui .jn .cta{grid-row:5}#ui .jn>.sec{grid-column:2;grid-row:5;margin-top:12px;height:50px}.jn .oops{grid-row:4}
 .lcol{display:block}.lcol>*{width:100%}.lcol .opts:first-child{margin-top:0}.panel.rs>.rend{grid-column:2;grid-row:1/9;align-self:end}
 .res{margin-top:10px;font-size:16px}.res li{height:28px}.res i{font-size:20px}
}
`;
const NAME_KEY = 'redline-boys:name', MAX = 6, START = 20; // START: metre mark of the start line, as in main.js
const OOPS = {
  bad_code: 'That code does not look right. It has four letters or numbers.',
  not_found: 'There is no room with that code. Check it with your friend.',
  full: 'That room is full. Six riders is the limit.',
  unavailable: 'Playing with friends does not work here right now. You can still ride alone.',
  network: 'Could not connect. Check your internet and try again.',
  closed: 'The connection to the room was lost. Join again or create a new one.',
  name: 'Type your name first.',
};
const LIGHT = { day: 'day', dusk: 'dusk', night: 'night' };
// "k7 qx", "K7-QX" or a whole link with #room-k7qx in it
export function readCode(v) { const m = /#?room-([a-z0-9]{4})(?![a-z0-9])/i.exec(v); return (m ? m[1] : v.replace(/[^a-z0-9]/gi, '').slice(0, 4)).toUpperCase(); }
const cleanName = v => [...v.normalize('NFC').replace(/\s+/g, ' ').replace(/\p{C}/gu, '').trim()].slice(0, 12).join('').trim();
const load = () => { try { return cleanName(localStorage.getItem(NAME_KEY) || ''); } catch { return ''; } }, save = v => { try { localStorage.setItem(NAME_KEY, v); } catch { /* private mode */ } };

export async function create(ctx) {
  const ui = ctx.modules.ui, { net, state, camera, path, bikes } = ctx; if (!ui || !net) return {};
  const { E, text, show, act, enter, hooks, fmt, nth, num, radio, ICON, paint } = ui, Q = new URLSearchParams(location.search);
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const inClaude = !!window.claude; // links to a published copy look different: there only the code is of use
  const hidden = (e, v) => { if (e.hidden !== v) e.hidden = v; };

  ui.addPanel('join', `<section class="panel jn" data-e="join" aria-label="Play with friends">
  <h2 class="d">Friends</h2><p class="lede" data-e="jLine"></p>
  <label class="fld"><span>Your name</span><input type="text" data-e="jName" maxlength="12" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="go"></label>
  <p class="oops" data-e="jOops" role="alert" hidden></p>
  <button class="cta" data-a="jGo" data-e="jGo">Create a room</button>
  <div class="fcode" data-e="jBox"><label for="rb-code">Have a code?</label><div><input type="text" id="rb-code" data-e="jCode" placeholder="K7QX" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"><button class="sec" data-a="jJoin" data-e="jJoin">Join</button></div></div>
  <button class="sec" data-a="jBack" data-e="jBack">Back</button>
</section>`, () => (E.jName.value || ui.coarse ? E.jGo : E.jName));
  ui.addPanel('lobby', `<section class="panel lob" data-e="lobby" aria-label="Lobby">
  <div class="lcol"><div class="rcode"><div><small>Room code</small><h2 class="d" data-e="lCode"></h2></div><button class="sec" data-a="lCopy" data-e="lCopy" aria-live="polite"></button></div>
  <label class="rlink" data-e="lLink" hidden><input type="text" readonly data-e="lText" aria-label="Copy this for your friends"></label>
  <ol class="seats" data-e="seats"></ol>
  <p class="linfo" data-e="lInfo" role="status"></p></div>
  <div class="lcol"><div data-e="lOpts"><fieldset class="opts"><legend>Ride</legend>${radio('rmode', 'race', 'Race', '')}${radio('rmode', 'free', 'Free ride', '')}</fieldset>
  <fieldset class="opts"><legend>Light</legend>${radio('rtheme', 'day', 'Day', '')}${radio('rtheme', 'dusk', 'Dusk', '')}${radio('rtheme', 'night', 'Night', '')}</fieldset></div>
  <button class="cta" data-a="lJoin" data-e="lJoin" hidden>Join the ride <kbd>Enter</kbd></button><button class="cta" data-a="lStart" data-e="lStart"><span data-e="lStartT">Start</span> <kbd>Enter</kbd></button>
  <div class="two"><button class="gb" data-a="garage" data-e="lGar"><i class="sw" data-e="lSw"></i><span><b>Garage</b><small data-e="lBike"></small></span></button><button class="sec" data-a="lLeave">Leave room</button></div></div>
</section>`, () => (joinable() ? E.lJoin : net.isHost && net.players.length > 1 ? E.lStart : E.lCopy));
  ui.addPanel('results', `<section class="panel rs" data-e="results" role="dialog" aria-label="Race result">
  <h2 class="d" data-e="rPos"></h2><p class="lede" data-e="rLine" role="status"></p>
  <ol class="res" data-e="res"><li class="hd" aria-hidden="true"><span></span><b>Rider</b><span>Time</span><span>Top mph</span><span>Score</span></li></ol>
  <div class="rend"><p class="linfo" data-e="rWait"></p><button class="cta" data-a="again" data-e="rAgain">Race again <kbd>Enter</kbd></button><button class="sec" data-a="menu" data-e="rBack">Back to the lobby</button></div>
</section>`, () => (net.isHost ? E.rAgain : E.rBack));
  E.rWait.parentElement.style.display = 'grid';

  /* ---- who is here ---- */
  let joined = false, leaving = false, hostId = '', notice = '';
  const inRoom = () => !leaving && (joined || net.status === 'on');
  const host = () => net.players.find(p => p.isHost), hostName = () => host()?.name || 'the host';
  const rides = p => p.in && !p.isMe && p.phase !== 'lobby', going = p => rides(p) && !(p.finish > 0) && p.phase !== 'finish';
  const running = () => (net.game && !net.live && net.players.some(going) ? net.game.mode : ''), joinable = () => running() === 'free';

  /* ---- join screen ---- */
  let link = '', busy = 0, tries = 0;
  function oops(k) { hidden(E.jOops, !k); if (k) E.jOops.textContent = OOPS[k] || OOPS.network; }
  function form() { // one of three looks: everything, only the name (came by link), connecting
    text('jLine', link ? `You are invited to room ${link}.` : 'Up to six riders on the same road. One creates a room, the others join with the code.');
    E.jGo.textContent = busy ? 'Connecting…' : link ? 'Join the room' : 'Create a room'; E.jBox.hidden = !!link;
    for (const k of ['jGo', 'jJoin', 'jName', 'jCode']) E[k].disabled = !!busy; E.jGo.setAttribute('aria-busy', !!busy); E.jBack.textContent = busy ? 'Cancel' : 'Back';
  }
  function open(code = '') { link = code; if (code) E.jCode.value = code; if (!E.jName.value) E.jName.value = load(); busy = 0; oops(); form(); }
  async function connect(code) {
    if (busy) return; const name = cleanName(E.jName.value); if (!name) { oops('name'); E.jName.focus(); return; } E.jName.value = name; save(name);
    if (code !== undefined && !/^[A-HJKMNP-Z2-9]{4}$/.test(code)) { failed('bad_code'); return; }
    const me = busy = ++tries; oops(); leaving = false; form();
    try { await (code === undefined ? net.create(name) : net.join(code, name)); }
    catch (e) { if (me === busy) { busy = 0; failed(OOPS[e?.code] ? e.code : 'network'); } return; }
    if (me !== busy) { if (!busy && !joined) { leaving = true; net.leave(); leaving = false; } return; } // cancelled meanwhile
    busy = 0; joined = true; link = ''; hostId = host()?.id || ''; form(); address(net.code); ui.pick('rmode', 'race'); ui.pick('rtheme', state.theme); hidden(E.lLink, true); lobby(); show('lobby');
  }
  function failed(k) { if (k !== 'network') link = ''; form(); oops(k); if (k === 'bad_code' || k === 'not_found') { E.jCode.focus(); E.jCode.select(); } else E.jGo.focus({ focusVisible: false }); }
  function address(code) { if (inClaude) return; try { history.replaceState(null, '', location.pathname + location.search + (code ? '#room-' + code.toLowerCase() : '')); } catch { /* embedded page */ } }
  function back() { if (busy) { busy = 0; leaving = true; net.leave(); leaving = false; form(); oops(); E.jGo.focus({ focusVisible: false }); return; } if (/^#room-/i.test(location.hash)) address(''); link = ''; show('menu'); }
  function leave() { joined = false; leaving = true; net.leave(); leaving = false; address(''); show('menu'); }
  Object.assign(act, { friends: () => { open(); show('join'); }, jGo: () => connect(link || undefined), jJoin: () => connect(readCode(E.jCode.value)), jBack: back, lLeave: leave, lCopy: copy, lStart: () => begin(ui.val('rmode'), ui.val('rtheme')), lJoin: late });
  enter.join = () => (link ? connect(link) : E.jCode.value ? act.jJoin() : connect());
  E.jCode.addEventListener('input', () => { const v = E.jCode.value, c = readCode(v); if (c === v) return; const at = E.jCode.selectionStart; E.jCode.value = c; const n = v.length === c.length ? at : c.length; E.jCode.setSelectionRange(n, n); });
  for (const f of [E.jName, E.jCode, E.lText]) { // typing is not riding: no key leaves the field
    f.addEventListener('keyup', e => e.stopPropagation());
    f.addEventListener('keydown', e => {
      e.stopPropagation(); if (e.isComposing) return;
      if (e.code === 'Escape') { e.preventDefault(); if (f === E.lText) f.blur(); else back(); }
      else if ((e.key === 'Enter') && f !== E.lText) { e.preventDefault(); if (e.repeat) return; if (f === E.jCode) act.jJoin(); else enter.join(); }
    });
  }
  addEventListener('keydown', e => { if (e.code === 'Escape' && !e.repeat && ui.screen === 'join') { e.preventDefault(); back(); } });
  const hashCode = () => { const m = /^#room-([a-z0-9]{4})$/i.exec(location.hash); return m ? m[1].toUpperCase() : ''; };
  let boot = Q.has('auto') && !Q.has('menu') ? '' : hashCode();
  addEventListener('hashchange', () => { const c = hashCode(); if (c && !inRoom() && !busy && (ui.screen === 'menu' || ui.screen === 'join')) { open(c); show('join'); } });

  /* ---- lobby ---- */
  const seats = Array.from({ length: MAX }, () => {
    const li = document.createElement('li'); li.innerHTML = '<i class="sw"></i><b></b><em>Host</em><small></small><span></span>'; E.seats.append(li); const [sw, name, em, bike, stat] = li.children;
    return { li, sw, name, em, bike, stat, k: '', s: '' };
  });
  const kmLeft = p => `${(Math.max(0, START + state.raceLen - (p.s || 0)) / 1000).toFixed(1)} km to go`;
  function status(p) { if (!p.in || p.phase === 'lobby') return 'Ready'; if (p.finish > 0 || p.phase === 'finish') return 'Finished'; return net.game?.mode === 'race' ? kmLeft(p) : 'Riding'; }
  function seat() { // names, bikes and what everyone is doing; writes only what changed
    for (let i = 0; i < MAX; i++) {
      const w = seats[i], p = net.players[i], k = p ? `${p.isHost ? 1 : 0}${p.isMe ? 1 : 0}${p.bike}/${p.name}` : '-';
      if (w.k !== k) { w.k = k; w.li.className = p ? (p.isMe ? 'me' : '') : 'no'; w.em.hidden = !p?.isHost; w.name.textContent = p ? p.name : 'Empty'; const b = p && bikes.byId(p.bike); w.bike.textContent = b ? b.name : ''; if (b) paint(w.sw, b); }
      const s = p ? status(p) : ''; if (w.s !== s) { w.s = s; w.stat.textContent = s; }
    }
  }
  function lobby() {
    seat(); const run = running(), isHost = net.isHost, g = net.game, many = net.players.length > 1;
    if (E.lCode.textContent !== net.code) { E.lCode.textContent = net.code; E.lCode.setAttribute('aria-label', [...net.code].join(' ')); }
    text('lBike', state.bike.name); paint(E.lSw, state.bike); if (!copyT) E.lCopy.textContent = inClaude ? 'Copy code' : 'Copy link';
    hidden(E.lOpts, !isHost); hidden(E.lStart, !isHost); hidden(E.lJoin, run !== 'free'); const c = run === 'free' ? 'sec' : 'cta'; if (E.lStart.className !== c) E.lStart.className = c; text('lStartT', run ? 'Start a new one for all' : 'Start');
    text('lInfo', run === 'race' ? (isHost ? 'Race running. You can wait for it to end.' : 'Race running, you’re in the next one.') : run === 'free' ? 'Free ride running.'
      : isHost ? (many ? 'Start when everyone is here.' : `Send the ${inClaude ? 'code' : 'link'} to your friends.`) : `Waiting for ${hostName()} to start.${g ? ` Last pick: ${g.mode === 'race' ? 'race' : 'free ride'}, ${LIGHT[g.theme] || 'day'}.` : ''}`);
  }
  let copyT = 0;
  async function copy() {
    const t = inClaude ? net.code : `${location.origin}${location.pathname}#room-${net.code.toLowerCase()}`; let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch { hidden(E.lLink, false); E.lText.value = t; E.lText.focus(); E.lText.select(); try { ok = document.execCommand('copy'); } catch { /* the text stays selected */ } }
    if (ok) hidden(E.lLink, true); E.lCopy.textContent = ok ? 'Copied' : 'Copy below'; clearTimeout(copyT); copyT = setTimeout(() => { copyT = 0; lobby(); }, 1800);
  }
  let pressed = 0;
  function begin(mode, theme) { if (!net.isHost || performance.now() - pressed < 1200) return; pressed = performance.now(); net.startGame({ mode: mode || 'race', theme: theme || state.theme }); }
  function late() { const g = net.game; if (g && joinable()) ctx.actions.start({ mode: g.mode, theme: g.theme, net: true, late: true }); }
  enter.lobby = () => (joinable() ? late() : act.lStart());
  ui.root.addEventListener('change', e => { if (e.target.name === 'rtheme') ctx.actions.setTheme(e.target.value); });

  /* ---- results: who is home, who is still out. Kept here, so a friend who leaves after the race stays on the list ---- */
  const runs = [], order = []; let mine = null, runId = null;
  const rows = Array.from({ length: MAX }, () => { const li = document.createElement('li'); li.innerHTML = '<span></span><b></b><i></i><i></i><i></i>'; li.hidden = true; E.res.append(li); return { li, c: [...li.children], v: ['', '', '', '', ''], cls: '' }; });
  const put = (w, i, v) => { if (w.v[i] !== v) { w.v[i] = v; w.c[i].textContent = v; } };
  const rank = (a, b) => (a.finish && b.finish ? a.finish - b.finish : a.finish ? -1 : b.finish ? 1 : a.out !== b.out ? (a.out ? 1 : -1) : b.s - a.s);
  function snap() {
    const g = net.game; if (!g) return; if (g.id !== runId) { runId = g.id; runs.length = 0; mine = null; }
    for (let i = 0; i < runs.length; i++) runs[i].seen = false;
    for (let i = 0; i < net.players.length; i++) {
      const p = net.players[i]; let r = null; for (let j = 0; j < runs.length; j++) if (runs[j].id === p.id) r = runs[j];
      if (p.isMe) { if (!r && net.live) runs.push(r = { id: p.id, me: true, name: p.name, s: 0, finish: 0, top: 0, score: 0, out: false, seen: true }); if (r) { r.seen = true; r.s = state.s; r.top = mine ? mine.top : state.topSpeed; r.score = mine ? mine.score : state.score; r.finish = mine ? mine.time : 0; } continue; }
      if (!r && p.in) runs.push(r = { id: p.id, me: false, name: p.name, s: 0, finish: 0, top: 0, score: 0, out: false, seen: true }); if (!r) continue;
      if (p.in && p.phase !== 'lobby') { r.seen = true; r.name = p.name; r.s = p.s || 0; r.top = p.top || 0; r.score = p.score || 0; if (p.finish > 0) r.finish = p.finish; }
    }
    for (let i = 0; i < runs.length; i++) runs[i].out = !runs[i].seen && !runs[i].finish;
  }
  function results() {
    snap(); order.length = 0; for (const r of runs) order.push(r); order.sort(rank); let place = 1, togo = 0, who = '';
    for (const r of order) { if (r.me) continue; if (r.finish && mine && r.finish < mine.time) place++; if (!r.finish && !r.out) { togo++; who = r.name; } }
    for (let i = 0; i < MAX; i++) {
      const w = rows[i], r = order[i]; hidden(w.li, !r); if (!r) continue; const c = (r.me ? 'me ' : '') + (r.out ? 'out' : r.finish ? '' : 'on'); if (w.cls !== c) { w.cls = c; w.li.className = c; }
      put(w, 0, r.finish ? String(i + 1) : ''); put(w, 1, r.name); put(w, 2, r.finish ? fmt(r.finish) : r.out ? 'Left' : kmLeft(r).slice(0, -6)); put(w, 3, String(Math.round(r.top))); put(w, 4, num(r.score));
    }
    const alone = runs.length < 2; text('rPos', alone ? 'Finished' : place === 1 ? 'You won' : `${nth(place)} place`);
    text('rLine', togo ? `${togo === 1 ? who : togo + ' riders'} still on the road.` : alone ? 'You had the road to yourself.' : place === 1 ? 'Everyone else is behind you.' : `${order[0].name} won this one.`);
    hidden(E.rAgain, !net.isHost); hidden(E.rWait, net.isHost); text('rWait', `Waiting for ${hostName()}.`);
  }
  enter.results = () => ui.hooks.again();

  /* ---- answers for ui.js ---- */
  function pausePanel() { const v = !!net.live; E.pAgain.hidden = v && !net.isHost; text('pAgain', v ? 'Restart for all' : 'Restart'); text('pMenu', v ? 'Back to the lobby' : 'Quit to menu'); if (v) text('pauseInfo', 'The ride goes on without you.'); return v; }
  hooks.home = () => { if (inRoom()) { ui.pick('rtheme', state.theme); lobby(); return 'lobby'; } if (notice) { open(); oops(notice); notice = ''; return 'join'; } if (boot) { open(boot); boot = ''; return 'join'; } return ''; };
  hooks.again = () => { if (!inRoom() || !(net.live || ui.screen === 'results')) return false; begin(net.game?.mode || state.mode, net.game?.theme || state.theme); return true; };
  hooks.pause = pausePanel;
  hooks.finish = d => { if (!net.live) return false; snap(); mine = { time: d.time, score: Math.round(d.score), top: state.topSpeed }; results(); show('results'); return true; };

  /* ---- news from the room ---- */
  const refresh = () => { if (ui.screen === 'lobby') lobby(); else if (ui.screen === 'results') results(); else if (ui.screen === 'pause') pausePanel(); };
  const riding = () => net.live && (ui.screen === '' || ui.screen === 'crash');
  net.on('players', refresh); net.on('status', refresh); net.on('game', refresh);
  net.on('joined', p => { refresh(); if (riding()) ui.pop('N', `${p?.name || 'A friend'} joined`, 'In the lobby'); });
  net.on('left', p => { refresh(); if (riding()) ui.pop('N', `${p?.name || 'A friend'} left`, 'One rider less', 'var(--amber)'); });
  net.on('host', () => { const h = host(); refresh(); if (!h || h.id === hostId) return; const first = !hostId; hostId = h.id; if (!first && riding()) ui.pop('N', h.isMe ? 'You are the host now' : `${h.name} is the host now`, h.isMe ? 'You start the next ride' : 'They start the next ride'); });
  net.on('closed', d => { // the connection is gone: whatever I was doing, back to the join screen, which says why
    if (leaving || !joined) return; joined = false; hostId = ''; address(''); notice = d?.reason === 'full' ? 'full' : 'closed';
    if (state.phase === 'garage') ctx.actions.garage(false); else if (state.phase === 'menu') ui.event('menu'); else ctx.actions.menu();
  });

  /* ---- name tags ---- */
  const box = document.createElement('div'); box.className = 'tags'; box.setAttribute('aria-hidden', 'true'); E.hud.prepend(box);
  const tags = Array.from({ length: MAX - 1 }, () => { const el = document.createElement('div'); el.className = 'tag'; el.innerHTML = '<i></i><b></b><span></span>'; box.append(el); const [sw, b, m] = el.children; return { el, b, m, sw, r: null, name: '', bike: '', w: 0, d: 0, x: 0, y: 0, lift: 0, seen: false, on: false, px: 1e9, py: 1e9, pd: '', op: 0 }; }), by = tags.slice();
  const v = new ctx.THREE.Vector3(), pen = document.createElement('canvas').getContext('2d'); let W = innerWidth, H = innerHeight, tagT = 0;
  addEventListener('resize', () => { W = innerWidth; H = innerHeight; });
  const FAR = 400, HIGH = 1.9, GAP = 22, TOP = 28;
  function place(t) { // road position -> screen, through the wide lens of post.js: a point at r on the lens shows at q with q (1 + k q²) = r
    const r = t.r; t.d = r.s - state.s; if (t.d < 1.2 || t.d > FAR) return false;
    path.pos(r.s, r.x, HIGH, v).applyMatrix4(camera.matrixWorldInverse); if (v.z > -1) return false; v.applyMatrix4(camera.projectionMatrix);
    let x = v.x * W / H, y = v.y; if (ctx.modules.post) { const R = Math.hypot(x, y), k = LENS.BARREL; let q = R / (1 + k * Math.min(R * R, 2)); for (let i = 0; i < 4; i++) q -= (q * (1 + k * q * q) - R) / (1 + 3 * k * q * q); const f = R > 1e-6 ? q / R : 1; x *= f; y *= f; }
    x = (x * H / W * .5 + .5) * W; if (x < -20 || x > W + 20) return false; t.x = clamp(x, t.w / 2, W - t.w / 2); t.y = Math.max(TOP + GAP * 2, (.5 - y * .5) * H); return t.y < H;
  }
  function drawTags(dt) {
    const rs = net.live && riding() ? ctx.modules.rivals?.riders : null, slow = (tagT -= dt) <= 0; if (slow) tagT = .15;
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i], r = rs && i < rs.length && rs[i].player ? rs[i] : null; if (t.r !== r) { t.r = r; t.on = false; }
      if (r) { const p = r.player; if (t.name !== p.name) { t.name = p.name; t.b.textContent = p.name; pen.font = '700 18px "Sofia Sans Condensed","Arial Narrow",sans-serif'; t.w = pen.measureText(p.name).width + 70; } if (t.bike !== p.bike) { t.bike = p.bike; paint(t.sw, bikes.byId(p.bike)); } }
      t.seen = !!r && place(t);
    }
    for (let i = 1; i < by.length; i++) { const t = by[i]; let j = i - 1; while (j >= 0 && by[j].d > t.d) { by[j + 1] = by[j]; j--; } by[j + 1] = t; } // nearest first, without a new array
    for (let i = 0; i < by.length; i++) {
      const t = by[i]; if (!t.seen) { if (t.op !== 0) { t.op = 0; t.el.style.opacity = '0'; } t.on = false; continue; }
      let y = t.y; for (let n = 0; n < i; n++) for (let j = 0; j < i; j++) { const o = by[j]; if (o.seen && Math.abs(o.x - t.x) < (o.w + t.w) / 2 && Math.abs(o.y - y) < GAP - .5) y = o.y - GAP; } // the one further away moves up
      const lift = y - t.y; t.lift = t.on ? damp(t.lift, lift, 12, dt) : lift; t.y = y; t.on = true;
      const px = Math.round(t.x * 2) / 2, py = Math.round((t.y - lift + t.lift) * 2) / 2; if (px !== t.px || py !== t.py) { t.px = px; t.py = py; t.el.style.transform = `translate3d(${px}px,${py}px,0)`; }
      const op = y < TOP ? 0 : Math.round(clamp((FAR - t.d) / 60, 0, 1) * 20) / 20; if (op !== t.op) { t.op = op; t.el.style.opacity = op; }
      if (slow || !t.pd) { const m = `${Math.round(t.d)} m`; if (m !== t.pd) { t.pd = m; t.m.textContent = m; } }
    }
  }

  let slowT = 0, wasLive = false;
  function sync() { if (net.live !== wasLive) { wasLive = net.live; ui.root.classList.toggle('net', !!wasLive); } }
  function update(dt) {
    sync(); drawTags(dt); if ((slowT -= dt) > 0) return; slowT = .25;
    if (ui.screen === 'lobby') lobby(); else if (ui.screen === 'results') results(); else if (net.live && state.mode === 'race') snap();
  }
  return {
    update, paused(dt) { update(dt); },
    reset: sync,
    setBike() { if (ui.screen === 'lobby') lobby(); },
    event(n) { sync(); if (n === 'start') { runId = null; ui.pick('rmode', state.mode); hidden(E.lLink, true); } },
  };
}
