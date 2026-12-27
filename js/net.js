// Live multiplayer: up to 6 players, join by code. No DOM drawing here; the contract is dev/MULTIPLAYER.md.
//
// Everybody sends one kind of packet, always absolute state, so a lost or repeated one does no harm:
//   { u: sender uid, q: sequence, t: sender's shared clock, l: sender's own clock, f: [riding state], m: {who I am + the game}, e: clock echoes, y: "answer me", x: "bye" }
// m is repeated for half a second after a change and about once a second after that, so control data cannot get lost.
// The transports below only move packets: PeerJS + encrypted relay (public web page), claude.ai room presence (artifact), BroadcastChannel (?net=local, tests).
//
// Join order: a newcomer takes the highest number seen + 1. Host = whoever created the room (this browser remembers it, so a reload or a lost
// connection does not cost them the room); while they are away, the lowest number among the people present. So all agree without voting.
// When the host goes silent without a goodbye nobody takes over at once: net.reconnecting is true while we look for them on every way (see beat()).
// Clock: NTP style. The host echoes the local send time of each player; the sample with the shortest round trip in 40 s wins.

const MAX = 6, ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', CODE = /^[A-HJKMNP-Z2-9]{4}$/, UID = /^[a-z0-9]{10}$/;
const PEERJS = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js', PEERJS_SRI = 'sha384-x0YgkOr/3UOZP2CRDxGW9e0Q+2Qjyr3uJrm4xU32Y7ZCNAo7Cc7bjhrZMi/dwczu';
// Public STUN only, no TURN: pairs that cannot link directly go through the host or js/relay.js. Add a TURN entry here if you ever have one.
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const VERSION = 'v1', PHASES = ['lobby', 'countdown', 'ride', 'crash', 'finish', 'paused'], MODES = ['race', 'free'], THEMES = ['day', 'dusk', 'night'];
const SILENT = 5, SILENT_HIDDEN = 60, HOST_LOST = 3.6, TAKE_OVER = 20, GIVE_UP = 26, OFFLINE = 60, RATE = 1 / 15;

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
 make(cb) -> { probe, seek, settle (ms), open(code, uid, creating, own), send(packet, text, control), close(), tick?(now, isHost, records, seen, hostId, trouble), and for the peer one: verdict, expected, links, listening, pass, hostState, seekHost, wake }
 cb: text(string, linkUid; '*' = relay), packet(object, linkUid), gone(uid), linked(uid), closed(reason), full(uid)      */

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
// Two ways into the same room, used side by side:
//  direct  every player has a peer of their own (PRE + uid) and a WebRTC link to each of the others. The host also keeps a "door": a second peer
//          that owns the code. Whoever knocks gets the list of players and links to each of them. A new host opens the door again.
//  relay   js/relay.js, for pairs that cannot link (strict networks) and for when the PeerJS broker is down. The host always listens there; a guest
//          goes there when joining takes longer than a moment, or when somebody can be reached neither directly nor through the host.
// Switches for tests: ?direct=0 WebRTC never gets through, ?broker=0 the PeerJS broker is down, ?relay=0 no relay.
function peerTransport(cb, opt) {
  const PRE = 'redline-boys-p-', FRESH = 3.4; let Peer = null, me = null, door = null, code = '', uid = '', closed = false, host = false, cut = false, aw = 0, lastT = local(), hbAt = 0;
  let nextDoor = 0, tries = 0, nextFix = 0, doorT = 0, nextMe = Infinity, meBusy = false, quick = 1; // aw: seconds this page has been awake
  let D = '', knocking = false, lastKnock = { at: -99, res: '' }, wantRelay = false, relay = null, relayBusy = false, relayErr = false, relayAt = 0, idle = 0, heardR = -99, sentC = -99, sentF = -99, opened = 0;
  const links = new Map(), calls = new Map(), lost = new Map(), knocked = new Map(), wanted = new Set(); let recs = new Map(), hostId = '', needs = [];
  const doorId = () => 'redline-boys-' + code.toLowerCase() + '-' + VERSION;
  const opts = () => ({ debug: 0, config: opt.direct === '0' ? { iceServers: [], iceTransportPolicy: 'relay' } : { iceServers: ICE } });
  const from = id => (typeof id === 'string' && id.startsWith(PRE) && UID.test(id.slice(PRE.length)) ? id.slice(PRE.length) : '');
  const online = () => !cut && navigator.onLine !== false, meUp = () => !!me && !me.destroyed && !me.disconnected;
  const fresh = id => { const L = links.get(id); return !!L && aw - L.heard < FRESH; };

  /* ---- direct ---- */
  const start = id => new Promise((ok, no) => { // a peer registered with the broker
    if (opt.broker === '0' || !online()) { setTimeout(() => no(fail('network', 'broker')), 200); return; }
    const p = new Peer(id, opts()); let done = false; const end = e => { if (done) return; done = true; clearTimeout(late); try { p.destroy(); } catch { /* gone */ } no(e); }, late = setTimeout(() => end(fail('network', 'broker is silent')), 8000);
    p.on('open', () => { if (!done) { done = true; clearTimeout(late); ok(p); } });
    p.on('error', e => end(fail(e.type === 'unavailable-id' ? 'taken' : e.type === 'browser-incompatible' ? 'unavailable' : 'network', String(e.type))));
  });
  async function register() { // my own peer; tried again later when the broker cannot be reached
    if (me || meBusy) return; meBusy = true; nextMe = Infinity;
    try {
      Peer ||= await loadPeer(); if (closed) throw fail('cancelled'); const p = await start(PRE + uid); if (closed || cut) { p.destroy(); throw fail('cancelled'); } me = p;
      p.on('connection', k => { const who = from(k.peer); if (who && k.serialization === 'raw') hook(k, who); else k.close(); });
      p.on('disconnected', () => { nextFix = Math.max(nextFix, aw + .5); });
    } finally { meBusy = false; if (!me) nextMe = aw + 10; }
  }
  function hook(conn, id) {
    const L = { conn, fast: null, ok: false, heard: aw, at: aw, hi: 0 };
    conn.on('open', () => {
      if (closed || cut || (!links.has(id) && links.size >= 12)) { conn.close(); return; }
      try { L.fast = conn.peerConnection.createDataChannel('fast', { negotiated: true, id: 101, ordered: false, maxRetransmits: 0 }); L.fast.onmessage = e => { if (closed || typeof e.data !== 'string') return; L.ok = true; got(L, id, e.data); }; } catch { L.fast = null; }
      const old = links.get(id); L.heard = L.at = aw; links.set(id, L); lost.delete(id); if (old) setTimeout(() => { try { old.conn.close(); } catch { /* gone */ } }, 3000); cb.linked(id);
    });
    conn.on('data', d => { if (!closed && typeof d === 'string') got(L, id, d); });
    const end = () => { if (links.get(id) === L) { links.delete(id); lost.set(id, aw); if (!closed) cb.gone(id); } };
    conn.on('close', end); conn.on('error', end);
  }
  function got(L, id, d) { if (cut) return; L.heard = aw; if (d !== 'F') cb.text(d, id); } // 'F': the fast channel says hello, until then everything goes over the reliable one
  function dial(id) {
    const c = calls.get(id) || { at: -99, n: 0 }; if (closed || cut || !meUp() || id === uid || fresh(id) || aw - c.at < [0, 1.5, 4, 8, 15, 30][Math.min(5, c.n)]) return; c.at = aw; c.n++; calls.set(id, c);
    const k = me.connect(PRE + id, { reliable: true, serialization: 'raw' }); if (k) { hook(k, id); setTimeout(() => { if (!k.open) try { k.close(); } catch { /* gone */ } }, 15000); }
  }
  // ask the door who is here. free: nobody answers for the code. held: somebody does (their answer came through the broker), but no link comes about
  function knock() {
    if (!meUp()) return Promise.resolve({ res: 'net' }); if (knocking) return knocking; const p = me;
    return knocking = new Promise(ok => {
      let over = false; const c = p.connect(doorId(), { reliable: true, serialization: 'raw' }), end = r => { if (over) return; over = true; p.off('error', onErr); clearInterval(late); setTimeout(() => { try { c?.close(); } catch { /* gone */ } }, 200); knocking = false; lastKnock = { at: aw, res: r.res }; ok(r); };
      const onErr = e => { if (e.type === 'peer-unavailable') { if (String(e.message).includes(doorId())) end({ res: 'free' }); } else if (e.type !== 'webrtc') end({ res: 'net' }); }, t0 = local(), late = setInterval(() => { const t = local() - t0, a = !!c?.peerConnection?.remoteDescription; if (t > (a ? 6 : 3.5)) end({ res: a ? 'held' : 'free' }); }, 200); // the broker's own "unavailable" can take longer than that
      p.on('error', onErr); if (!c) { end({ res: 'net' }); return; }
      c.on('data', d => { let r = null; try { r = JSON.parse(d); } catch { /* not ours */ } if (!Array.isArray(r?.r)) return; end({ res: r.full ? 'full' : 'list', by: typeof r.h === 'string' ? r.h : '', ids: r.r.filter(x => typeof x === 'string' && UID.test(x) && x !== uid).slice(0, 10) }); });
    });
  }
  function useDoor(p) {
    door = p; tries = 0;
    p.on('connection', c => {
      const id = from(c.peer); if (!id) { c.close(); return; }
      c.on('open', () => {
        for (const [k, at] of knocked) if (aw - at > 12) knocked.delete(k);
        const r = [...new Set([uid, ...links.keys(), ...knocked.keys()])].filter(k => k !== id).slice(0, 10); knocked.set(id, aw);
        c.send(JSON.stringify({ r, h: uid, full: cb.full(id) })); setTimeout(() => { try { c.close(); } catch { /* gone */ } }, 4000);
      });
    });
    p.on('disconnected', () => { doorT = Math.max(doorT, aw + .5); });
  }
  async function claim() { // the host opens the door; if somebody else holds it, the room was split: go and meet them
    nextDoor = Infinity; const my = code;
    try { Peer ||= await loadPeer(); const p = await start(doorId()); if (closed || cut || !host || door || my !== code) p.destroy(); else useDoor(p); }
    catch (e) { if (!closed && host && e.code === 'taken' && ++tries > 1) meet(); }
    nextDoor = aw + Math.min(8, 1.5 + tries);
  }
  const meet = () => knock().then(r => { if (closed) return r; if (r.ids) for (const id of r.ids) if (!links.has(id)) { calls.delete(id); dial(id); } return r; });
  const shut = () => { if (door) { const d = door; door = null; d.destroy(); } };

  /* ---- relay ---- */
  async function useRelay() {
    if (relay || relayBusy || closed || cut || opt.relay === '0') { if (opt.relay === '0') relayErr = true; return; } relayBusy = true; relayAt = aw;
    try {
      const own = `{"u":"${uid}"`, m = await import('./relay.js'), r = await m.open(code, uid, JSON.stringify({ u: uid, q: 1, x: 1 }), { text: t => { if (closed || cut || t.startsWith(own)) return; heardR = aw; cb.text(t, '*'); }, change: () => { if (!closed) cb.linked(''); } });
      if (closed || cut) r.close(false); else { relay = r; relayErr = false; }
    } catch (e) { relayErr = true; relayAt = aw; console.warn('[net] relay', e?.message || e); } finally { relayBusy = false; }
  }
  const relayDown = () => relayErr || (!!relay && relay.failed), quiet = () => (relay?.up ? local() - relay.quietFrom : -1);

  return {
    kind: 'peer', probe: 0, seek: 12000, settle: 500, get relay() { return relay; }, get D() { return D; }, get doorOpen() { return !!door && !door.disconnected; },
    async open(c, id, creating, own) {
      code = c; uid = id; opened = local(); const rtc = typeof RTCPeerConnection !== 'undefined'; if (!rtc) { D = 'net'; if (opt.relay === '0') throw fail('unavailable'); }
      if (creating) {
        host = true; wantRelay = true; useRelay(); let state = rtc ? '' : 'net';
        const direct = async () => { Peer ||= await loadPeer(); if (closed) return; const [d, m] = await Promise.allSettled([start(doorId()), register()]); if (d.status === 'fulfilled') { if (closed) d.value.destroy(); else useDoor(d.value); state = 'ok'; } else { nextDoor = aw + 4; throw d.reason; } };
        if (rtc) direct().catch(e => { state = e.code === 'taken' ? 'taken' : 'net'; });
        for (;;) { // the door is the usual way; without it the relay will do, after asking there whether the code is in use
          await sleep(30); if (closed) throw fail('cancelled'); const t = local() - opened;
          if (state === 'ok') return; if (state === 'taken') { if (!own) throw fail('taken'); state = 'net'; } // own: my own code, still held by my page of a moment ago
          if ((state === 'net' || t > 5) && relay?.up) { this.probe = 1600; return; } if ((state === 'net' && relayDown()) || t > 11) throw fail('network');
        }
      }
      quick = own ? .6 : 1; const slow = setTimeout(() => { if (!links.size) { wantRelay = true; useRelay(); } }, own ? 0 : 1200); // direct links usually need less than that
      if (rtc) (async () => {
        try { await register(); } catch (e) { if (closed) return; D = 'net'; }
        if (D !== 'net') { D = ''; for (let i = 0; i < 3 && !closed; i++) { const r = await knock(); if (closed) return; D = r.res; if (r.ids) { for (const who of r.ids) { wanted.add(who); dial(who); } return; } if (D !== 'free') break; if (!wantRelay) { wantRelay = true; useRelay(); } await sleep(1500); } }
        clearTimeout(slow); if (!closed && D !== 'full') { wantRelay = true; useRelay(); }
      })();
      else { wantRelay = true; useRelay(); }
    },
    verdict() { // while nobody has answered yet: may we give up?
      if (D === 'full') return 'full'; const q = quiet(), silent = q > 2.3 * quick, off = relayDown() || (relayAt && !relay?.up && local() - opened > 9);
      if (D === 'free' && (silent || off)) return 'not_found'; if (D === 'net' && silent) return 'not_found'; if (D === 'net' && off) return 'network'; return '';
    },
    expected: () => { if (D === 'list') for (const id of [...wanted]) if (!links.has(id) && local() - opened > 5) wanted.delete(id); return wanted; },
    send(p, text, control) {
      if (cut) return;
      for (const L of links.values()) {
        const f = L.fast; if (!control && L.ok && f && f.readyState === 'open') { if (f.bufferedAmount < 16000) try { f.send(text); } catch { /* closing */ } }
        else if (L.conn.open && !(L.conn.dataChannel?.bufferedAmount > 60000)) L.conn.send(text);
      }
      if (!relay?.up || p.x) return; const t = local(), all = control || p.y || !!p.m; let echo = false; if (p.e) for (let i = 0; i < p.e.length; i += 3) if (!fresh(p.e[i])) echo = true; // somebody on the relay waits for the time: never held back
      if (all) { if ((echo || t - sentC > .28) && (!recs.size || needs.length || aw - heardR < 6 || p.j)) { sentC = t; relay.control(text); } }
      else if (echo || t - sentF > .1) { let any = false; for (const r of recs.values()) if (r.rl && r.rl.includes(uid)) any = true; if (any) { sentF = t; relay.state(text); } }
    },
    // the host passes on what it hears from one player to those who do not hear them: a direct link they lack, or a relay they are not on
    pass(text, a, direct, viaRelay) { if (cut) return; for (const [id, L] of links) if (id !== a && !direct.includes(id) && L.conn.open && !(viaRelay && recs.get(id)?.rl) && !(L.conn.dataChannel?.bufferedAmount > 30000)) L.conn.send('R' + text); },
    links: () => [...links.keys()].filter(fresh), listening: () => (relay?.up ? needs : null),
    lineUp: () => online() && (meUp() || !!door && !door.disconnected || !!relay?.up),
    hostState() { // the host has gone silent: is the room free, held by somebody, or am I the one who is cut off?
      if (!online() || (!meUp() && !relay?.up)) return 'offline'; const k = aw - lastKnock.at < 9 ? lastKnock.res : ''; const nobody = quiet() > 3 || relayDown();
      if (meUp() && !(k === 'net' && relay?.up)) return k === 'free' && nobody ? 'free' : k && k !== 'free' && k !== 'net' ? 'held' : ''; return quiet() > 6 ? 'free' : '';
    },
    seekHost() { if (!knocking && aw - lastKnock.at > 3.5) return meet(); return null; },
    tick(now, isHost, members, seen, hid, trouble) {
      aw += Math.min(1.2, Math.max(0, now - lastT)); lastT = now; host = isHost; recs = members; hostId = hid; if (cut) return;
      if (aw - hbAt > 4) { hbAt = aw; for (const p of [me, door]) if (p && !p.disconnected && !p.destroyed) try { p.socket?.send({ type: 'HEARTBEAT' }); } catch { /* reconnects below */ } } // PeerJS' own timer sleeps in a hidden tab
      if (typeof RTCPeerConnection !== 'undefined') {
        if (!me && aw > nextMe) register().catch(() => {});
        if (!host && door) shut(); if (host && !door && aw > nextDoor) claim();
        if (me?.destroyed) { me = null; nextMe = Math.min(nextMe, aw + 1); } else if (me && me.disconnected && aw > nextFix && opt.broker !== '0' && online()) { nextFix = aw + 4; try { me.reconnect(); } catch { /* next time */ } } // broker line dropped; the ride itself goes on
        if (door && door.disconnected && aw > doorT) { doorT = aw + 4; if (door.destroyed) { door = null; nextDoor = 0; } else try { door.reconnect(); } catch { door = null; nextDoor = 0; } }
      }
      for (const [id, L] of links) { if (aw - L.at > 8) calls.delete(id); // this link holds: next time dial at once again
        if (L.fast?.readyState === 'open' && (!L.ok || aw - L.at < 6) && aw - L.hi > .5) { L.hi = aw; try { L.fast.send('F'); } catch { /* closing */ } } if (aw - L.heard > 9) { links.delete(id); lost.set(id, aw); try { L.conn.close(); } catch { /* gone */ } cb.gone(id); } }
      // who is in the room, and whom can I not reach?
      const H = recs.get(hostId), miss = [];
      const look = (id, since) => {
        if (id === uid || fresh(id)) return; const l = lost.get(id), wait = l !== undefined ? aw - l > (uid < id ? .2 : 2.5) : now - since > (uid < id ? 4 : 8); if (wait) dial(id);
        if (l === undefined && now - since < 1.5 && links.size) return; if (!host && id !== hostId && fresh(hostId) && H?.d?.includes(id)) return; miss.push(id);
      };
      for (const r of recs.values()) if (r.o > 0) look(r.id, r.born); for (const [id, at] of seen) if (!recs.has(id)) look(id, at);
      needs = miss; const use = host || trouble || miss.length > 0 || (wantRelay && !recs.size); if (use) idle = aw;
      if (relay) { relay.listen(miss); relay.tick(); if (aw - idle > 12) { relay.close(false); relay = null; } } else if (use && !relayBusy && (!relayErr || aw - relayAt > 15)) useRelay();
    },
    wake(gap) { // the page was asleep, or the network changed: trust nothing, ask everybody
      for (const L of links.values()) L.heard = Math.min(L.heard, aw - FRESH + 1.5); relay?.check(); nextFix = doorT = 0; for (const c of calls.values()) c.at = -99; if (nextMe < Infinity) nextMe = 0;
      if (gap > 20) for (const p of [me, door]) if (p && !p.destroyed && !p.disconnected) try { p.disconnect(); } catch { /* reconnects in tick */ }
    },
    cut(on) { // for tests: nothing gets in or out any more, as if the network cable was pulled
      cut = on; if (!on) { nextFix = doorT = nextDoor = 0; nextMe = 0; relayErr = false; return; }
      for (const L of links.values()) { L.conn.close(); } links.clear(); if (me) { me.destroy(); me = null; nextMe = Infinity; } if (door) { door.destroy(); door = null; } if (relay) { relay.close(false); relay = null; } for (const id of recs.keys()) cb.gone(id);
    },
    unlink() { for (const L of [...links.values()]) L.conn.close(); }, // for tests: only the direct links break
    close() {
      closed = true; const a = me, L = [...links.values()]; me = null; links.clear(); shut(); if (relay) { relay.close(true); relay = null; }
      if (a) setTimeout(() => { for (const l of L) try { l.conn.close(); } catch { /* gone */ } a.destroy(); }, 250); // let the bye out first
    },
  };
}

