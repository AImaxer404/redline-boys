// The way round for players whose networks do not allow direct links (mobile data, hotel or school Wi-Fi): packets go through public MQTT brokers
// over a normal secure web socket. No account, nothing stored (QoS 0, not retained). Loaded by net.js only when it is needed.
// The room code gives, through PBKDF2, a topic name and an AES-GCM key, so the brokers and their other users see neither the code nor names or places.
// (A code has four characters: this keeps the curious out, it is not a vault. Nothing but nicknames and game state goes through here.)
//
// Topics: <room>/c  everybody listens: who is here, game start, answers.   <room>/s/<uid>  riding state of one player; only those who cannot reach them otherwise listen.
// Every message goes to both brokers and the receiver drops the copy, so one broker being down or slow does not matter.

const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const KEEP = 45, MAXMSG = 6000, enc = new TextEncoder(), dec = new TextDecoder();
const local = () => performance.now() / 1000;
const hex = b => Array.from(b, v => v.toString(16).padStart(2, '0')).join('');

/* ---------- MQTT 3.1.1, the few packets we need ---------- */
function packet(type, ...parts) { // parts: Uint8Array, or string (written with its length in front)
  const p = parts.map(x => { if (typeof x !== 'string') return x; const b = enc.encode(x), r = new Uint8Array(b.length + 2); r[0] = b.length >> 8; r[1] = b.length & 255; r.set(b, 2); return r; });
  let n = 0; for (const x of p) n += x.length; const head = [type]; let l = n; do { let b = l & 127; l >>= 7; if (l) b |= 128; head.push(b); } while (l);
  const out = new Uint8Array(head.length + n); out.set(head); let at = head.length; for (const x of p) { out.set(x, at); at += x.length; } return out;
}
function broker(url, hooks) { // one connection that keeps itself alive; hooks: topics() -> list, message(topic, bytes), change()
  let ws = null, buf = new Uint8Array(0), up = false, pid = 0, openAt = 0, nextAt = 0, tries = 0, sentAt = 0, heardAt = 0, askedAt = 0, closed = false, subbed = new Set();
  const B = { get up() { return up; }, get tries() { return tries; }, get opening() { return !!ws && !up && local() - openAt < 5; }, upAt: 0 };
  const raw = b => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 65536) { try { ws.send(b); sentAt = local(); return true; } catch { /* closing */ } } return false; };
  function down() { const w = ws; ws = null; if (w) { w.onopen = w.onclose = w.onerror = w.onmessage = null; try { w.close(); } catch { /* gone */ } } const was = up; up = false; askedAt = 0; subbed.clear(); buf = new Uint8Array(0); tries++; nextAt = local() + Math.min(20, .8 * 2 ** Math.min(5, tries)) * (.8 + Math.random() * .4); if (was || tries === 1) hooks.change(); }
  function open() {
    if (closed) return; openAt = heardAt = local(); let w; try { w = ws = new WebSocket(url, 'mqtt'); } catch { down(); return; } w.binaryType = 'arraybuffer';
    w.onopen = () => raw(packet(0x10, 'MQTT', new Uint8Array([4, 2, 0, KEEP * 2]), 'rlb' + hex(crypto.getRandomValues(new Uint8Array(8)))));
    w.onclose = w.onerror = () => { if (ws === w) down(); }; w.onmessage = e => { if (ws === w && e.data instanceof ArrayBuffer) feed(new Uint8Array(e.data)); };
  }
  function feed(b) {
    heardAt = local(); askedAt = 0; if (buf.length) { const j = new Uint8Array(buf.length + b.length); j.set(buf); j.set(b, buf.length); b = j; }
    let at = 0; for (;;) { // packets may be cut or glued together
      let n = 0, k = at + 1, sh = 0, ok = false; while (k < b.length && sh < 28) { const v = b[k++]; n |= (v & 127) << sh; sh += 7; if (!(v & 128)) { ok = true; break; } }
      if (!ok) { if (sh >= 28) { down(); return; } break; } if (n > 65536) { down(); return; } if (k + n > b.length) break; take(b[at], b.subarray(k, k + n)); if (!ws) return; at = k + n;
    }
    buf = b.slice(at);
  }
  function take(type, b) {
    const t = type >> 4;
    if (t === 2) { if (b[1] !== 0) { down(); return; } sync(); }
    else if (t === 9) { if (!up && b[2] < 128) { up = true; tries = 0; B.upAt = local(); hooks.change(); } else if (b[2] >= 128) down(); }
    else if (t === 3) { const n = (b[0] << 8) | b[1], q = (type >> 1) & 3, from = 2 + n + (q ? 2 : 0); if (n > 100 || from > b.length || b.length - from > MAXMSG) return; hooks.message(dec.decode(b.subarray(2, 2 + n)), b.slice(from)); }
  }
  const id = () => { pid = pid % 65535 + 1; return new Uint8Array([pid >> 8, pid & 255]); };
  function sync() { // subscribe to what is wanted, let go of the rest
    if (!ws || ws.readyState !== 1) return; const want = hooks.topics();
    for (const x of want) if (!subbed.has(x)) { raw(packet(0x82, id(), x, new Uint8Array([0]))); subbed.add(x); }
    for (const x of subbed) if (!want.includes(x)) { raw(packet(0xa2, id(), x)); subbed.delete(x); }
  }
  return Object.assign(B, { sync: () => { if (up) sync(); }, publish: (topic, bytes) => up && raw(packet(0x30, topic, bytes)),
    tick(t) { // also tells a dead line from a quiet one
      if (closed) return; if (!ws) { if (t >= nextAt) open(); return; } if (!up) { if (t - openAt > 6) down(); return; }
      if (askedAt && t - askedAt > 4) { down(); nextAt = 0; } else if (!askedAt && t - heardAt > KEEP * .5 && t - sentAt > 1) { raw(packet(0xc0)); askedAt = t; } else if (t - sentAt > KEEP) raw(packet(0xc0)); },
    check() { if (!ws) { nextAt = 0; tries = Math.min(tries, 1); } else if (up && !askedAt) { raw(packet(0xc0)); askedAt = local() - 1.5; } }, // is the line still there? answer within 2.5 s
    kill() { if (ws) down(); }, close() { closed = true; raw(packet(0xe0)); const w = ws; ws = null; up = false; if (w) { w.onclose = w.onerror = w.onmessage = w.onopen = null; try { w.close(); } catch { /* gone */ } } } });
}

