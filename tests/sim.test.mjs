import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, mapFor } from '../js/maps.js';
import { W, H, R, CX, CY, ZONE, TICKS, MAX_PATH, SPAWN_X, NARA, CIGLIK, KORO } from '../js/config.js';
import { simulate, resolve, spawnOf, sanitizePlan, walkToward, simplify, pathLength, trackOf } from '../js/sim.js';
import { makePlan, think } from '../js/bot.js';

// Testler her çalıştırmada aynı olsun: rastgelelik sabit tohumdan gelir.
let seed = 20261221;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const open = { name: 'boş', rects: [], circles: [] };
const flipPlan = (p) => ({
  p: p.p.map(([x, y]) => [W - x, H - y]),
  s: p.s && { ...p.s, x: -p.s.x, y: -p.s.y },
});

test('haritalarda doğuş noktaları ve merkez boş', () => {
  for (const m of MAPS) {
    for (let r = 0; r < SPAWN_X.length; r++) {
      for (const s of [0, 1]) {
        const p = spawnOf(s, r);
        assert.equal(resolve(p.x, p.y, m).depth, 0, `${m.name} tur ${r}`);
      }
    }
    for (const [dx, dy] of [[0, 0], [ZONE, 0], [-ZONE, 0], [0, ZONE], [0, -ZONE]]) {
      assert.equal(resolve(CX + dx * 0.7, CY + dy * 0.7, m).depth, 0, `${m.name} merkez`);
    }
  }
});

test('aynı planlar her zaman aynı turu verir', () => {
  for (let i = 0; i < 40; i++) {
    const map = MAPS[i % MAPS.length];
    const rounds = [];
    for (let r = 0; r < 5; r++) rounds.push([makePlan(map, rounds, 0), makePlan(map, rounds, 1)]);
    const copy = JSON.parse(JSON.stringify(rounds));
    assert.deepEqual(simulate(map, rounds), simulate(map, copy));
    const fast = simulate(map, rounds, { record: false }).result;
    assert.deepEqual(fast, simulate(map, rounds).result);
  }
});

test('saha adil: taraflar yer değişince kazanan da değişir', () => {
  let same = 0;
  for (let i = 0; i < 200; i++) {
    const map = MAPS[i % MAPS.length];
    const a = makePlan(map, [], 0);
    const b = makePlan(map, [], 1);
    const w1 = simulate(map, [[a, b]]).result.winner;
    const w2 = simulate(map, [[flipPlan(b), flipPlan(a)]]).result.winner;
    if ((w1 < 0 && w2 < 0) || w1 === 1 - w2) same++;
  }
  assert.ok(same >= 198, `${same}/200`);
});

test('düz çığlık duran rakibi vurur, yankı mermiyi keser', () => {
  const shoot = { p: [], s: { k: CIGLIK, t: 0, x: 0, y: -1000 } };
  const idle = { p: [], s: null };
  const one = simulate(open, [[shoot, idle]]);
  assert.equal(one.result.winner, 0);
  assert.equal(one.result.reason, 'hit');

  // İkinci turda rakibin yankısı tam yolun üstünde durursa kalkan olur.
  const from = spawnOf(0, 1);
  const foe = spawnOf(1, 1);
  const dx = foe.x - from.x;
  const dy = foe.y - from.y;
  const shield = { p: [[Math.round(from.x + dx * 0.7), Math.round(from.y + dy * 0.7)]], s: null };
  const aim = { p: [], s: { k: CIGLIK, t: 200, x: dx, y: dy } };
  const two = simulate(open, [[idle, shield], [aim, idle]]);
  assert.equal(two.actors.find((a) => a.side === 1 && a.round === 0).deadAt > 0, true);
  assert.notEqual(two.result.reason, 'hit');
});

