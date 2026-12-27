// Playing with friends: join screen, lobby, results in a room, name tags on the road. The connection itself lives in net.js.
// Everything a friend sends (names above all) is written with textContent only.
import { clamp, damp } from './util.js';
import { LENS } from './post.js';

const CSS = `
#ui input[type=text]{font:inherit;color:#fff;width:100%;min-width:0;height:52px;padding:0 14px;border:0;border-radius:3px;background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.3);user-select:text;-webkit-user-select:text;pointer-events:auto;outline:0;-webkit-appearance:none;appearance:none}
#ui input[type=text]:focus{box-shadow:inset 0 0 0 2.5px #fff;background:rgba(255,255,255,.18)}
#ui input[type=text]::placeholder{color:rgba(255,255,255,.5)}
#ui button:disabled{opacity:.45;cursor:default}
.fld{display:block;margin-top:18px}.fld>span{display:block;margin-bottom:6px;color:var(--dim);font-size:16px}
#ui .fld input{font-size:21px}
#ui .fcode input{height:72px;font:italic 900 52px/1 var(--disp);letter-spacing:.14em;text-transform:uppercase;padding:0 18px}#ui .fcode input::placeholder{color:rgba(255,255,255,.22)}
.who{margin:14px 0 0;display:flex;align-items:center;gap:4px;min-height:44px;font-size:18px;color:var(--dim)}.who b{color:#fff;font-weight:700;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#ui .who button{flex:none;height:44px;padding:0 10px;margin-left:auto;color:#fff;text-decoration:underline;text-underline-offset:3px}
#ui .way{margin-top:10px;height:92px;border-radius:3px;background:rgba(255,255,255,.14);display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 18px 0 20px;text-align:left;transition:background .15s}#ui .lede+.way{margin-top:22px}#ui .way:hover{background:rgba(255,255,255,.26)}
.way b{display:block;font:italic 900 34px/1 var(--disp)}.way small{display:block;margin-top:5px;color:var(--dim);font-size:17px;font-weight:500;line-height:1.15}.way svg{width:26px;height:26px;flex:none;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.panel.jn{top:var(--vt,0px);bottom:var(--kb,0px)}
.oops{margin:14px 0 0;color:var(--amber);font-size:18px}
.rcode{display:flex;align-items:flex-end;justify-content:space-between;gap:14px}
.role{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 8px}.role b{font:italic 800 28px/1.1 var(--disp);min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding-right:.1em}.role span{flex:none;color:var(--dim);font-size:16px}
.panel .rcode h2{font-size:clamp(64px,11vh,96px);letter-spacing:.04em;user-select:text;-webkit-user-select:text}
#ui .rcode .sec{margin:0;flex:none;padding:0 18px;min-width:122px;text-align:center}
.rlink{margin-top:10px}#ui .rlink input{height:44px;font-size:16px}
.seats{margin:7px 0 0;padding:0;list-style:none;font-size:17px}
.seats li{display:flex;align-items:center;gap:10px;height:33px;border-top:1px solid rgba(255,255,255,.2)}
.seats .sw{width:28px;height:18px}.seats b{font-weight:700;flex:none;max-width:132px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;line-height:1.35}
.seats li.me b,.res li.me b{box-shadow:inset 0 -2px var(--red-hi)}
.seats em{font:600 13px/1 var(--text);font-style:normal;padding:3px 6px;border-radius:3px;background:rgba(255,255,255,.18);flex:none}
.seats small{font-size:15px;color:var(--dim);flex:1 1 0;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.seats span{margin-left:auto;flex:none;color:var(--dim);font-size:16px}
.seats li.no{opacity:.45}.seats li.no .sw{background:none;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.5)}.seats li.no b{font-weight:500}
.recon{margin-top:8px;font-size:16px;color:var(--dim)}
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
 #ui input[type=text]{height:48px}#ui .fcode input{font-size:36px}.fld{margin-top:10px}.fld>span{margin-bottom:4px}.oops{margin-top:8px;font-size:16px}
 .panel .rcode h2{font-size:54px}.role{margin-bottom:4px}.role b{font-size:24px}.seats{margin-top:10px;font-size:16px}.seats li{height:27px}.linfo{margin-top:8px;font-size:16px}#ui .lob .gb small{display:none}#ui .lob .two .gb,#ui .lob .sec{height:44px}
 .panel.lob,.panel.rs{display:grid;grid-template-columns:minmax(0,372px) minmax(0,330px);column-gap:28px;align-content:start;background:linear-gradient(90deg,rgba(8,9,11,.92) 0,rgba(8,9,11,.84) 60%,rgba(8,9,11,.5) 100%)}
 .panel.rs>*{grid-column:1;width:100%}
 .lcol{display:block}.lcol>*{width:100%}.lcol .opts:first-child{margin-top:0}.panel.rs>.rend{grid-column:2;grid-row:1/9;align-self:end}
 .res{margin-top:10px;font-size:16px}.res li{height:28px}.res i{font-size:20px}
}
/* the join and create screens on low, wide screens: two columns */
@media (max-height:640px) and (min-width:560px){
 .panel.jn{display:grid;grid-template-columns:repeat(2,minmax(0,372px));column-gap:20px;align-content:start;background:linear-gradient(90deg,rgba(8,9,11,.92) 0,rgba(8,9,11,.84) 60%,rgba(8,9,11,.5) 100%)}
 .panel.jn>*{width:100%}.jn>h2,.jn>.lede,.jn>.oops{grid-column:1/3}.jn>.f1{grid-column:1;grid-row:3}.jn>.f2{grid-column:2;grid-row:3}.who{align-self:end;height:48px;margin:0}.jn>.oops{grid-row:4}
 #ui .jn>.cta{grid-column:1;grid-row:5;margin-top:12px}#ui .jn>.sec{grid-column:2;grid-row:5;margin-top:12px;height:50px}#ui .jn>.way{margin-top:16px}#ui .jn>.way~.sec{grid-column:1}#ui .jn>.cta+.sec:not([hidden])+.sec{grid-row:6;margin-top:8px}
}
/* short phones: the start button stays on the first screen */
@media (max-width:760px) and (max-height:700px) and (orientation:portrait){
 .panel .rcode h2{font-size:50px}.seats{margin-top:10px}.seats li{height:27px}.panel.lob .linfo{margin-top:8px;padding-top:0}.lob .opts{margin-top:8px}.lob .opts legend{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}#ui .lob .cta{margin-top:10px;height:52px}
}
/* a finger needs 44 px */
#ui.coarse .lob .opts span{min-height:46px;display:flex;align-items:center}
/* the on-screen keyboard is open: only the fields and the button, which stays in sight */
#ui.kb .jn>h2,#ui.kb .jn>.lede{display:none}
#ui.kb .panel.jn{padding-top:10px;padding-bottom:10px;justify-content:flex-start}
#ui.kb .jn .fld{margin-top:0}#ui.kb .jn .f1~.fld{margin-top:10px}#ui.kb .jn .who{margin-top:4px}#ui.kb .jn .fld>span{margin-bottom:4px;font-size:15px;line-height:1.1}#ui.kb .jn input{height:48px}#ui.kb .jn .fcode input{height:56px;font-size:40px}#ui.kb .jn .oops{margin-top:8px;font-size:16px;line-height:1.15}
#ui.kb .jn>.cta{position:sticky;bottom:0;z-index:1;margin-top:10px;height:50px}
@media (max-height:640px) and (min-width:560px){#ui.kb .jn .f1~.fld,#ui.kb .jn .who{margin-top:0}#ui.kb .jn .fcode input{height:48px;font-size:36px}#ui.kb .jn>.sec{margin-top:10px}}
`;
const NAME_KEY = 'redline-boys:name', MAX = 6, START = 20; // START: metre mark of the start line, as in main.js
const OOPS = {
  short: 'The code has four letters or numbers. Type all of them.',
  bad_code: 'That code does not look right. Codes never have O, 0, I, 1 or L in them.',
  not_found: 'There is no open room with that code. Check the code, and that your friend still has the game open.',
  full: 'That room is full. Six riders is the limit.',
  unavailable: 'Playing with friends does not work here right now. You can still ride alone.',
  network: 'Could not connect. Check your internet and try again.',
  closed: 'The connection to the room was lost.',
  name: 'Type your name first.',
};
const LIGHT = { day: 'day', dusk: 'dusk', night: 'night' };
// "k7 qx", "K7-QX", a whole link with #room-k7qx in it, or a message that says "room code K7QX"
const inText = v => { const m = /(?:room-|\bcode[:\s]+)([a-z0-9]{4})(?![a-z0-9])/i.exec(v); return m ? m[1].toUpperCase() : ''; }, GOOD = /^[A-HJKMNP-Z2-9]{4}$/;
export function readCode(v) { return inText(v) || v.replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase(); }
const looksLikeCode = v => { const c = inText(v) || v.replace(/[\s-]/g, '').toUpperCase(); return GOOD.test(c) ? c : ''; }; // somebody typed the code where the name goes
const cleanName = v => [...v.normalize('NFC').replace(/\s+/g, ' ').replace(/\p{C}/gu, '').trim()].slice(0, 12).join('').trim();
const load = () => { try { return cleanName(localStorage.getItem(NAME_KEY) || ''); } catch { return ''; } }, save = v => { try { localStorage.setItem(NAME_KEY, v); } catch { /* private mode */ } };

