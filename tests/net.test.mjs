// Oda kuralları, bellekte çalışan sahte bir MQTT aktarıcısıyla sınanır.
import test from 'node:test';
import assert from 'node:assert/strict';

const box = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
globalThis.localStorage = box();
globalThis.sessionStorage = box();
globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};

const clients = new Set();
let twice = false; // her mesajı iki kez teslim et
let drop = 0; // sıradaki n mesajı kaybet
globalThis.WebSocket = class {
  constructor() {
    this.readyState = 0;
    setTimeout(() => { this.readyState = 1; this.onopen?.(); });
  }
  send(b) {
    const type = b[0] >> 4;
    const reply = (...x) => setTimeout(() => this.onmessage?.({ data: new Uint8Array(x).buffer }));
    if (type === 1) reply(0x20, 2, 0, 0);
    if (type === 8) { clients.add(this); reply(0x90, 3, 0, 1, 0); }
    if (type === 3) {
      if (drop > 0) { drop--; return; }
      for (const c of clients) {
        for (let i = 0; i < (twice ? 2 : 1); i++) {
          // Paketi ortadan böl: ağda parçalı gelebilir.
          const cut = Math.floor(b.length / 2);
          setTimeout(() => c.onmessage?.({ data: b.slice(0, cut).buffer }));
          setTimeout(() => c.onmessage?.({ data: b.slice(cut).buffer }));
        }
      }
    }
  }
  close() { clients.delete(this); this.readyState = 3; this.onclose?.(); }
};

const { Room, isCode, cleanCode, randomText } = await import('../js/net.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => {
  const t = Date.now();
  while (!fn()) { if (Date.now() - t > ms) throw new Error('zaman aşımı'); await wait(5); }
};
const enter = async (code, role, name) => {
  const seen = { status: '', starts: 0, left: false };
  const room = new Room({
    code, role, name, relays: ['ws://sahte'],
    on: { status: (s) => { seen.status = s; }, start: () => { seen.starts++; }, left: () => { seen.left = true; } },
  });
  await room.open();
  return { room, seen };
};
const plan = (x) => ({ p: [[x, 1000]], s: { k: 0, t: 30, x: 0, y: -1000 } });

test('kodlar okunaklı ve geçerli', () => {
  for (let i = 0; i < 50; i++) assert.ok(isCode(randomText(6)));
  assert.equal(cleanCode(' abc-234 '), 'ABC234');
  assert.equal(isCode('ABC10O'), false);
});

test('iki oyuncu eşleşir, plan ancak iki mühürden sonra açılır, rövanş başlar', async () => {
  twice = true;
  const a = await enter('ABC234', 0, 'Ada');
  await until(() => a.seen.status === 'waiting');
  const b = await enter('ABC234', 1, 'Can');
  await until(() => a.seen.starts === 1 && b.seen.starts === 1);
  assert.equal(b.room.peerName, 'Ada');

  await a.room.play(0, plan(400));
  await until(() => b.room.pinned[0]);
  await wait(60);
  assert.deepEqual(a.room.my.r, {}, 'rakip hazır olmadan plan gönderilmez');
  assert.deepEqual(b.room.theirs, {});

  await b.room.play(0, plan(600));
  const [pa, pb] = await Promise.all([a.room.both(0, []), b.room.both(0, [])]);
  assert.deepEqual(pa, pb);
  assert.deepEqual([pa[0].p[0][0], pa[1].p[0][0]], [400, 600]);

  // Üçüncü kişi giremez.
  const c = await enter('ABC234', 1, 'Ece');
  await until(() => c.seen.status === 'full');
  await c.room.close(false);

  a.room.rematch();
  b.room.rematch();
  await until(() => a.seen.starts === 2 && b.seen.starts === 2);
  assert.equal(a.room.my.m, 2);
  assert.deepEqual(b.room.mine, {});

  await b.room.close();
  await until(() => a.seen.left);
  await a.room.close();
  twice = false;
});

test('kaybolan mesajlar maçı kilitlemez', async () => {
  const a = await enter('DEF567', 0, 'Ada');
  const b = await enter('DEF567', 1, 'Can');
  await until(() => a.seen.starts === 1 && b.seen.starts === 1);
  await wait(50);
  drop = 3;
  await Promise.all([a.room.play(0, plan(300)), b.room.play(0, plan(700))]);
  const [pa, pb] = await Promise.all([a.room.both(0, []), b.room.both(0, [])]);
  assert.deepEqual(pa, pb);
  await a.room.close();
  await b.room.close();
});