test('nara yakındakini vurur ve gelen mermiyi siler', () => {
  const s0 = spawnOf(0, 0);
  const near = { p: [[s0.x, H - s0.y + 200]], s: { k: NARA, t: 260, x: 0, y: 0 } };
  const idle = { p: [], s: null };
  assert.equal(simulate(open, [[near, idle]]).result.reason, 'hit');

  const shoot = { p: [], s: { k: CIGLIK, t: 0, x: 0, y: -1000 } };
  const guard = { p: [], s: { k: NARA, t: 60, x: 0, y: 0 } };
  const sim = simulate(open, [[shoot, guard]]);
  assert.ok(sim.events.some((e) => e.type === 'block'));
  assert.notEqual(sim.result.reason, 'hit');
});

test('kimse vurulmazsa ortada daha uzun kalan alır', () => {
  const s = spawnOf(0, 0);
  const go = { p: [[s.x, CY]], s: null };
  const idle = { p: [], s: null };
  const sim = simulate(open, [[go, idle]]);
  assert.deepEqual([sim.result.winner, sim.result.reason], [0, 'zone']);
  assert.ok(sim.zone[0] > 100);
});

test('çizilen yol duvara girmez ve bütçeyi aşmaz', () => {
  for (const map of MAPS) {
    for (let i = 0; i < 60; i++) {
      const plan = makePlan(map, [], i % 2);
      const from = spawnOf(i % 2, 0);
      assert.ok(pathLength(from, plan.p) <= MAX_PATH + 6, 'tam sayıya yuvarlama payı');
      const tr = trackOf(map, plan, i % 2, 0);
      const last = plan.p.at(-1) ?? [from.x, from.y];
      assert.ok(Math.hypot(tr.xs[TICKS] - last[0], tr.ys[TICKS] - last[1]) < 8, 'yol sonuna varır');
      for (let t = 0; t <= TICKS; t += 5) assert.ok(resolve(tr.xs[t], tr.ys[t], map).depth < 1);
    }
  }
  const out = walkToward(open, { x: 500, y: 500 }, { x: 500, y: 200 }, 100);
  assert.ok(pathLength({ x: 500, y: 500 }, simplify({ x: 500, y: 500 }, out)) <= 101);
});

test('bozuk veya hileli plan temizlenir', () => {
  assert.deepEqual(sanitizePlan(null), { p: [], s: null });
  assert.deepEqual(sanitizePlan({ p: 'x', s: { k: 7 } }), { p: [], s: null });
  const p = sanitizePlan({ p: [[-50, 9999], ['a', null]], s: { k: CIGLIK, t: 900, x: 5e9, y: 1 } });
  assert.deepEqual(p, { p: [[0, H], [0, 0]], s: { k: CIGLIK, t: TICKS - 1, x: 1000, y: 1 } });
  assert.equal(sanitizePlan({ p: [], s: { k: KORO, t: 1, x: 1, y: 1 } }, [1, 0, 1]).s, null);
  // Duvarın içinden geçen plan duvarda kalır.
  const map = MAPS[4];
  const tr = trackOf(map, { p: [[500, 200]], s: null }, 0, 0);
  assert.ok(tr.ys[TICKS] > 1000);
});

test('oda kodu iki cihazda aynı haritayı verir', () => {
  assert.equal(mapFor('ABC234', 1), mapFor('ABC234', 1));
  assert.notEqual(mapFor('ABC234', 1), mapFor('ABC234', 2));
});

test('zor bot kolay botu yener', async () => {
  let hard = 0;
  let easy = 0;
  for (let i = 0; i < 60; i++) {
    const map = MAPS[i % MAPS.length];
    const pair = [await think(map, [], 0, i % 2 ? 'zor' : 'kolay'), await think(map, [], 1, i % 2 ? 'kolay' : 'zor')];
    const w = simulate(map, [pair]).result.winner;
    if (w < 0) continue;
    if ((w === 0) === Boolean(i % 2)) hard++;
    else easy++;
  }
  assert.ok(hard > easy, `zor ${hard}, kolay ${easy}`);
});
