// Online oda. Kendi sunucumuz yok: iki telefon, açık MQTT aktarıcıları üzerinden
// şifreli mesajlaşır. Her mesaj odanın son halini taşır, bu yüzden kaybolan ya da
// iki kez gelen mesaj sorun olmaz ve sayfa yenilense bile maç sürer.
import { PROTO, RELAYS, AMMO } from './config.js';
import { sanitizePlan, ammoLeft } from './sim.js';

const enc = new TextEncoder();
const dec = new TextDecoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (s) => crypto.subtle.digest('SHA-256', enc.encode(s));
const LETTERS = 'ABCDEFGHJKLMNPRSTUVYZ23456789';

export function randomText(n, set = LETTERS) {
  const out = [];
  while (out.length < n) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b < 256 - (256 % set.length)) out.push(set[b % set.length]);
  }
  return out.join('');
}

export const cleanCode = (s) => String(s).toLocaleUpperCase('en').replace(/[^A-Z0-9]/g, '').slice(0, 6);
export const isCode = (s) => s.length === 6 && [...s].every((c) => LETTERS.includes(c));

// ---- en küçük MQTT 3.1.1 istemcisi (yalnızca QoS 0) ----
class Relay {
  constructor(url, topic, onMessage, onState) {
    Object.assign(this, { url, topic, onMessage, onState });
    this.open = false;
    this.wait = 800;
    this.connect();
  }

  static packet(type, ...parts) {
    const body = parts.flatMap((p) => [...p]);
    const len = [];
    let n = body.length;
    do {
      const b = n % 128;
      n = Math.floor(n / 128);
      len.push(n ? b | 128 : b);
    } while (n);
    return new Uint8Array([type, ...len, ...body]);
  }

  static str(s) {
    const b = enc.encode(s);
    return [b.length >> 8, b.length & 255, ...b];
  }

  connect() {
    if (this.dead) return;
    let ws;
    try { ws = new WebSocket(this.url, 'mqtt'); } catch { return this.retry(); }
    this.ws = ws;
    this.buf = new Uint8Array(0);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(Relay.packet(0x10, Relay.str('MQTT'), [4, 2, 0, 50], Relay.str(`yk${randomText(16)}`)));
    ws.onmessage = (e) => this.feed(new Uint8Array(e.data));
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.set(false);
      this.retry();
    };
    this.guard = setTimeout(() => { if (!this.open) ws.close(); }, 9000);
  }

  retry() {
    clearTimeout(this.guard);
    clearInterval(this.ping);
    if (this.dead) return;
    this.timer = setTimeout(() => this.connect(), this.wait);
    this.wait = Math.min(this.wait * 1.7, 8000);
  }

  /** Uygulamaya geri dönünce beklemeden yeniden bağlan. */
  wake() {
    if (this.dead || (this.ws && this.ws.readyState < 2)) return;
    clearTimeout(this.timer);
    this.wait = 800;
    this.connect();
  }

  set(open) {
    if (open === this.open) return;
    this.open = open;
    this.onState();
  }

  feed(chunk) {
    const all = new Uint8Array(this.buf.length + chunk.length);
    all.set(this.buf);
    all.set(chunk, this.buf.length);
    this.buf = all;
    for (;;) {
      let len = 0;
      let mul = 1;
      let i = 1;
      let b;
      do {
        if (i >= this.buf.length || i > 4) return;
        b = this.buf[i++];
        len += (b & 127) * mul;
        mul *= 128;
      } while (b & 128);
      if (this.buf.length < i + len) return;
      const type = this.buf[0] >> 4;
      const body = this.buf.slice(i, i + len);
      this.buf = this.buf.slice(i + len);
      if (type === 2) {
        if (body[1] !== 0) return this.ws.close();
        this.ws.send(Relay.packet(0x82, [0, 1], Relay.str(this.topic), [0]));
      } else if (type === 9) {
        this.wait = 800;
        clearInterval(this.ping);
        this.ping = setInterval(() => this.ws.readyState === 1 && this.ws.send(new Uint8Array([0xc0, 0])), 25000);
        this.set(true);
      } else if (type === 3) {
        const n = (body[0] << 8) | body[1];
        this.onMessage(body.slice(2 + n));
      }
    }
  }

  send(bytes) {
    if (this.open && this.ws.readyState === 1) this.ws.send(Relay.packet(0x30, Relay.str(this.topic), bytes));
  }

  close() {
    this.dead = true;
    clearTimeout(this.guard);
    clearTimeout(this.timer);
    clearInterval(this.ping);
    this.ws?.close();
  }
}

// ---- oda ----
const SAVE = 'yanki:oda';
const BEAT_MS = 2500;
const LOST_MS = 9000;

