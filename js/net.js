// Live multiplayer: up to 6 players, join by code. No DOM drawing here; the contract is dev/MULTIPLAYER.md.
//
// Everybody sends one kind of packet, always absolute state, so a lost or repeated one does no harm:
//   { u: sender uid, q: sequence, t: sender's shared clock, l: sender's own clock, f: [riding state], m: {who I am + the game}, e: clock echoes, y: "answer me", x: "bye" }
// m is repeated for half a second after a change and about once a second after that, so control data cannot get lost.
// The transports below only move packets: PeerJS (public web page), claude.ai room presence (artifact), BroadcastChannel (?net=local, tests).
//
// Join order: a newcomer takes the highest number seen + 1. Host = lowest number among the people present, so all agree without voting.
// Clock: NTP style. The host echoes the local send time of each player; the sample with the shortest round trip in 40 s wins.

const MAX = 6, ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', CODE = /^[A-HJKMNP-Z2-9]{4}$/, UID = /^[a-z0-9]{10}$/;
const PEERJS = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js', PEERJS_SRI = 'sha384-x0YgkOr/3UOZP2CRDxGW9e0Q+2Qjyr3uJrm4xU32Y7ZCNAo7Cc7bjhrZMi/dwczu';
// Public STUN only. There is no relay (TURN): the one PeerJS lists by default is gone from DNS. Two players whose networks block direct links
// still meet when the host can reach both (the host passes packets on); somebody who cannot reach the host gets 'network'. Add a TURN entry here if you have one.
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const VERSION = 'v1', PHASES = ['lobby', 'countdown', 'ride', 'crash', 'finish', 'paused'], MODES = ['race', 'free'], THEMES = ['day', 'dusk', 'night'];
const SILENT = 5, SILENT_HIDDEN = 60, RATE = 1 / 15;

const local = () => performance.now() / 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fail = (code, msg) => Object.assign(new Error(msg || code), { code });
const num = (v, lo, hi, d = 0) => (typeof v === 'number' && v >= lo && v <= hi ? v : typeof v === 'number' && v === v ? (v < lo ? lo : hi) : d);
const int = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);
const r3 = v => Math.round(v * 1000) / 1000, r2 = v => Math.round(v * 100) / 100;
const pick = (n, set) => { const a = crypto.getRandomValues(new Uint32Array(n)); let s = ''; for (const v of a) s += set[v % set.length]; return s; };
const newUid = () => pick(10, 'abcdefghijklmnopqrstuvwxyz0123456789');
function cleanName(v) { // 1 to 12 visible characters; no control, invisible or text-direction characters, no piles of accents
  if (typeof v !== 'string') return 'Rider';
  const s = v.slice(0, 200).normalize('NFC').replace(/[\s\p{Z}]+/gu, ' ').replace(/[\p{C}\u115f\u1160\u3164\uffa0\u2800\ufe00-\ufe0f]/gu, '').replace(/(\p{M}{2})\p{M}+/gu, '$1').trim();
  return Array.from(s).slice(0, 12).join('').trim() || 'Rider';
}

/* ====================================================== transports ======================================================
 make(cb) -> { probe, seek, settle (ms), open(code, uid, creating), send(packet, text, control), close(), tick?(now, isHost), relay?(text, from, direct), links?(), expected?(), reset?() }
 cb: text(string, linkUid), packet(object, linkUid), gone(uid), linked(uid), closed(reason), full(), wanted() -> uids others can see      */

function localTransport(cb, opt) {
  let bc = null; const late = () => opt.lag * (1 + Math.random() * .15), lost = () => Math.random() * 100 < opt.loss;
  return {
    kind: 'local', probe: 400, seek: 1600, settle: 600,
    async open(code) {
      if (typeof BroadcastChannel === 'undefined') throw fail('unavailable');
      bc = new BroadcastChannel('redline-boys-' + code.toLowerCase() + '-' + VERSION);
      const me = bc; bc.onmessage = e => { if (bc === me && typeof e.data === 'string') cb.text(e.data, ''); };
    },
    send(p, text) { if (!bc || (lost() && !p.x)) return; const c = bc; if (opt.lag && !p.x) setTimeout(() => { if (c === bc) c.postMessage(text); }, late()); else c.postMessage(text); },
    close() { bc?.close(); bc = null; },
  };
}