export async function create(ctx) {
  const ui = ctx.modules.ui, { net, state, camera, path, bikes } = ctx; if (!ui || !net) return {};
  const { E, text, show, act, enter, hooks, fmt, nth, num, radio, ICON, paint } = ui, Q = new URLSearchParams(location.search);
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const inClaude = !!window.claude; // links to a published copy look different: there only the code is of use
  const hidden = (e, v) => { if (e.hidden !== v) e.hidden = v; };

  /* Two paths, two screens. The join screen has nothing on it that can make a room: a player with a code once landed in a room of their own */
  const nameField = k => `<input type="text" data-e="${k}" maxlength="12" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="go">`;
  ui.addPanel('choose', `<section class="panel jn" data-e="choose" aria-label="Play with friends">
  <h2 class="d">Friends</h2><p class="lede">Up to six riders on the same road.</p>
  <button class="way" data-a="toJoin" data-e="toJoin"><span><b>Join with a code</b><small>A friend has a room and sent you the code</small></span>${ICON.r}</button>
  <button class="way" data-a="toCreate"><span><b>Create a room</b><small>You get a code to send to your friends</small></span>${ICON.r}</button>
  <button class="sec" data-a="jBack">Back</button>
</section>`, () => E.toJoin);
  ui.addPanel('join', `<form class="panel jn" data-e="join" aria-label="Join a room" novalidate>
  <h2 class="d">Join</h2><p class="lede" data-e="jLine" role="status"></p>
  <label class="fld f1 fcode"><span>Room code</span><input type="text" data-e="jCode" placeholder="K7QX" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"></label>
  <label class="fld f2" data-e="jNameBox"><span>Your name</span>${nameField('jName')}</label>
  <p class="who f2" data-e="jWho" hidden>You ride as&nbsp;<b data-e="jWhoN"></b><button type="button" data-a="jRename">Change name</button></p>
  <p class="oops" data-e="jOops" role="alert" hidden></p>
  <button class="cta" type="submit" data-e="jGo">Join room</button>
  <button class="sec" type="button" data-a="jBack" data-e="jBack">Back</button>
</form>`, () => (!E.jCode.value ? E.jCode : !E.jNameBox.hidden && !E.jName.value ? E.jName : E.jGo));
  ui.addPanel('create', `<form class="panel jn" data-e="create" aria-label="Create a room" novalidate>
  <h2 class="d">Create</h2><p class="lede">You get a new room with its own code. You are the host and start the rides.</p>
  <label class="fld f1"><span>Your name</span>${nameField('cName')}</label>
  <p class="oops" data-e="cOops" role="alert" hidden></p>
  <p class="oops" data-e="cAsk" role="alert" hidden></p>
  <button class="cta" type="submit" data-e="cGo">Create my room</button>
  <button class="sec" type="button" data-a="cNo" data-e="cNo" hidden>No, create my room</button>
  <button class="sec" type="button" data-a="jBack" data-e="cBack">Back</button>
</form>`, () => (E.cName.value ? E.cGo : E.cName));
  ui.addPanel('lobby', `<section class="panel lob" data-e="lobby" aria-label="Lobby">
  <div class="lcol"><p class="role"><b data-e="lRole"></b><span data-e="lCount"></span></p><div class="rcode"><h2 class="d" data-e="lCode"></h2><button class="sec" data-a="lCopy" data-e="lCopy" aria-live="polite"></button></div>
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
  let joined = false, leaving = false, hostId = '', notice = '', made = false; // made: I created this room
  const inRoom = () => !leaving && (joined || net.status === 'on');
  const host = () => net.players.find(p => p.isHost), hostName = () => host()?.name || 'the host';
  const rides = p => p.in && !p.isMe && p.phase !== 'lobby', going = p => rides(p) && !(p.finish > 0) && p.phase !== 'finish';
  const running = () => (net.game && !net.live && net.players.some(going) ? net.game.mode : ''), joinable = () => running() === 'free';

  /* ---- join and create ---- */
  let linked = '', lastCode = '', failedCode = '', renaming = false, createFailed = false, asked = '', busy = 0, tries = 0; // asked: the code found in the name field of the create screen
  const typed = () => readCode(E.jCode.value), focus = e => e.focus({ preventScroll: true, focusVisible: false });
  function oops(path, k) { const e = path === 'join' ? E.jOops : E.cOops; hidden(e, !k); if (k) e.textContent = OOPS[k] || OOPS.network; }
  function form() {
    const c = typed(), full = c.length === 4, own = full && !!net.owns?.(c), name = load(), ask = !name || renaming;
    text('jLine', own ? `${c} is your room. Go back in and you are the host again.` : full && c === linked ? `You are invited to room ${c}.` : 'Type the code your friend sent you.');
    text('jGo', busy ? 'Connecting…' : full && c === failedCode ? 'Try again' : own ? 'Back to my room' : full ? `Join room ${c}` : 'Join room');
    hidden(E.jNameBox, !ask); hidden(E.jWho, ask); text('jWhoN', name); const hint = ask && !E.jName.value ? 'next' : 'go'; if (E.jCode.enterKeyHint !== hint) E.jCode.enterKeyHint = hint;
    hidden(E.cAsk, !asked); hidden(E.cNo, !asked); if (asked) text('cAsk', `Is ${asked} a room code?`);
    text('cGo', busy ? 'Connecting…' : asked ? `Join room ${asked}` : createFailed ? 'Try again' : 'Create my room');
    for (const k of ['jGo', 'cGo', 'jName', 'cName', 'jCode']) E[k].disabled = !!busy; for (const k of ['jGo', 'cGo']) E[k].setAttribute('aria-busy', !!busy); text('jBack', busy ? 'Cancel' : 'Back'); text('cBack', busy ? 'Cancel' : 'Back');
  }
  function prepare(code = '') { linked = code; if (code) E.jCode.value = code; E.jName.value = E.cName.value = load(); failedCode = asked = ''; createFailed = renaming = false; oops('join'); oops('create'); form(); }
  async function connect(path, name, call) { // call: net.join on the join screen, net.create on the create screen, never the other one
    save(name); if (ui.coarse) document.activeElement?.blur?.(); /* closes the on-screen keyboard */ const me = busy = ++tries; renaming = false; oops(path); leaving = false; form();
    try { await call(); } catch (e) { if (me === busy) failed(path, OOPS[e?.code] ? e.code : 'network'); return; }
    if (me !== busy) { if (!busy && !joined) quit(); return; } // cancelled meanwhile
    busy = 0; joined = true; made = path === 'create' || !!net.owns?.(net.code); linked = failedCode = ''; createFailed = false; lastCode = net.code; hostId = host()?.id || ''; form(); address(net.code); ui.pick('rmode', 'race'); ui.pick('rtheme', state.theme); hidden(E.lLink, true); news = ''; lobby(); show('lobby'); flash(net.myId);
  }
  function join() {
    if (busy) return; if (!E.jCode.value && !E.jNameBox.hidden && looksLikeCode(E.jName.value)) { E.jCode.value = looksLikeCode(E.jName.value); E.jName.value = ''; form(); } const c = typed(); if (c !== E.jCode.value) E.jCode.value = c;
    if (c.length < 4 || !GOOD.test(c)) { oops('join', c.length < 4 ? 'short' : 'bad_code'); E.jCode.focus(); return; }
    const name = cleanName(E.jNameBox.hidden ? load() : E.jName.value); if (!name) { if (document.activeElement === E.jCode) oops('join'); else oops('join', 'name'); E.jName.focus(); return; }
    const own = !!net.owns?.(c); lastCode = c;
    connect('join', name, async () => { await net.join(c, name); if (!own && net.isHost && net.players.length < 2) { quit(); throw Object.assign(new Error('nobody there'), { code: 'not_found' }); } }); // joined, yet alone and host: that is no friend's room
  }
  function make(sure) {
    if (busy) return; if (asked && !sure) { const c = asked; prepare(c); show('join'); return; } // the red button says "Join room ..." now
    const name = cleanName(E.cName.value); if (!name) { oops('create', 'name'); E.cName.focus(); return; }
    if (!sure && name !== load() && looksLikeCode(name)) { oops('create'); asked = looksLikeCode(name); if (ui.coarse) E.cName.blur(); form(); return; }
    asked = ''; connect('create', name, () => net.create(name));
  }
  function failed(path, k) { // stay on this path, keep what was typed, offer to try again
    busy = 0; if (path === 'join') failedCode = typed(); else createFailed = true; form(); oops(path, k);
    if (path === 'join' && !ui.coarse && (k === 'bad_code' || k === 'not_found')) { E.jCode.focus(); E.jCode.select(); } else { document.activeElement?.blur?.(); focus(path === 'join' ? E.jGo : E.cGo); }
  }
  function quit() { leaving = true; net.leave(); leaving = false; }
  function address(code) { if (inClaude) return; try { history.replaceState(null, '', location.pathname + location.search + (code ? '#room-' + code.toLowerCase() : '')); } catch { /* embedded page */ } }
  function back() {
    if (busy) { busy = 0; quit(); form(); focus(ui.screen === 'create' ? E.cGo : E.jGo); return; }
    if (/^#room-/i.test(location.hash)) address(''); linked = ''; show(ui.screen === 'choose' ? 'menu' : 'choose');
  }
  function leave() { joined = false; quit(); address(''); show('menu'); }
  Object.assign(act, { friends: () => show('choose'), toJoin: () => { prepare(); show('join'); }, toCreate: () => { prepare(); show('create'); }, jRename() { renaming = true; form(); E.jName.focus(); E.jName.select(); }, jBack: back, cNo: () => make(true), lLeave: leave, lCopy: share, lStart: () => begin(ui.val('rmode'), ui.val('rtheme')), lJoin: late });
  enter.join = join; enter.create = () => make();
  E.join.addEventListener('submit', e => { e.preventDefault(); join(); }); E.create.addEventListener('submit', e => { e.preventDefault(); make(); }); // Enter in a field, the Go key and the red button all end here
  E.jCode.addEventListener('input', e => {
    const v = E.jCode.value, c = readCode(v); if (c !== v && !(e.isComposing && c === v.toUpperCase())) { const at = E.jCode.selectionStart; E.jCode.value = c; const n = v.length === c.length ? at : c.length; E.jCode.setSelectionRange(n, n); } // a phone keyboard in the middle of a word is left alone, CSS shows capitals
    oops('join'); form();
  });
  E.jName.addEventListener('input', form); E.cName.addEventListener('input', () => { asked = ''; oops('create'); form(); });
  for (const f of [E.jName, E.cName]) f.addEventListener('paste', e => { const c = inText(e.clipboardData?.getData('text') || ''); if (!c) return; e.preventDefault(); if (f === E.jName) E.jCode.value = c; else asked = c; form(); }); // a whole link pasted into the name
  for (const f of [E.jName, E.jCode, E.cName, E.lText]) { // typing is not riding: no key leaves the field
    f.addEventListener('keyup', e => e.stopPropagation());
    f.addEventListener('keydown', e => {
      e.stopPropagation(); if (e.isComposing) return;
      if (e.code === 'Escape') { e.preventDefault(); if (f === E.lText) f.blur(); else back(); } else if (e.key === 'Enter' && e.repeat) e.preventDefault();
    });
  }
  const PATHS = ['choose', 'join', 'create'];
  addEventListener('keydown', e => { if (e.code === 'Escape' && !e.repeat && PATHS.includes(ui.screen)) { e.preventDefault(); back(); } });
  /* the on-screen keyboard covers the page without telling the layout: fit the form into what is left */
  const vv = window.visualViewport; let covered = false;
  function fit() {
    const f = document.activeElement, typing = ui.coarse && (ui.screen === 'join' || ui.screen === 'create') && (f === E.jCode || f === E.jName || f === E.cName) && !(vv?.scale > 1.05), hide = typing && vv ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
    const now = typing && (hide > 80 || (vv ? vv.height : innerHeight) < 430); if (!now && !covered) return;
    ui.root.style.setProperty('--kb', (now ? hide : 0) + 'px'); ui.root.style.setProperty('--vt', (now && vv ? Math.max(0, Math.round(vv.offsetTop)) : 0) + 'px'); ui.root.classList.toggle('kb', now);
    if (now) f.scrollIntoView({ block: 'nearest' }); else if (scrollY) scrollTo(0, 0); covered = now;
  }
  if (ui.coarse) { vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit); for (const p of [E.join, E.create]) { p.addEventListener('focusin', fit); p.addEventListener('focusout', () => setTimeout(fit, 120)); } }
  const hashCode = () => { const m = /^#room-([a-z0-9]{4})$/i.exec(location.hash); return m ? m[1].toUpperCase() : ''; };
  let boot = Q.has('auto') && !Q.has('menu') ? '' : hashCode();
  addEventListener('hashchange', () => { const c = hashCode(); if (c && !inRoom() && !busy && (ui.screen === 'menu' || PATHS.includes(ui.screen))) { prepare(c); show('join'); } });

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
  let news = '', newsT = 0;
  function flash(id) { // somebody is in: their line lights up for a moment
    const i = net.players.findIndex(p => p.id === id); if (i < 0 || ui.screen !== 'lobby') return;
    seats[i].li.animate([{ backgroundColor: '#d8141c' }, { backgroundColor: '#d8141c', offset: .4 }, { backgroundColor: 'rgba(216,20,28,0)' }], { duration: 1900, easing: 'ease-out' });
  }
  function came(p) { news = `${p?.name || 'A friend'} is in. `; clearTimeout(newsT); newsT = setTimeout(() => { news = ''; refresh(); }, 5000); }
  function lobby() {
    seat(); const run = running(), isHost = net.isHost, g = net.game, many = net.players.length > 1;
    if (E.lCode.textContent !== net.code) { E.lCode.textContent = net.code; E.lCode.setAttribute('aria-label', [...net.code].join(' ')); }
    text('lBike', state.bike.name); paint(E.lSw, state.bike); if (!copyT) E.lCopy.textContent = inClaude ? 'Copy code' : sharing ? 'Share link' : 'Copy link';
    hidden(E.lOpts, !isHost); hidden(E.lStart, !isHost); hidden(E.lJoin, run !== 'free'); text('lRole', isHost ? (made ? 'Your room' : 'You are the host now') : `You are in ${hostName()}’s room`); text('lCount', `${net.players.length} of ${MAX} in`); const c = run === 'free' ? 'sec' : 'cta'; if (E.lStart.className !== c) E.lStart.className = c; text('lStartT', run ? 'Start a new one for all' : 'Start');
    text('lInfo', net.reconnecting ? LOST : news + (run === 'race' ? (isHost ? 'Race running. You can wait for it to end.' : 'Race running, you’re in the next one.') : run === 'free' ? 'Free ride running.'
      : isHost ? (many ? 'Start when everyone is here.' : `Send the ${inClaude ? 'code' : 'link'} to your friends.`) : `Waiting for ${hostName()} to start.${g ? ` Last pick: ${g.mode === 'race' ? 'race' : 'free ride'}, ${LIGHT[g.theme] || 'day'}.` : ''}`));
  }
  const LOST = 'Reconnecting to the room…', sharing = ui.coarse && !inClaude && !!navigator.share; let copyT = 0;
  const roomLink = () => `${location.origin}${location.pathname}#room-${net.code.toLowerCase()}`;
  async function share() { // phones have a share sheet for this; without one, or if it fails, copy
    if (sharing) try { await navigator.share({ title: 'Redline Boys', text: `Ride with me in Redline Boys. Room code ${net.code}`, url: roomLink() }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    if (net.code) copy();
  }
  async function copy() {
    const t = inClaude ? net.code : roomLink(); let ok = false;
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
    hidden(E.rAgain, !net.isHost); hidden(E.rWait, net.isHost && !net.reconnecting); text('rWait', net.reconnecting ? LOST : `Waiting for ${hostName()}.`);
  }
  enter.results = () => ui.hooks.again();

  /* ---- answers for ui.js ---- */
  function pausePanel() { const v = !!net.live; E.pAgain.hidden = v && !net.isHost; text('pAgain', v ? 'Restart for all' : 'Restart'); text('pMenu', v ? 'Back to the lobby' : 'Quit to menu'); if (v) text('pauseInfo', net.reconnecting ? LOST : 'The ride goes on without you.'); return v; }
  hooks.home = () => { if (inRoom()) { ui.pick('rtheme', state.theme); lobby(); return 'lobby'; } if (notice) { prepare(); E.jCode.value = failedCode = lastCode; form(); oops('join', notice); notice = ''; return 'join'; } if (boot) { prepare(boot); boot = ''; return 'join'; } return ''; };
  hooks.again = () => { if (!inRoom() || !(net.live || ui.screen === 'results')) return false; begin(net.game?.mode || state.mode, net.game?.theme || state.theme); return true; };
  hooks.pause = pausePanel;
  hooks.finish = d => { if (!net.live) return false; snap(); mine = { time: d.time, score: Math.round(d.score), top: state.topSpeed }; results(); show('results'); return true; };

  /* ---- news from the room ---- */
  const recon = document.createElement('div'); recon.className = 'recon'; recon.setAttribute('role', 'status'); recon.textContent = LOST; recon.hidden = true; E.score.parentElement.append(recon);
  const refresh = () => { hidden(recon, !(net.live && net.reconnecting)); if (ui.screen === 'lobby') lobby(); else if (ui.screen === 'results') results(); else if (ui.screen === 'pause') pausePanel(); };
  const riding = () => net.live && (ui.screen === '' || ui.screen === 'crash');
  net.on('players', refresh); net.on('status', refresh); net.on('game', refresh);
  net.on('joined', p => { came(p); refresh(); flash(p?.id); if (riding()) ui.pop('N', `${p?.name || 'A friend'} joined`, 'In the lobby'); });
  net.on('left', p => { news = ''; refresh(); if (riding()) ui.pop('N', `${p?.name || 'A friend'} left`, 'One rider less', 'var(--amber)'); });
  net.on('host', () => { const h = host(); refresh(); if (!h || h.id === hostId) return; const first = !hostId; hostId = h.id; if (!first && riding()) ui.pop('N', h.isMe ? 'You are the host now' : `${h.name} is the host now`, h.isMe ? 'You start the next ride' : 'They start the next ride'); });
  net.on('closed', d => { // the connection is gone: whatever I was doing, back to the join screen, which says why
    if (leaving || !joined) return; joined = false; hostId = ''; news = ''; address(''); notice = d?.reason === 'full' ? 'full' : 'closed';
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