const readSave = (box) => {
  try {
    const s = JSON.parse(box.getItem(SAVE));
    return s && s.v === PROTO && Date.now() - s.at < 2 * 3600e3 ? s : null;
  } catch { return null; }
};
/** Önce bu sekmenin odası. Yoksa kapanmış bir sekmeninki, ama hâlâ açık olan başka sekmeninki değil. */
export const savedRoom = () => {
  const mine = readSave(sessionStorage);
  if (mine) return mine;
  const other = readSave(localStorage);
  return other && Date.now() - other.at > 6000 ? other : null;
};
export const forgetRoom = () => {
  const mine = readSave(sessionStorage);
  sessionStorage.removeItem(SAVE);
  if (mine && readSave(localStorage)?.id === mine.id) localStorage.removeItem(SAVE);
};

export const onlineSupported = () => Boolean(globalThis.crypto?.subtle && globalThis.WebSocket);

/**
 * Olaylar: status(ad), start({match, history, mine}), again(), quip(i), left()
 * status: connecting | waiting | ready | lost | full | version
 */
export class Room {
  constructor({ code, role, name, on, saved = null, relays = RELAYS }) {
    this.code = code;
    this.role = role; // 0: kuran, 1: katılan
    this.on = on;
    this.relayUrls = relays;
    this.id = saved?.id ?? randomText(12);
    this.waiters = new Map();
    this.lastSeen = 0;
    this.peerSeq = 0;
    this.seq = 0;
    this.status = '';
    this.quipSeen = null;
    this.my = {
      v: PROTO, id: this.id, role, name,
      to: saved?.to ?? null, // kuranın kabul ettiği oyuncu
      m: saved?.m ?? 0, c: {}, r: {}, again: saved?.again ?? 0, q: [0, 0],
    };
    this.mine = saved?.mine ?? {}; // tur -> [plan metni, tuz]
    this.pinned = saved?.pinned ?? {}; // rakibin mühürleri
    this.theirs = saved?.theirs ?? {}; // rakibin açılmış planları (metin)
    this.peerName = saved?.peerName ?? 'Rakip';
    this.resume = Boolean(saved && saved.m > 0);
  }

  async open() {
    const key = await sha(`yanki|anahtar|${this.code}`);
    this.key = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const topic = `yanki1/${hex(await sha(`yanki|oda|${this.code}`)).slice(0, 24)}`;
    if (this.closed) return;
    for (const [r, m] of Object.entries(this.mine)) {
      this.my.c[r] = hex(await sha(m[0] + m[1]));
      if (this.pinned[r]) this.my.r[r] = m;
    }
    this.save();
    this.set('connecting');
    this.relays = this.relayUrls.map((u) => new Relay(u, topic, (b) => this.receive(b), () => this.relayState()));
    this.timer = setInterval(() => this.beat(), BEAT_MS);
    this.onShow = () => {
      if (document.visibilityState !== 'visible') return;
      this.relays.forEach((r) => r.wake());
      this.push();
    };
    document.addEventListener('visibilitychange', this.onShow);
    addEventListener('online', this.onShow);
    if (this.resume) {
      this.lastSeen = Date.now(); // geri dönünce rakibe birkaç saniye tanı
      this.startMatch();
    }
  }

  get online() { return this.relays?.some((r) => r.open); }

  set(status) {
    if (status === this.status) return;
    this.status = status;
    this.on.status?.(status);
  }

  relayState() {
    if (this.online) {
      if (this.status === 'connecting') this.set(this.lastSeen && Date.now() - this.lastSeen < LOST_MS ? 'ready' : this.my.m ? 'lost' : 'waiting');
      this.push();
    } else if (!this.stopped) this.set('connecting');
  }

  beat() {
    this.push();
    this.save(); // zaman damgası: bu oda hâlâ açık
    if (this.status === 'ready' && Date.now() - this.lastSeen > LOST_MS) this.set('lost');
  }

  save() {
    if (this.closed || this.stopped) return;
    const text = JSON.stringify({
      v: PROTO, at: Date.now(), code: this.code, role: this.role, id: this.id, to: this.my.to, m: this.my.m,
      again: this.my.again, mine: this.mine, pinned: this.pinned, theirs: this.theirs, peerName: this.peerName, name: this.my.name,
    });
    try {
      sessionStorage.setItem(SAVE, text);
      localStorage.setItem(SAVE, text);
    } catch { /* gizli sekmede kayıt yok, maç yine sürer */ }
  }