function claudeTransport(cb) { // the artifact's room: everything lives in presence, the platform does the rest
  let room = null, off = [], seen = new Map(), missing = new Map(), byPeer = new Map(), base = null, closed = false;
  function scan() {
    if (!room) return; const t = local();
    if (!room.connected()) { missing.clear(); return; } // short breaks are normal: keep everybody
    const here = new Set();
    for (const p of room.peers()) {
      if (p.sameTab || p.kind !== 'viewer') continue; here.add(p.peer); missing.delete(p.peer);
      if (seen.get(p.peer) === p.presence) continue; seen.set(p.peer, p.presence);
      const k = p.presence?.p; if (!k || typeof k !== 'object' || typeof k.u !== 'string') continue;
      if (!byPeer.has(p.peer) || k.m?.j) byPeer.set(p.peer, k.u); // one player per open page
      cb.packet(k, byPeer.get(p.peer));
    }
    for (const id of seen.keys()) if (!here.has(id)) { const m = missing.get(id); if (m === undefined) missing.set(id, t); else if (t - m > 1.5) { seen.delete(id); missing.delete(id); cb.gone(byPeer.get(id), true); byPeer.delete(id); } }
  }
  return {
    kind: 'claude', probe: 1800, seek: 4500, settle: 900, trust: true, // the platform reports who left
    async open(code) {
      const wait = (p, ms) => Promise.race([p, sleep(ms).then(() => null)]);
      base = await wait(Promise.resolve(window.claude.use('room')).catch(() => null), 9000); if (!base) throw fail('unavailable');
      let r; try { r = await wait(base.join('ride-' + code.toLowerCase()), 9000); }
      catch (e) { throw fail(e?.code === 'upstream_error' || e?.code === 'limit_reached' ? 'network' : 'unavailable'); }
      if (!r) throw fail('unavailable'); if (closed) { r.leave().catch(() => {}); throw fail('cancelled'); } room = r;
      const dead = e => { if (room === r) cb.closed(e?.code || 'network'); };
      off.push(r.onPeers(scan, dead), r.onConnection(() => {}, dead));
      for (let i = 0; i < 50 && room === r && !r.connected(); i++) await sleep(100);
      if (room === r && !r.connected()) throw fail('unavailable');
    },
    send(p) { room?.presence({ p }).catch(() => {}); },
    tick: scan,
    online: () => !!room?.connected(),
    close() { closed = true; const r = room; room = null; for (const f of off) f(); off = []; seen.clear(); missing.clear(); byPeer.clear(); if (r) setTimeout(() => r.leave().catch(() => {}), 120); }, // let the bye out first
  };
}

let peerLib = null;
function loadPeer() {
  if (window.peerjs?.Peer) return Promise.resolve(window.peerjs.Peer);
  return peerLib ||= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = PEERJS; s.integrity = PEERJS_SRI; s.crossOrigin = 'anonymous'; s.async = true;
    s.onload = () => (window.peerjs?.Peer ? ok(window.peerjs.Peer) : no(fail('network', 'PeerJS did not start')));
    s.onerror = () => { s.remove(); peerLib = null; no(fail('network', 'PeerJS could not be loaded')); }; document.head.append(s);
  });
}
// Every player has a peer of their own (PRE + uid) and links to all others. The host also keeps a "door": a second peer that
// owns the code. Whoever knocks gets the list of players and links to each of them. A new host opens the door again.
function peerTransport(cb) {
  const PRE = 'redline-boys-p-'; let Peer, me = null, door = null, doorOpen = false, code = '', uid = '', closed = false, host = false, nextDoor = 0, tries = 0, nextFix = 0, doorT = 0;
  const links = new Map(), dialing = new Map(), knocked = new Map(), wanted = new Set();
  const doorId = () => 'redline-boys-' + code.toLowerCase() + '-' + VERSION, opts = { debug: 0, config: { iceServers: ICE } };
  const from = id => (typeof id === 'string' && id.startsWith(PRE) && UID.test(id.slice(PRE.length)) ? id.slice(PRE.length) : '');
  const start = id => new Promise((ok, no) => { // a peer registered with the broker
    const p = new Peer(id, opts); let done = false;
    p.on('open', () => { if (!done) { done = true; ok(p); } });
    p.on('error', e => { if (done) return; done = true; try { p.destroy(); } catch { /* gone */ } no(fail(e.type === 'unavailable-id' ? 'taken' : e.type === 'browser-incompatible' ? 'unavailable' : 'network', String(e.type))); });
  });
  function hook(conn, id) {
    const L = { conn, fast: null };
    conn.on('open', () => {
      if (closed || (!links.has(id) && links.size >= 12)) { conn.close(); return; }
      try { L.fast = conn.peerConnection.createDataChannel('fast', { negotiated: true, id: 101, ordered: false, maxRetransmits: 0 }); L.fast.onmessage = e => { if (!closed && typeof e.data === 'string') cb.text(e.data, id); }; } catch { L.fast = null; }
      links.set(id, L); dialing.delete(id); cb.linked(id);
    });
    conn.on('data', d => { if (!closed && typeof d === 'string') cb.text(d, id); });
    const end = () => { if (links.get(id) === L) { links.delete(id); if (!closed) cb.gone(id); } };
    conn.on('close', end); conn.on('error', end);
  }
  function dial(id) {
    if (closed || !me || me.destroyed || me.disconnected || id === uid || links.has(id) || local() - (dialing.get(id) ?? -99) < 7) return; dialing.set(id, local());
    const c = me.connect(PRE + id, { reliable: true, serialization: 'raw' }); if (c) hook(c, id);
  }
  function knock() { // ask the door who is here
    return new Promise((ok, no) => {
      const c = me.connect(doorId(), { reliable: true, serialization: 'raw' }); if (!c) { no(fail('network')); return; }
      const onErr = e => { if (e.type === 'peer-unavailable' && String(e.message).includes(doorId())) { stop(); no(fail('not_found')); } };
      const stop = () => { me?.off('error', onErr); clearTimeout(late); setTimeout(() => { try { c.close(); } catch { /* gone */ } }, 200); }, late = setTimeout(() => { stop(); no(fail('network')); }, 11000);
      me.on('error', onErr);
      c.on('data', d => { let r = null; try { r = JSON.parse(d); } catch { /* not ours */ } if (!Array.isArray(r?.r)) return; stop(); if (r.full) no(fail('full')); else ok(r.r.filter(x => typeof x === 'string' && UID.test(x) && x !== uid).slice(0, 10)); });
    });
  }
  function useDoor(p) {
    door = p; doorOpen = true; tries = 0;
    p.on('connection', c => {
      const id = from(c.peer); if (!id) { c.close(); return; }
      c.on('open', () => {
        const t = local(); for (const [k, at] of knocked) if (t - at > 12) knocked.delete(k);
        const r = [...new Set([uid, ...links.keys(), ...knocked.keys()])].filter(k => k !== id).slice(0, 10); knocked.set(id, t);
        c.send(JSON.stringify({ r, full: cb.full(id) })); setTimeout(() => { try { c.close(); } catch { /* gone */ } }, 4000);
      });
    });
    p.on('disconnected', () => { doorT = local() + 2; });
  }
  async function claim() { // the host opens the door; if somebody else holds it, the room was split: go and meet them
    nextDoor = Infinity; const my = code;
    try { const p = await start(doorId()); if (closed || !host || my !== code) p.destroy(); else useDoor(p); }
    catch (e) { if (!closed && host && e.code === 'taken' && ++tries > 1 && me && !me.disconnected) knock().then(r => { for (const id of r) if (!links.has(id)) dial(id); }, () => {}); }
    nextDoor = local() + Math.min(8, 1.5 + tries);
  }
  const shut = () => { if (door) { const d = door; door = null; doorOpen = false; d.destroy(); } };
  return {
    kind: 'peer', probe: 0, seek: 12000, settle: 500, expected: () => wanted,
    async open(c, id, creating) {
      if (typeof RTCPeerConnection === 'undefined') throw fail('unavailable');
      code = c; uid = id; closed = false; Peer = await loadPeer(); if (closed) throw fail('cancelled');
      if (creating) { host = true; const p = await start(doorId()); if (closed) { p.destroy(); throw fail('cancelled'); } useDoor(p); }
      const p = await start(PRE + uid); if (closed) { p.destroy(); throw fail('cancelled'); } me = p;
      me.on('connection', k => { const who = from(k.peer); if (who && k.serialization === 'raw') hook(k, who); else k.close(); });
      if (!creating) for (const who of await knock()) { wanted.add(who); dial(who); }
    },
    send(p, text, control) {
      for (const L of links.values()) { const f = L.fast; if (!control && f && f.readyState === 'open') { if (f.bufferedAmount < 16000) try { f.send(text); } catch { /* closing */ } } else if (L.conn.open) L.conn.send(text); }
    },
    relay(text, a, direct) { for (const [id, L] of links) if (id !== a && !direct.includes(id) && L.conn.open) L.conn.send('R' + text); }, // host passes on packets between two players who cannot reach each other
    links: () => [...links.keys()],
    tick(now, isHost, seenByOthers) {
      host = isHost; if (!host && door) shut();
      if (host && !door && now > nextDoor) claim();
      if (me && me.disconnected && !me.destroyed && now > nextFix) { nextFix = now + 4; try { me.reconnect(); } catch { /* next time */ } } // broker line dropped; the ride itself goes on
      if (door && door.disconnected && now > doorT) { doorT = now + 4; if (door.destroyed) { door = null; nextDoor = 0; } else try { door.reconnect(); } catch { door = null; nextDoor = 0; } }
      for (const [id, at] of seenByOthers) if (!links.has(id) && now - at > (uid < id ? 2 : 6)) dial(id); // a link of the mesh is missing
    },
    close() {
      closed = true; const a = me, L = [...links.values()]; me = null; links.clear(); dialing.clear(); wanted.clear(); knocked.clear(); shut();
      if (a) setTimeout(() => { for (const l of L) try { l.conn.close(); } catch { /* gone */ } a.destroy(); }, 250); // let the bye out first
    },
  };
}