/* ====================================================== the room ====================================================== */
export function create(ctx) {
  const Q = new URLSearchParams(location.search), opt = { net: Q.get('net'), lag: +Q.get('lag') || 0, loss: +Q.get('loss') || 0, direct: Q.get('direct'), broker: Q.get('broker'), relay: Q.get('relay'), ...ctx.netOpts };
  const S = ctx.state, bikeOk = new Set((ctx.bikes?.BIKES || []).map(b => b.id)); if (!bikeOk.size) bikeOk.add('vanta');
  const L0 = ctx.ROAD ? ctx.ROAD.LEFT_WALL : -30, R0 = ctx.ROAD ? ctx.ROAD.RIGHT_WALL : 30;
  const kind = opt.net === 'local' ? 'local' : window.claude?.use ? 'claude' : 'peer';
  if (kind === 'claude') try { Promise.resolve(window.claude.use('room')).catch(() => {}); } catch { /* asked again later */ } // can take long: ask early
  const makeT = kind === 'local' ? cb => localTransport(cb, opt) : kind === 'claude' ? claudeTransport : cb => peerTransport(cb, opt);

  /* ---------- players ---------- */
  const player = (id, isMe) => ({ id, name: 'Rider', isMe, isHost: false, bike: 'vanta', phase: 'lobby', in: false, s: 0, x: 0, xv: 0, speed: 0, lean: 0, wheelie: 0, throttle: 0, brake: 0, rpm: 1300, finish: 0, top: 0, score: 0 });
  // what I know about one other player. S, V: shown place and speed; e, de: smoothed difference to the extrapolated one (x: the same sideways)
  const record = id => ({ id, P: player(id, false), o: 0, c: 0, j: 1, hid: 0, q: -1, qf: -1, mrev: '', silent: 0, cut: false, asked: 0, d: null, k: null, rl: null, a: 0, born: local(), taken: false, look: 0, lookAt: 0, game: '', fin: 0, el: 0, er: 0, ea: 0, pend: false,
    has: false, fresh: false, snapN: -1, snap: true, at: 0, pt: 0, ps: 0, px: 0, pxv: 0, pv: 0, pa: 0, plean: 0, pwh: 0, pthr: 0, pbrk: 0, prpm: 1300, e: 0, de: 0, ex: 0, dex: 0, V: 0, XV: 0 });
  /* ---------- rooms this browser created ---------- */
  const OWN = 'redline-boys:room' + (Q.get('who') || ''), OWN_FOR = 12 * 3600e3;
  const owns = code => { try { const o = JSON.parse(localStorage.getItem(OWN) || 'null'); return !!o && o.code === code && Date.now() - o.t < OWN_FOR; } catch { return false; } };
  const remember = code => { try { localStorage.setItem(OWN, JSON.stringify({ code, t: Date.now() })); } catch { /* private mode */ } };
  let owner = 0, epoch = 0, tookOver = '', tookAt = -99, downAt = 0, wallTick = 0, ticker = null;
  const recs = new Map(), dead = new Set(), listeners = {}, others = new Map();
  let me = player('', true), T = null, sess = 0, joining = false, order = 0, maxOrder = 0, hostId = '', hidden = document.hidden ? 1 : 0, playing = '';
  const net = {
    status: 'off', reconnecting: false, code: '', isHost: false, myId: '', players: [], remotes: [], game: null, live: false, kind,
    now, T: () => (net.game ? now() - net.game.at : 0), create: createRoom, join: joinRoom, leave: () => { epoch++; stop(null); }, owns, setName(n) { me.name = cleanName(n); touch(); emit('players'); },
    startGame, enter, exit, update, on(ev, fn) { (listeners[ev] ||= new Set()).add(fn); return () => listeners[ev].delete(fn); },
    debug: { recs, get offset() { return off; }, get rtt() { return bestDelay; }, get transport() { return T; }, get clock() { return { samples, bestDelay }; }, stats: { out: 0, in: 0, bytes: 0, snaps: 0 } },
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
    if (!net.live || e > 2 || e < -2) { off = offT; return; } // seconds apart: two halves with different clocks have met, the host's counts
    const lim = (Math.abs(e) > .25 ? .3 : .03) * dt; off += Math.max(-lim, Math.min(lim, e * Math.min(1, dt * 2)));
  }

  /* ---------- sending ---------- */
  let seq = 0, sentAt = -1e9, metaAt = -1e9, burst = -1e9, reply = false, snapN = 0, upAt = -1e9, prevPhase = '', prevS = 0, silentTick = local(), lastBike = '';
  const touch = () => { burst = local() + .5; };
  function phaseNow() { const p = S.phase; return !net.live ? 0 : Math.max(0, PHASES.indexOf(p)); }
  function buildMeta() {
    const g = net.game, m = { v: 1, o: order, x: maxOrder, n: me.name, b: me.bike };
    if (joining) m.j = 1; if (owner) m.c = 1; if (hidden) m.h = 1; if (playing) m.i = playing; if (me.finish) m.fin = r3(me.finish);
    if (g) m.g = [g.id, g.n, MODES.indexOf(g.mode), THEMES.indexOf(g.theme), g.seed, r3(g.at), g.grid]; if (T?.links) { m.d = T.links(); const k = []; for (const r of recs.values()) if (r.o > 0 && !r.j && r.silent < 4 && !m.d.includes(r.id)) k.push(r.id); if (k.length) m.k = k; const l = T.listening(); if (l) m.r = l; }
    if (!net.isHost && recs.get(hostId)?.silent < 3) m.a = 1; if (tookOver && local() - tookAt < 30) m.t = tookOver; return m;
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
  const hungry = t => T && !net.isHost && hostId && !net.reconnecting && (samples < 6 ? t - lastSample > .1 : t - lastSample > (net.live ? 1 : 4));

  /* ---------- receiving: nothing in here is trusted ---------- */
  function onText(text, link) {
    if (text.length > 4000) return; let rel = false; if (text[0] === 'R') { rel = true; text = text.slice(1); }
    let p; try { p = JSON.parse(text); } catch { return; } const via = link === '*'; onPacket(p, rel || via ? '' : link, rel ? null : text, via);
  }
  function onPacket(p, link, text, via) {
    if (!T || !p || typeof p !== 'object' || typeof p.u !== 'string' || !UID.test(p.u) || p.u === net.myId || dead.has(p.u) || (link && link !== p.u)) return;
    const t = local(), q = int(p.q, 0, 1e9, -1); let r = recs.get(p.u);
    if (net.isHost && text && r?.d && T.pass) T.pass(text, p.u, r.d, via);
    if (p.x === 1) { dead.add(p.u); if (dead.size > 200) dead.delete(dead.values().next().value); if (p.u === hostId) { tookOver = p.u; tookAt = t; touch(); } drop(p.u); return; } // tell those who missed the host's goodbye
    if (p.x === 2) { drop(p.u); return; } // gone for now, may come back
    if (!r) { if (recs.size >= 14) return; r = record(p.u); recs.set(p.u, r); touch(); }
    if (q < 0 || q === r.q || q < r.q - 400) return; stats.in++; r.silent = 0; r.look = 0; r.cut = false; const newest = q > r.q; if (newest) r.q = q;
    if (typeof p.l === 'number' && p.l > r.el - 5 && newest) { if (p.w) { r.el = p.l; r.er = r3(now()); r.pend = true; if (!net.live) reply = reply || t - sentAt > .09; } }
    if (p.y) reply = true;
    if (p.m && typeof p.m === 'object' && newest) onMeta(r, p.m);
    if (Array.isArray(p.f) && q > r.qf && typeof p.t === 'number' && p.t > -1e7 && p.t < 1e7) { r.qf = q; onState(r, p.f, p.t); }
    if (p.u === hostId && Array.isArray(p.e) && newest) for (let i = 0; i + 2 < Math.min(18, p.e.length); i += 3) if (p.e[i] === net.myId && typeof p.e[i + 1] === 'number' && typeof p.e[i + 2] === 'number' && typeof p.t === 'number') {
      const t1 = p.e[i + 1], t2 = p.e[i + 2]; if (t - t1 < 20 && t >= t1 - .01) sample(((t2 - t1) + (p.t - t)) / 2, (t - t1) - (p.t - t2)); }
    pump();
  }
  function onMeta(r, m) {
    if (m.v !== 1) return; if (typeof m.t === 'string' && m.t === hostId && recs.get(hostId)?.silent > HOST_LOST) recs.get(hostId).taken = true; // somebody else knows that the host is gone
    const P = r.P, key = JSON.stringify(m); if (key === r.mrev) return; r.mrev = key; let ch = false;
    r.o = int(m.o, 0, 1e6, 0); r.j = m.j ? 1 : 0; r.c = m.c === 1 ? 1 : 0; r.hid = m.h ? 1 : 0; maxOrder = Math.max(maxOrder, int(m.x, 0, 1e6, 0), r.o);
    const n = cleanName(m.n), b = bikeOk.has(m.b) ? m.b : 'vanta'; if (n !== P.name) { P.name = n; ch = true; } if (b !== P.bike) { P.bike = b; ch = true; }
    r.game = typeof m.i === 'string' ? m.i.slice(0, 12) : ''; r.fin = num(m.fin, 0, 36000); const ids = a => (Array.isArray(a) ? a.filter(x => typeof x === 'string' && UID.test(x)).slice(0, 12) : null); r.d = ids(m.d); r.k = ids(m.k); r.rl = ids(m.r); r.a = m.a ? 1 : 0;
    if (m.g) onGame(m.g, r.id); const inn = !!net.game && r.game === net.game.id; if (inn !== P.in) { P.in = inn; r.snap = true; ch = true; } P.finish = inn ? r.fin : 0;
    const known = net.players.includes(P); arrange(); if (ch && known) emit('players');
  }
  function onGame(g, who) { // everybody repeats the game they know, so it survives a host who leaves; the later one wins
    if (!Array.isArray(g) || typeof g[0] !== 'string' || !/^[a-z0-9]{6}$/.test(g[0])) return; const n = int(g[1], 1, 1e6, 0), c = net.game; if (!n || (c && (n < c.n || (n === c.n && (g[0] === c.id || net.isHost || (who !== hostId && g[0] < c.id)))))) return;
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
  const rank = (a, b) => a.j - b.j || b.c - a.c || a.o - b.o || (a.id < b.id ? -1 : 1), row = [], mine = { id: '', j: 1, c: 0, o: 0, P: null };
  function ranking() { row.length = 0; mine.id = net.myId; mine.j = joining ? 1 : 0; mine.o = order; mine.c = owner; mine.P = me; row.push(mine); for (const r of recs.values()) if (r.o > 0) row.push(r); return row.sort(rank); }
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
    if (!T) return; const t = local(), wall = Date.now() / 1000, slept = Math.max(t - silentTick, wall - wallTick), stood = wall - wallTick - (t - silentTick);
    if (slept > 3 && stood > .75 && stood < 86400) { off += stood; offT += stood; if (!net.isHost) clearClock(); } // on some phones the page clock stands still while the phone sleeps
    const dt = Math.min(1.2, t - silentTick); silentTick = t; wallTick = wall; // time I slept through myself does not count against others
    if (slept > 4) awake(slept);
    pump(); if (!T) return; const peer = !!T.hostState, up = !peer || T.lineUp(); if (up) downAt = 0; else if (!downAt) downAt = t;
    if (T.trust && T.online && !T.online()) { /* my own line is down */ } else if (!joining) for (const r of recs.values()) {
      r.silent += dt; if (r.silent > 2.6 && t - r.asked > .6) reply = true; if (peer && r.id === hostId) continue; // the host is looked after below
      const lim = T.trust ? 90 : r.hid && !r.cut ? SILENT_HIDDEN : net.reconnecting ? OFFLINE : SILENT; if (r.silent > lim) drop(r.id); if (!T) return; }
    if (peer && !joining) guard(t); if (!T) return; tickT(t);
  }
  // The host is silent. Taking over at once would split the room as soon as they are merely out of reach, so: look for them on every way first.
  // Only when the code is free again (nobody holds the door, nobody answers on the relay) the next in line carries on; when somebody holds it and
  // we cannot get to them, the connection is given up, because a second room with the same code helps nobody.
  function guard(t) {
    const h = net.isHost ? null : recs.get(hostId), lost = !!h && h.silent > HOST_LOST, rc = lost || (downAt > 0 && t - downAt > 4 && (net.isHost || !h));
    if (lost) {
      T.seekHost()?.then(r => { if (T && r.by && r.by !== h.id && r.by !== net.myId && h.silent > HOST_LOST) h.taken = true; }); // another player answers at the door: they are the host now
      const st = T.hostState(); if (st !== 'offline') h.look += Math.min(1.2, t - (h.lookAt || t)); h.lookAt = t; // look: how long I have searched with a working line of my own
      let seen = false; for (const r of recs.values()) if (r !== h && r.a && r.silent < 3) seen = true; // somebody still hears the host
      if (h.taken || (st === 'free' && !seen && h.look > 6 && h.silent > (h.hid ? SILENT_HIDDEN : TAKE_OVER))) { if (!h.taken) { tookOver = h.id; tookAt = t; } for (const r of recs.values()) if (r !== h) r.silent = Math.min(r.silent, 2); setRc(false); touch(); drop(h.id); return; }
      if (st === 'offline' ? h.silent > OFFLINE : h.look > (h.hid ? SILENT_HIDDEN + 6 : GIVE_UP)) { stop('network'); return; }
    }
    if (rc !== net.reconnecting) { if (!rc) for (const r of recs.values()) r.silent = Math.min(r.silent, 2); setRc(rc); }
  }
  function setRc(v) { if (net.reconnecting === v) return; net.reconnecting = v; if (net.status === 'on') emit('status', net.status); }
  function awake(gap) { for (const r of recs.values()) { r.silent = Math.min(r.silent, 1.5); r.asked = -99; } reply = true; T?.wake?.(gap); } // my own sleep is nobody else's fault
  function tickT(t) {
    if (!T?.tick) return;
    if (T.links) { const has = (r, id) => r.d?.includes(id) || r.k?.includes(id); for (const r of recs.values()) if (!r.j && r.silent < SILENT) for (const l of [r.d, r.k]) if (l) for (const id of l) if (id !== net.myId && !dead.has(id) && !others.has(id)) others.set(id, t);
      for (const id of others.keys()) { let ok = false; for (const r of recs.values()) if (r.silent < SILENT && has(r, id)) ok = true; if (!ok || dead.has(id)) others.delete(id); } }
    T.tick(t, net.isHost, recs, others, hostId, net.reconnecting);
  }
  let timer = 0;

  /* ---------- create, join, leave ---------- */
  const cbs = my => { const ok = f => (...a) => (sess === my ? f(...a) : undefined); return {
    text: ok(onText), packet: ok((p, link) => onPacket(p, link, null)), linked: ok(() => { touch(); pump(); }), closed: ok(reason => { if (net.status === 'on') stop(reason === 'full' ? 'full' : 'network'); }),
    gone: ok((id, sure) => { const r = recs.get(id); if (!r) return; if (sure) drop(id); else r.cut = true; touch(); }), // it may still be heard through the host or the relay
    full: id => { let n = 0; for (const p of net.players) if (p.id !== id) n++; return n >= MAX; },
  }; };
  function begin(code, name) {
    const my = ++sess; clearInterval(timer); recs.clear(); dead.clear(); others.clear(); net.players.length = net.remotes.length = 0; net.game = null; net.live = false; playing = ''; hostId = ''; net.isHost = false; order = maxOrder = 0; owner = 0; seq = 0; snapN = 0; joining = true; tookOver = ''; downAt = 0; setRc(false); wallTick = Date.now() / 1000;
    const n = me.name; me = player(newUid(), true); me.name = name === undefined ? n : cleanName(name); me.bike = bikeOk.has(S.bike?.id) ? S.bike.id : 'vanta'; lastBike = S.bike?.id || ''; net.myId = me.id; net.code = code; clearClock(); burst = metaAt = sentAt = -1e9; silentTick = tickAt = local(); reply = false;
    T = makeT(cbs(my)); if (net.status !== 'connecting') { net.status = 'connecting'; emit('status', net.status); } return my;
  }
  const gone = my => { if (my !== sess) throw fail('cancelled'); };
  function quit() { const t = T; if (!t) return; T = null; clearInterval(timer); ticker?.terminate(); ticker = null; const p = { u: net.myId, q: ++seq, x: 1 }; try { t.send(p, JSON.stringify(p), true); } catch { /* line is gone */ } try { t.close(); } catch { /* line is gone */ } }
  function stop(reason) {
    if (net.status === 'off') return; sess++; quit(); recs.clear(); net.players.length = net.remotes.length = 0; net.game = null; net.live = false; net.code = ''; net.isHost = false; hostId = ''; playing = ''; joining = false; me.in = false; me.phase = 'lobby'; me.finish = 0;
    net.status = 'off'; net.reconnecting = false; emit('status', 'off'); emit('players'); if (reason) emit('closed', { reason });
  }
  const settled = () => { let n = 0; for (const r of recs.values()) if (r.o > 0 && !r.j) n++; return n; };
  function ready() { joining = false; prevPhase = S.phase; prevS = S.s; touch(); arrange(); if (!T) throw fail('full'); net.status = 'on'; silentTick = local(); wallTick = Date.now() / 1000; timer = setInterval(beat, 50); if (T.hostState) startTicker(); emit('status', 'on'); emit('players'); beat(); }
  function startTicker() { // hidden pages get a timer tick once a second, later once a minute: too rare to keep the code alive. A worker's timer is not slowed down
    try { const u = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 1000)'], { type: 'text/javascript' })); ticker = new Worker(u); URL.revokeObjectURL(u); ticker.onmessage = () => { if (T && local() - silentTick > .8) beat(); }; } catch { ticker = null; }
  }
  async function createRoom(name, again) { // again: my own code, opened a second time
    if (net.status !== 'off') stop(null);
    for (let i = 0; i < 6; i++) {
      const code = again || pick(4, ALPHA), patient = !!again && i > 1, my = begin(code, name), t = T;
      try {
        await limit(t.open(code, net.myId, true, patient), 12000); gone(my);
        if (t.probe) { const end = local() + t.probe / 1000; while (local() < end && !settled()) { tickT(local()); send(local(), 0); await sleep(90); gone(my); } if (settled()) throw fail('taken'); }
        for (const id of [...recs.keys()]) recs.delete(id); order = maxOrder = owner = 1; remember(code); off = offT = 100 - local(); ft = now(); ready(); return code; // the room's clock starts at 100 s
      } catch (e) { if (my !== sess) throw fail('cancelled'); if (e.code === 'taken' && i < 5) { quit(); if (again) { await sleep(1500); gone(my); } continue; } stop(null); throw e.code ? e : fail('network', String(e)); }
    }
  }
  async function joinRoom(code, name) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!CODE.test(code)) throw fail('bad_code'); const e0 = ++epoch;
    for (let i = 0; ; i++) try { return await joinOnce(code, name); } catch (e) { // my own room and nobody there: friends may be re-opening it this very moment, so look twice, then open it again myself
      if (e.code !== 'not_found' || !owns(code) || e0 !== epoch) throw e; if (i) { await createRoom(name, code); return; } await sleep(kind === 'peer' ? 500 : 2500); if (e0 !== epoch) throw fail('cancelled'); }
  }
  async function joinOnce(code, name) {
    if (net.status !== 'off') stop(null);
    const my = begin(code, name), t = T, t0 = local(), spin = async (sec, done) => { const end = local() + sec; while (local() < end && !done()) { tickT(local()); pump(); await sleep(40); gone(my); } return done(); };
    try {
      await limit(t.open(code, net.myId, false, owns(code)), t.kind === 'claude' ? 22000 : 11800); gone(my);
      const left = () => Math.max(.5, 12 - (local() - t0)); // for the whole of it
      if (t.verdict) { await spin(left(), () => settled() || t.verdict()); if (!settled()) throw fail(t.verdict() || 'network'); } else if (!await spin(t.seek / 1000, settled)) throw fail('not_found');
      await spin(t.expected ? Math.min(2.5, left()) : t.settle / 2000, () => { if (!t.expected) return false; const ok = id => id === net.myId || dead.has(id) || !!recs.get(id)?.mrev; for (const id of t.expected()) if (!ok(id)) return false; for (const id of others.keys()) if (!ok(id)) return false; return true; }); // have I met everybody?
      if (settled() >= MAX) throw fail('full');
      order = maxOrder + 1; owner = owns(code) ? 1 : 0; touch(); electTemp(); const tSettle = local();
      await spin(Math.min(6, left()), () => { let hi = 0; for (const r of recs.values()) if (!r.j) hi = Math.max(hi, r.o); if (order <= hi) { order = maxOrder + 1; touch(); } const w = local() - tSettle; return w > t.settle / 1000 && samples >= (w > 1.6 ? 1 : 3); });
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
    if (d < 0) d = 0; if (d < .28) { tX = d; tXV = 1; } else { tXV = Math.exp(-(d - .28) * 12); tX = .28 + (1 - tXV) / 12; } if (over > 0) tXV = 0; tX = r.px + r.pxv * tX; tXV *= r.pxv;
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
  document.addEventListener('visibilitychange', () => {
    hidden = document.hidden ? 1 : 0; if (!T || net.status !== 'on') return; touch();
    if (hidden) { upAt = -1e9; send(local(), 0); } else { beat(); if (T) { reply = true; pump(); } } // back again: beat() sees how long I was away and reconnects what broke
  });
  addEventListener('online', () => { if (T && net.status === 'on') awake(30); });
  addEventListener('pagehide', e => {
    if (!e.persisted || !T?.wake || net.status !== 'on') { stop('left'); return; } // closed or reloaded: goodbye
    const p = { u: net.myId, q: ++seq, x: 2 }; T.send(p, JSON.stringify(p), true); // kept by the browser (iPhone: back and forward): away, but I may return
  });
  addEventListener('pageshow', e => { if (e.persisted && T && net.status === 'on') { hidden = 0; touch(); beat(); if (T) awake(30); } });
  net.debug.cut = v => T?.cut?.(v); net.debug.unlink = () => T?.unlink?.();
  ctx.net = net;
  return { update, net };
}