  async push() {
    if (!this.key || !this.online) return;
    this.seq = Math.max(this.seq + 1, Date.now());
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, enc.encode(JSON.stringify({ ...this.my, n: this.seq })));
    const out = new Uint8Array(12 + data.byteLength);
    out.set(iv);
    out.set(new Uint8Array(data), 12);
    for (const r of this.relays) r.send(out);
  }

  async receive(bytes) {
    let msg;
    try {
      msg = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, this.key, bytes.slice(12))));
    } catch { return; } // bu odaya ait değil
    // Mesajlar sırayla işlensin, mühür denetimi bitmeden yenisi başlamasın.
    this.queue = (this.queue ?? Promise.resolve()).then(() => this.handle(msg)).catch((e) => console.warn('oda', e));
  }

  async handle(p) {
    if (this.closed || this.stopped || !p || p.id === this.id || p.role === this.role) return;
    if (p.v !== PROTO) { this.stopped = true; return this.set('version'); }

    if (this.role === 0) {
      if (this.my.to && this.my.to !== p.id) {
        // Arkadaşın linki başka tarayıcıda açmış olabilir: eskisi sustuysa yenisini al.
        if (p.bye || (this.lastSeen && Date.now() - this.lastSeen < 8000)) return;
        this.my.to = null;
      }
      if (p.bye) return this.peerLeft();
      if (!this.my.to) {
        this.my.to = p.id;
        this.peerSeq = 0;
        this.seen(p);
        this.nextMatch(this.my.m + 1);
        return;
      }
    } else {
      if (this.host && this.host !== p.id) return;
      this.host = p.id;
      if (p.to && p.to !== this.id) {
        this.stopped = true;
        return this.set('full');
      }
      if (p.bye) return this.peerLeft();
      if (!p.to) return this.push(); // kuran henüz bizi görmedi
    }

    if (p.n <= this.peerSeq) return;
    this.peerSeq = p.n;
    this.seen(p);

    if (this.role === 1 && p.m > this.my.m) this.nextMatch(p.m);
    if (p.q && this.quipSeen !== null && p.q[0] > this.quipSeen) this.on.quip?.(p.q[1]);
    this.quipSeen = p.q?.[0] ?? 0;

    if (p.m !== this.my.m) return;
    let changed = false;
    for (const [r, c] of Object.entries(p.c ?? {})) {
      if (this.pinned[r] || typeof c !== 'string') continue;
      this.pinned[r] = c;
      changed = true;
      this.on.locked?.(Number(r));
    }
    // Planımı ancak rakip kendininkini mühürledikten sonra açarım.
    for (const r of Object.keys(this.mine)) {
      if (this.pinned[r] && !this.my.r[r]) { this.my.r[r] = this.mine[r]; changed = true; }
    }
    for (const [r, v] of Object.entries(p.r ?? {})) {
      if (this.theirs[r] || !this.pinned[r] || !this.mine[r] || !Array.isArray(v)) continue;
      if (hex(await sha(String(v[0]) + String(v[1]))) !== this.pinned[r]) { console.warn('mühür tutmadı', r); continue; }
      this.theirs[r] = String(v[0]);
      changed = true;
    }
    if (changed) { this.save(); this.push(); this.flush(); }
    if (this.role === 0 && this.my.again === this.my.m && p.again === this.my.m) this.nextMatch(this.my.m + 1);
    else if (p.again === this.my.m && this.my.again !== this.my.m) this.on.again?.();
  }

  seen(p) {
    this.lastSeen = Date.now();
    this.peerName = String(p.name || 'Rakip').slice(0, 14);
    this.set('ready');
  }

  peerLeft() {
    if (!this.my.m) return;
    this.stopped = true;
    forgetRoom();
    this.on.left?.();
  }

  nextMatch(m) {
    Object.assign(this.my, { m, c: {}, r: {} });
    this.mine = {};
    this.pinned = {};
    this.theirs = {};
    this.waiters.clear();
    this.save();
    this.push();
    this.startMatch();
  }

  /** Bilinen turlar: ikisi de açılmış olanlar. */
  history() {
    const out = [];
    for (let r = 0; this.mine[r] && this.theirs[r]; r++) out.push(this.pair(out, r));
    return out;
  }

  pair(before, r) {
    const read = (text, side) => {
      let raw = null;
      try { raw = JSON.parse(text); } catch { /* bozuk plan boş sayılır */ }
      return sanitizePlan(raw, ammoLeft(before, side, AMMO));
    };
    const me = read(this.mine[r][0], this.role);
    const foe = read(this.theirs[r], 1 - this.role);
    return this.role === 0 ? [me, foe] : [foe, me];
  }

  startMatch() {
    const history = this.history();
    this.on.start?.({ match: this.my.m, history, committed: Boolean(this.mine[history.length]) });
  }

  /** Planı mühürler. Rakip de mühürleyince ikisi birden açılır. */
  async play(round, plan) {
    if (this.mine[round]) return;
    const m = [JSON.stringify(plan), randomText(16)];
    this.mine[round] = m;
    this.my.c[round] = hex(await sha(m[0] + m[1]));
    if (this.pinned[round]) this.my.r[round] = m;
    this.save();
    this.push();
  }

  /** Bu turun iki planı da açılınca çözülür. */
  both(round, before) {
    return new Promise((ok) => {
      this.waiters.set(round, () => ok(this.pair(before, round)));
      this.flush();
    });
  }

  flush() {
    for (const [r, fn] of this.waiters) {
      if (this.mine[r] && this.theirs[r]) { this.waiters.delete(r); fn(); }
    }
  }

  rematch() {
    this.my.again = this.my.m;
    this.save();
    this.push();
  }

  quip(i) {
    this.my.q = [this.my.q[0] + 1, i];
    this.push();
  }

  async close(bye = true) {
    if (this.closed) return;
    if (bye && !this.stopped) { this.my.bye = true; await this.push(); }
    this.closed = true;
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onShow);
    removeEventListener('online', this.onShow);
    setTimeout(() => this.relays?.forEach((r) => r.close()), 300);
    if (bye) forgetRoom();
  }
}