/* ====================================================== the room ====================================================== */
export function create(ctx) {
  const Q = new URLSearchParams(location.search), opt = { net: Q.get('net'), lag: +Q.get('lag') || 0, loss: +Q.get('loss') || 0, ...ctx.netOpts };
  const S = ctx.state, bikeOk = new Set((ctx.bikes?.BIKES || []).map(b => b.id)); if (!bikeOk.size) bikeOk.add('vanta');
  const L0 = ctx.ROAD ? ctx.ROAD.LEFT_WALL : -30, R0 = ctx.ROAD ? ctx.ROAD.RIGHT_WALL : 30;
  const kind = opt.net === 'local' ? 'local' : window.claude?.use ? 'claude' : 'peer';
  if (kind === 'claude') try { Promise.resolve(window.claude.use('room')).catch(() => {}); } catch { /* asked again later */ } // can take long: ask early
  const makeT = kind === 'local' ? cb => localTransport(cb, opt) : kind === 'claude' ? claudeTransport : peerTransport;

  /* ---------- players ---------- */
  const player = (id, isMe) => ({ id, name: 'Rider', isMe, isHost: false, bike: 'vanta', phase: 'lobby', in: false, s: 0, x: 0, xv: 0, speed: 0, lean: 0, wheelie: 0, throttle: 0, brake: 0, rpm: 1300, finish: 0, top: 0, score: 0 });
  // what I know about one other player. S, V: shown place and speed; e, de: smoothed difference to the extrapolated one (x: the same sideways)
  const record = id => ({ id, P: player(id, false), o: 0, j: 1, hid: 0, q: -1, qf: -1, mrev: '', silent: 0, cut: false, asked: 0, d: null, game: '', fin: 0, el: 0, er: 0, ea: 0, pend: false,
    has: false, fresh: false, snapN: -1, snap: true, at: 0, pt: 0, ps: 0, px: 0, pxv: 0, pv: 0, pa: 0, plean: 0, pwh: 0, pthr: 0, pbrk: 0, prpm: 1300, e: 0, de: 0, ex: 0, dex: 0, V: 0, XV: 0 });
  const recs = new Map(), dead = new Set(), listeners = {}, others = new Map();
  let me = player('', true), T = null, sess = 0, joining = false, order = 0, maxOrder = 0, hostId = '', hidden = document.hidden ? 1 : 0, playing = '';
  const net = {
    status: 'off', code: '', isHost: false, myId: '', players: [], remotes: [], game: null, live: false, kind,
    now, T: () => (net.game ? now() - net.game.at : 0), create: createRoom, join: joinRoom, leave: () => stop(null), setName(n) { me.name = cleanName(n); touch(); emit('players'); },
    startGame, enter, exit, update, on(ev, fn) { (listeners[ev] ||= new Set()).add(fn); return () => listeners[ev].delete(fn); },
    debug: { recs, get offset() { return off; }, get rtt() { return bestDelay; }, get transport() { return T; }, stats: { out: 0, in: 0, bytes: 0, snaps: 0 } },
  };
  const stats = net.debug.stats;
  function emit(ev, d) { const l = listeners[ev]; if (l) for (const f of [...l]) try { f(d); } catch (e) { console.error('[net on ' + ev + ']', e); } }

  /* ---------- shared clock ---------- */
  const C = 24, cOff = new Float64Array(C), cDly = new Float64Array(C), cAt = new Float64Array(C).fill(-1e9);
  let off = 0, offT = 0, cn = 0, samples = 0, bestDelay = 0, lastSample = -1e9, tickAt = local(), ft = 0;
  function now() { return local() + off; }
  function sample(o, d) {
    const t = local(); if (!(d > -.01 && d < 6)) return; cOff[cn] = o; cDly[cn] = d; cAt[cn] = t; cn = (cn + 1) % C; samples++; lastSample = t;
    let b = -1; for (let i = 0; i < C; i++) if (t - cAt[i] < 40 && (b < 0 || cDly[i] < cDly[b])) b = i;
    offT = cOff[b]; bestDelay = cDly[b];
  }
  function clearClock() { cAt.fill(-1e9); samples = 0; cn = 0; lastSample = -1e9; }
  function slew(t) { // called often; while riding the clock is only bent, never set back
    const dt = Math.min(2, Math.max(0, t - tickAt)); tickAt = t; if (net.isHost) { offT = off; return; }
    const e = offT - off; if (e === 0) return;
    if (!net.live || e > 2) { off = offT; return; }
    const lim = (Math.abs(e) > .25 ? .3 : .03) * dt; off += Math.max(-lim, Math.min(lim, e * Math.min(1, dt * 2)));
  }

  /* ---------- sending ---------- */
  let seq = 0, sentAt = -1e9, metaAt = -1e9, burst = -1e9, reply = false, snapN = 0, upAt = -1e9, prevPhase = '', prevS = 0, silentTick = local(), lastBike = '';
  const touch = () => { burst = local() + .5; };
  function phaseNow() { const p = S.phase; return !net.live ? 0 : Math.max(0, PHASES.indexOf(p)); }
  function buildMeta() {
    const g = net.game, m = { v: 1, o: order, x: maxOrder, n: me.name, b: me.bike };
    if (joining) m.j = 1; if (hidden) m.h = 1; if (playing) m.i = playing; if (me.finish) m.fin = r3(me.finish);
    if (g) m.g = [g.id, g.n, MODES.indexOf(g.mode), THEMES.indexOf(g.theme), g.seed, r3(g.at), g.grid]; if (T?.links) m.d = T.links(); return m;
  }
  function send(t, stamp) {
    if (!T) return;
    const riding = phaseNow() > 0, withMeta = T.trust || t < burst || reply || !riding || t - metaAt > 1; const ctl = reply || t < burst || !riding;
    const still = t - upAt > .3 || frozen, k = slow > .95 ? 1 : slow; // no frames any more (paused, hidden tab): I stand still
    const tn = now(), p = { u: net.myId, q: ++seq, t: r3(tn), l: r3(t) };
    p.f = [Math.round(((stamp || tn) - tn) * 1000), r2(S.s), r2(S.x), still ? 0 : r2(S.xv * k), still ? 0 : r2(S.speed * k), r3(S.lean), r3(S.wheelie), r2(S.throttle), r2(S.brake), Math.round(S.rpm), Math.round(S.topSpeed), Math.round(S.score), PHASES.indexOf(me.phase), snapN];
    if (withMeta) { p.m = buildMeta(); metaAt = t; }
    if (hungry(t)) p.w = 1;
    if (net.isHost) for (let n = 0; n < 2; n++) { // clock echoes: at most two per packet, whoever has waited longest
      let b = null; for (const r of recs.values()) if (r.pend && (!b || r.ea < b.ea)) b = r; if (!b) break; (p.e ||= []).push(b.id, b.el, b.er); b.pend = false; b.ea = t; }
    if (joining && !order) p.y = 1; else for (const r of recs.values()) if (r.silent > 2.6 && t - r.asked > .6) { r.asked = t; p.y = 1; }
    reply = false; sentAt = t; const text = JSON.stringify(p); stats.out++; stats.bytes += text.length; T.send(p, text, ctl);
  }
  const hungry = t => T && !net.isHost && hostId && (samples < 6 ? t - lastSample > .1 : t - lastSample > 4);

  /* ---------- receiving: nothing in here is trusted ---------- */
  function onText(text, link) {
    if (text.length > 4000) return; let rel = false; if (text[0] === 'R') { rel = true; text = text.slice(1); }
    let p; try { p = JSON.parse(text); } catch { return; } onPacket(p, rel ? '' : link, rel ? null : text);
  }
  function onPacket(p, link, text) {
    if (!T || !p || typeof p !== 'object' || typeof p.u !== 'string' || !UID.test(p.u) || p.u === net.myId || dead.has(p.u) || (link && link !== p.u)) return;
    const t = local(), q = int(p.q, 0, 1e9, -1); let r = recs.get(p.u);
    if (net.isHost && text && r?.d && T.relay) T.relay(text, p.u, r.d);
    if (p.x === 1) { dead.add(p.u); if (dead.size > 200) dead.delete(dead.values().next().value); drop(p.u); return; }
    if (!r) { if (recs.size >= 14) return; r = record(p.u); recs.set(p.u, r); touch(); }
    if (q < 0 || q === r.q || q < r.q - 400) return; stats.in++; r.silent = 0; r.cut = false; const newest = q > r.q; if (newest) r.q = q;
    if (typeof p.l === 'number' && p.l > r.el - 5 && newest) { r.el = p.l; r.er = r3(now()); r.pend = true; if (p.w) reply = reply || t - sentAt > .09; }
    if (p.y) reply = true;
    if (p.m && typeof p.m === 'object' && newest) onMeta(r, p.m);
    if (Array.isArray(p.f) && q > r.qf && typeof p.t === 'number' && p.t > -1e7 && p.t < 1e7) { r.qf = q; onState(r, p.f, p.t); }
    if (p.u === hostId && Array.isArray(p.e) && newest) for (let i = 0; i + 2 < Math.min(18, p.e.length); i += 3) if (p.e[i] === net.myId && typeof p.e[i + 1] === 'number' && typeof p.e[i + 2] === 'number' && typeof p.t === 'number') {
      const t1 = p.e[i + 1], t2 = p.e[i + 2]; if (t - t1 < 20 && t >= t1 - .01) sample(((t2 - t1) + (p.t - t)) / 2, (t - t1) - (p.t - t2)); }
    pump();
  }
  function onMeta(r, m) {
    if (m.v !== 1) return; const P = r.P, key = JSON.stringify(m); if (key === r.mrev) return; r.mrev = key; let ch = false;
    r.o = int(m.o, 0, 1e6, 0); r.j = m.j ? 1 : 0; r.hid = m.h ? 1 : 0; maxOrder = Math.max(maxOrder, int(m.x, 0, 1e6, 0), r.o);
    const n = cleanName(m.n), b = bikeOk.has(m.b) ? m.b : 'vanta'; if (n !== P.name) { P.name = n; ch = true; } if (b !== P.bike) { P.bike = b; ch = true; }
    r.game = typeof m.i === 'string' ? m.i.slice(0, 12) : ''; r.fin = num(m.fin, 0, 36000); r.d = Array.isArray(m.d) ? m.d.filter(x => typeof x === 'string' && UID.test(x)).slice(0, 12) : null;
    if (m.g) onGame(m.g); const inn = !!net.game && r.game === net.game.id; if (inn !== P.in) { P.in = inn; r.snap = true; ch = true; } P.finish = inn ? r.fin : 0;
    const known = net.players.includes(P); arrange(); if (ch && known) emit('players');
  }
  function onGame(g) { // everybody repeats the game they know, so it survives a host who leaves; the later one wins
    if (!Array.isArray(g) || typeof g[0] !== 'string' || !/^[a-z0-9]{6}$/.test(g[0])) return; const n = int(g[1], 1, 1e6, 0), c = net.game; if (!n || (c && (n < c.n || (n === c.n && g[0] <= c.id)))) return;
    if (!MODES[g[2]] || !THEMES[g[3]] || !Number.isInteger(g[4]) || g[4] < 0 || g[4] > 2 ** 31 || typeof g[5] !== 'number' || !(Math.abs(g[5]) < 1e7) || !Array.isArray(g[6])) return;
    setGame({ id: g[0], n, mode: MODES[g[2]], theme: THEMES[g[3]], seed: g[4], at: g[5], grid: g[6].filter(x => typeof x === 'string' && UID.test(x)).slice(0, MAX) });
  }
  function setGame(g) {
    net.game = g; playing = ''; me.in = false; me.finish = 0; for (const r of recs.values()) { r.P.in = r.game === g.id; r.P.finish = r.P.in ? r.fin : 0; r.snap = true; } touch();
    if (!joining) { emit('game', g); emit('players'); }
  }
  function onState(r, f, t) {
    for (let i = 0; i < 14; i++) if (typeof f[i] !== 'number' || f[i] !== f[i]) return;
    const pt = t + num(f[0], -500, 500) / 1000, v = num(f[4], 0, 160), gap = pt - r.pt, ph = PHASES[f[12]] || 'lobby', P = r.P;
    const a = r.has && gap > .02 && gap < .4 ? num((v - r.pv) / gap, -22, 16) : 0; r.pa = r.has && gap < .4 ? r.pa + (a - r.pa) * .6 : 0;
    if (f[13] !== r.snapN) { r.snapN = f[13]; r.snap = true; } if (!r.has) { r.has = true; r.snap = true; } if (v < .05) r.pa = 0;
    r.pt = pt; r.at = local(); r.ps = num(f[1], -1e4, 1e7); r.px = num(f[2], L0, R0); r.pxv = num(f[3], -40, 40); r.pv = v; r.plean = num(f[5], -1.2, 1.2); r.pwh = num(f[6], -.3, 1.5); r.pthr = num(f[7], 0, 1); r.pbrk = num(f[8], 0, 1); r.prpm = num(f[9], 0, 16000);
    P.top = num(f[10], 0, 400); P.score = num(f[11], 0, 1e9); r.fresh = true;
    if (r.at - upAt > .2) { target(r, now(), r.at); P.s = tS; P.x = tX; P.speed = r.V = tV; P.xv = r.XV = tXV; r.snap = true; } // no frames right now (just joined, garage open): still show where they are
    if (ph !== P.phase) { P.phase = ph; if (net.players.includes(P)) emit('players'); }
  }

  /* ---------- who is here, who is host ---------- */
  const rank = (a, b) => a.j - b.j || a.o - b.o || (a.id < b.id ? -1 : 1), row = [], mine = { id: '', j: 1, o: 0, P: null };
  function ranking() { row.length = 0; mine.id = net.myId; mine.j = joining ? 1 : 0; mine.o = order; mine.P = me; row.push(mine); for (const r of recs.values()) if (r.o > 0) row.push(r); return row.sort(rank); }
  function arrange() {
    if (!T || joining) return; const l = ranking(), at = l.indexOf(mine);
    if (at >= MAX) { if (net.status === 'on') stop('full'); else quit(); return; } // two came in at the very same time and the last seat went to the other one
    const want = l.filter((r, i) => i < MAX && !r.j), before = net.players.slice(); let ch = before.length !== want.length;
    for (let i = 0; i < want.length; i++) if (before[i] !== want[i].P) ch = true; if (!ch) return;
    net.players.length = 0; net.remotes.length = 0; for (const r of want) { net.players.push(r.P); if (r !== mine) net.remotes.push(r.P); }
    const h = net.players[0].id, hc = h !== hostId; if (hc) { slew(local()); if (hostId) offT = off; clearClock(); hostId = h; net.isHost = h === net.myId; touch(); }
    for (const p of net.players) p.isHost = p.id === h;
    if (net.status === 'on') { for (const p of net.players) if (!before.includes(p)) emit('joined', { name: p.name, id: p.id }); for (const p of before) if (!net.players.includes(p)) emit('left', { name: p.name, id: p.id }); }
    if (hc) emit('host', { id: h, isHost: net.isHost }); emit('players');
  }
  function drop(id) { if (recs.delete(id)) arrange(); }

  /* ---------- heartbeat: runs from a timer, from every message and from update(), because hidden tabs get few timer ticks ---------- */
  function pump() {
    if (!T) return; const t = local(); slew(t);
    if (S.bike && S.bike.id !== lastBike) { lastBike = S.bike.id; me.bike = bikeOk.has(lastBike) ? lastBike : 'vanta'; touch(); emit('players'); }
    const ph = PHASES[phaseNow()]; if (ph !== me.phase) { me.phase = ph; touch(); emit('players'); }
    const riding = net.live && ph !== 'lobby', ups = t - upAt < .15; // while frames run, update() sends the riding state
    const every = joining ? .12 : reply ? .03 : t < burst || hungry(t) ? .1 : riding ? (ph === 'paused' || hidden ? .5 : RATE) : 2;
    if (!(riding && ups) && t - sentAt >= every - .002) send(t, 0);
  }
  function beat() {
    if (!T) return; pump(); if (!T) return; const t = local(), dt = Math.min(1.2, t - silentTick); silentTick = t; // time I slept through myself does not count against others
    if (T.trust && T.online && !T.online()) { /* my own line is down */ } else if (!joining) for (const r of recs.values()) {
      r.silent += dt; const lim = T.trust ? 90 : r.hid && !r.cut ? SILENT_HIDDEN : SILENT; if (r.silent > 2.6 && t - r.asked > .6) reply = true; if (r.silent > lim) drop(r.id); if (!T) return; }
    if (T.tick) {
      if (T.links) { for (const r of recs.values()) if (r.d) for (const id of r.d) if (id !== net.myId && !dead.has(id) && !others.has(id)) others.set(id, t); for (const id of others.keys()) { let ok = false; for (const r of recs.values()) if (r.d?.includes(id)) ok = true; if (!ok || dead.has(id)) others.delete(id); } }
      T.tick(t, net.isHost, others);
    }
  }
  let timer = 0;

  /* ---------- create, join, leave ---------- */
  const cbs = my => { const ok = f => (...a) => (sess === my ? f(...a) : undefined); return {
    text: ok(onText), packet: ok((p, link) => onPacket(p, link, null)), linked: ok(() => { touch(); pump(); }), closed: ok(reason => { if (net.status === 'on') stop(reason === 'full' ? 'full' : 'network'); }),
    gone: ok((id, sure) => { const r = recs.get(id); if (!r) return; if (sure) drop(id); else { r.cut = true; r.silent = Math.max(r.silent, 3.4); } touch(); }), // it may still be heard through the host
    full: id => { let n = 0; for (const p of net.players) if (p.id !== id) n++; return n >= MAX; },
  }; };
  function begin(code, name) {
    const my = ++sess; clearInterval(timer); recs.clear(); dead.clear(); others.clear(); net.players.length = net.remotes.length = 0; net.game = null; net.live = false; playing = ''; hostId = ''; net.isHost = false; order = maxOrder = 0; seq = 0; snapN = 0; joining = true;
    const n = me.name; me = player(newUid(), true); me.name = name === undefined ? n : cleanName(name); me.bike = bikeOk.has(S.bike?.id) ? S.bike.id : 'vanta'; lastBike = S.bike?.id || ''; net.myId = me.id; net.code = code; clearClock(); burst = metaAt = sentAt = -1e9; silentTick = tickAt = local(); reply = false;
    T = makeT(cbs(my)); if (net.status !== 'connecting') { net.status = 'connecting'; emit('status', net.status); } return my;
  }
  const gone = my => { if (my !== sess) throw fail('cancelled'); };
  function quit() { const t = T; if (!t) return; T = null; clearInterval(timer); const p = { u: net.myId, q: ++seq, x: 1 }; try { t.send(p, JSON.stringify(p), true); } catch { /* line is gone */ } try { t.close(); } catch { /* line is gone */ } }
  function stop(reason) {
    if (net.status === 'off') return; sess++; quit(); recs.clear(); net.players.length = net.remotes.length = 0; net.game = null; net.live = false; net.code = ''; net.isHost = false; hostId = ''; playing = ''; joining = false; me.in = false; me.phase = 'lobby'; me.finish = 0;
    net.status = 'off'; emit('status', 'off'); emit('players'); if (reason) emit('closed', { reason });
  }
  const settled = () => { let n = 0; for (const r of recs.values()) if (r.o > 0 && !r.j) n++; return n; };
  function ready() { joining = false; prevPhase = S.phase; prevS = S.s; touch(); arrange(); if (!T) throw fail('full'); net.status = 'on'; timer = setInterval(beat, 50); emit('status', 'on'); emit('players'); beat(); }
  async function createRoom(name) {
    if (net.status !== 'off') stop(null);
    for (let i = 0; i < 6; i++) {
      const code = pick(4, ALPHA), my = begin(code, name), t = T;
      try {
        await limit(t.open(code, net.myId, true), 12000); gone(my);
        if (t.probe) { const end = local() + t.probe / 1000; while (local() < end && !settled()) { if (t.tick) t.tick(local(), false, others); send(local(), 0); await sleep(90); gone(my); } if (settled()) throw fail('taken'); }
        for (const id of [...recs.keys()]) recs.delete(id); order = maxOrder = 1; off = offT = 100 - local(); ft = now(); ready(); return code; // the room's clock starts at 100 s
      } catch (e) { if (my !== sess) throw fail('cancelled'); if (e.code === 'taken' && i < 5) { quit(); continue; } stop(null); throw e.code ? e : fail('network', String(e)); }
    }
  }
  async function joinRoom(code, name) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!CODE.test(code)) throw fail('bad_code'); if (net.status !== 'off') stop(null);
    const my = begin(code, name), t = T, t0 = local(), spin = async (sec, done) => { const end = local() + sec; while (local() < end && !done()) { if (t.tick && t.kind !== 'peer') t.tick(local(), false, others); pump(); await sleep(40); gone(my); } return done(); };
    try {
      await limit(t.open(code, net.myId, false), t.kind === 'claude' ? 22000 : 11800); gone(my);
      const left = () => Math.max(.5, 12 - (local() - t0)); // for the whole of it
      if (!await spin(t.kind === 'peer' ? left() : t.seek / 1000, settled)) throw fail(t.kind === 'peer' ? 'network' : 'not_found');
      await spin(t.expected ? Math.min(3, left()) : t.settle / 2000, () => t.expected && [...t.expected()].every(id => recs.has(id) && recs.get(id).mrev));
      if (settled() >= MAX) throw fail('full');
      order = maxOrder + 1; touch(); electTemp(); const tSettle = local();
      await spin(Math.min(4, left()), () => { let hi = 0; for (const r of recs.values()) if (!r.j) hi = Math.max(hi, r.o); if (order <= hi) { order = maxOrder + 1; touch(); } const w = local() - tSettle; return w > t.settle / 1000 && samples >= (w > 1.6 ? 1 : 3); });
      if (!samples) throw fail('network', 'no clock');
      if (!settled()) throw fail('not_found'); if (ranking().indexOf(mine) >= MAX) throw fail('full');
      off = offT; ft = now(); ready();
    } catch (e) { if (my !== sess) throw fail('cancelled'); stop(null); throw e.code ? e : fail('network', String(e)); }
  }
  function electTemp() { let h = null; for (const r of recs.values()) if (r.o > 0 && !r.j && (!h || rank(r, h) < 0)) h = r; if (h) hostId = h.id; } // whose clock to read while I am still joining
  const limit = (p, ms) => new Promise((ok, no) => { const h = setTimeout(() => no(fail('network', 'no answer')), ms); p.then(v => { clearTimeout(h); ok(v); }, e => { clearTimeout(h); no(e); }); });

  /* ---------- the ride ---------- */
  function startGame({ mode = 'race', theme = 'day' } = {}) {
    if (net.status !== 'on' || !net.isHost) return null;
    const g = { id: pick(6, 'abcdefghijklmnopqrstuvwxyz0123456789'), n: (net.game?.n || 0) + 1, mode: MODES.includes(mode) ? mode : 'race', theme: THEMES.includes(theme) ? theme : 'day', seed: crypto.getRandomValues(new Uint32Array(1))[0] >>> 2, at: r3(now() + 4), grid: net.players.map(p => p.id) };
    setGame(g); pump(); return g;
  }
  function enter() { if (net.status !== 'on' || !net.game) return; net.live = true; playing = net.game.id; me.in = true; me.finish = 0; snapN = (snapN + 1) % 1000; prevPhase = ''; prevS = S.s; for (const r of recs.values()) r.snap = true; touch(); pump(); emit('players'); }
  function exit() { if (!net.live) return; net.live = false; playing = ''; me.in = false; touch(); pump(); emit('players'); }

  let tS = 0, tV = 0, tX = 0, tXV = 0, slow = 1, lastT = 0, frozen = false; // frozen: paused, the place stands still although the speed is kept for later
  function target(r, at, wall) { // where the last packet says this rider is at clock time `at`
    let d = at - r.pt; if (d < -.2) d = -.2; const over = wall - r.at - .5; let tail = 0, k = 1;
    if (over > 0) { d -= over; k = Math.exp(-over / .6); tail = .6 * (1 - k); } if (d > 1) d = 1; // half a second without news: let it roll out
    const v = r.pv, a = r.pa; let da = d < 0 ? 0 : d > .35 ? .35 : d; if (a < 0 && v + a * da < 0) { da = v / -a; tS = r.ps + v * da * .5; tV = 0; }
    else { const ve = v + a * da; tS = r.ps + (d < 0 ? v * d : v * da + .5 * a * da * da + ve * (d - da)) + ve * tail; tV = ve * k; }
    if (d < 0) d = 0; if (d < .2) { tX = d; tXV = 1; } else { tXV = Math.exp(-(d - .2) * 15); tX = .2 + (1 - tXV) / 15; } if (over > 0) tXV = 0; tX = r.px + r.pxv * tX; tXV *= r.pxv;
    if (tX < L0) { tX = L0; tXV = 0; } else if (tX > R0) { tX = R0; tXV = 0; }
  }
  function update(dt, state) {
    if (!T || net.status !== 'on') return; const t = local(); slew(t); upAt = t;
    // frame time: steps with the game's own dt, so that places and time stamps fit together although frames are not called at even moments
    const f0 = ft, n = t + off, diff = n - (ft + dt); if (diff > .12 || diff < -.12) ft = n; else ft += dt + diff * Math.min(1, dt * (1 + Math.min(5, Math.abs(diff) * 200)));
    const real = t - lastT; lastT = t; if (real > 0 && real < .5) slow += (Math.min(1, dt / real) - slow) * Math.min(1, real * 3); // below 20 fps the game runs in slow motion: tell the others the speed I really make
    const jump = state.s - prevS; if ((prevPhase === 'crash' && state.phase === 'ride') || jump < -3 || jump > state.speed * dt + 15) { snapN = (snapN + 1) % 1000; sentAt = -1e9; }
    frozen = jump === 0 && state.speed > .05; if (state.phase !== prevPhase) sentAt = -1e9; // tell a new phase at once
    if (net.live && state.phase === 'finish' && prevPhase !== 'finish' && !me.finish) { me.finish = r3(state.raceTime); touch(); emit('players'); }
    prevPhase = state.phase; prevS = state.s;
    me.s = state.s; me.x = state.x; me.xv = state.xv; me.speed = state.speed; me.lean = state.lean; me.wheelie = state.wheelie; me.throttle = state.throttle; me.brake = state.brake; me.rpm = state.rpm; me.top = state.topSpeed; me.score = state.score;
    pump(); if (!T) return; if (net.live && me.phase !== 'lobby' && t - sentAt >= (state.phase === 'paused' && (frozen || state.speed < .05) ? .5 : RATE - .004)) send(t, ft);
    const w = 8, ew = Math.exp(-w * dt), kf = 1 - Math.exp(-12 * dt);
    for (let i = 0; i < net.remotes.length; i++) {
      const P = net.remotes[i], r = recs.get(P.id); if (!r || !r.has) continue;
      if (r.fresh && !r.snap) { r.fresh = false; target(r, f0, t - dt); r.e = P.s - tS; r.de = r.V - tV; r.ex = P.x - tX; r.dex = r.XV - tXV; } // new facts: keep place and speed on screen, let the difference melt
      target(r, ft, t);
      if (r.snap || r.e > 40 || r.e < -40) { if (!r.snap) stats.snaps++; r.snap = r.fresh = false; r.e = r.de = r.ex = r.dex = 0; P.lean = r.plean; P.wheelie = r.pwh; P.rpm = r.prpm; }
      else { let b = r.de + w * r.e; r.e = (r.e + b * dt) * ew; r.de = r.de * ew - w * b * dt * ew; b = r.dex + w * r.ex; r.ex = (r.ex + b * dt) * ew; r.dex = r.dex * ew - w * b * dt * ew; }
      P.s = tS + r.e; r.V = tV + r.de; P.speed = r.V > 0 ? r.V : 0; P.x = tX + r.ex; P.xv = r.XV = tXV + r.dex;
      P.lean += (r.plean - P.lean) * kf; P.wheelie += (r.pwh - P.wheelie) * kf; P.throttle += (r.pthr - P.throttle) * kf; P.brake += (r.pbrk - P.brake) * kf; P.rpm += (r.prpm - P.rpm) * kf;
    }
  }

  /* ---------- page life ---------- */
  document.addEventListener('visibilitychange', () => { hidden = document.hidden ? 1 : 0; if (!T || net.status !== 'on') return; if (hidden) upAt = -1e9; touch(); send(local(), 0); });
  addEventListener('pagehide', () => stop('left'));
  ctx.net = net;
  return { update, net };
}