/* ---------- the room's channel ---------- */
const keys = new Map();
function secrets(code) { // slow on purpose, once per code
  if (!keys.has(code)) keys.set(code, (async () => {
    if (!globalThis.crypto?.subtle) throw new Error('no WebCrypto'); // only on secure pages
    const base = await crypto.subtle.importKey('raw', enc.encode(code.toUpperCase()), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('redline-boys relay v1'), iterations: 120000 }, base, 384));
    return { room: 'rlb1/' + hex(bits.subarray(0, 12)), key: await crypto.subtle.importKey('raw', bits.subarray(16, 48), 'AES-GCM', false, ['encrypt', 'decrypt']) };
  })().catch(e => { keys.delete(code); throw e; })); return keys.get(code);
}
export const warm = code => secrets(code).then(() => true, () => false);

// hooks: text(string), change(). bye: the farewell packet, encrypted beforehand because a page that is closing has no time for it
export async function open(code, uid, bye, hooks) {
  const { room, key } = await secrets(code), C = room + '/c', S = room + '/s/', stats = { out: 0, in: 0, bytesOut: 0, bytesIn: 0 };
  const seal = async (topic, text) => { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(topic) }, key, enc.encode(text))), r = new Uint8Array(12 + c.length); r.set(iv); r.set(c, 12); return r; };
  let closed = false, listen = [], chain = Promise.resolve(), busy = 0; const last = await seal(C, bye);
  const brokers = BROKERS.map(u => broker(u, { topics: () => [C, ...listen.map(id => S + id)], change: () => { if (!closed) hooks.change(); }, message }));
  function message(topic, b) {
    if (closed || b.length < 30 || busy > 60 || (topic !== C && !topic.startsWith(S))) return; stats.in++; stats.bytesIn += b.length; busy++;
    crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: enc.encode(topic) }, key, b.subarray(12)).then(p => { if (!closed) hooks.text(dec.decode(p)); }, () => {}).finally(() => { busy--; });
  }
  const put = (topic, text) => { chain = chain.then(() => seal(topic, text)).then(b => { if (!closed) for (const k of brokers) if (k.publish(topic, b)) { stats.out++; stats.bytesOut += b.length; } }).catch(() => {}); };
  const R = {
    stats, get up() { return brokers.some(b => b.up); },
    get failed() { return !brokers.some(b => b.up || b.opening || !b.tries); }, // every broker was tried and none is there
    get quietFrom() { let t = 0; for (const b of brokers) { if (b.up) t = Math.max(t, b.upAt); else if (b.opening) t = Math.max(t, local() - 1); } return t; }, // nobody could have been heard before this moment
    control: text => put(C, text), state: text => put(S + uid, text),
    listen(ids) { if (ids.length === listen.length && ids.every(x => listen.includes(x))) return; listen = ids.slice(0, 12); for (const b of brokers) b.sync(); },
    tick() { const t = local(); for (const b of brokers) b.tick(t); }, check() { for (const b of brokers) b.check(); }, kill() { for (const b of brokers) b.kill(); },
    close(say) { if (closed) return; closed = true; if (say) for (const b of brokers) b.publish(C, last); setTimeout(() => { for (const b of brokers) b.close(); }, say ? 200 : 0); },
  };
  R.tick(); return R;
}
