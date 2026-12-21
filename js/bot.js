// Bot rakibin planını görmez: olası rakip planları uydurur, kendi adaylarını
// bunlara karşı simüle eder ve en çok kazananı seçer.
import { W, H, R, CX, CY, ZONE, TICKS, MAX_PATH, AMMO, CIGLIK, KORO, NARA, SHOTS } from './config.js';
import { simulate, spawnOf, walkToward, simplify, trackOf, ammoLeft } from './sim.js';

export const LEVELS = {
  kolay: { name: 'Kolay', mine: 5, theirs: 2, pick: 3 },
  orta: { name: 'Orta', mine: 22, theirs: 6, pick: 2 },
  zor: { name: 'Zor', mine: 60, theirs: 12, pick: 1 },
};

const rnd = (a, b) => a + Math.random() * (b - a);
const chance = (p) => Math.random() < p;

function randomPath(map, side, round) {
  const from = spawnOf(side, round);
  const stops = [];
  const n = chance(0.35) ? 1 : 2;
  const fwd = side === 0 ? -1 : 1;
  for (let i = 0; i < n; i++) {
    stops.push({ x: rnd(R, W - R), y: chance(0.75) ? from.y + fwd * rnd(120, 720) : rnd(R, H - R) });
  }
  if (chance(0.82)) {
    const a = rnd(0, Math.PI * 2);
    const d = rnd(0, ZONE * 0.9);
    stops.push({ x: CX + Math.cos(a) * d, y: CY + Math.sin(a) * d });
    if (chance(0.3)) stops.push({ x: rnd(R, W - R), y: rnd(300, H - 300) });
  }
  let head = from;
  let left = MAX_PATH;
  const pts = [];
  for (const s of stops) {
    for (const q of walkToward(map, head, s, left)) {
      left -= Math.hypot(q[0] - head.x, q[1] - head.y);
      head = { x: q[0], y: q[1] };
      pts.push(q);
    }
  }
  return simplify(from, pts);
}

/** Hedefin gideceği yere nişan alır. */
function aimAt(me, foe, k, t) {
  const x = me.xs[t];
  const y = me.ys[t];
  let ft = t;
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot(foe.xs[ft] - x, foe.ys[ft] - y);
    ft = Math.min(TICKS, Math.round(t + d / SHOTS[k].speed));
  }
  const dx = foe.xs[ft] - x;
  const dy = foe.ys[ft] - y;
  const d = Math.hypot(dx, dy) || 1;
  return { k, t, x: Math.round((dx / d) * 1000), y: Math.round((dy / d) * 1000) };
}

function randomShot(map, plan, side, round, foePlan, ammo) {
  const kinds = [CIGLIK, KORO, NARA].filter((k) => ammo[k] > 0);
  if (!kinds.length) return null;
  const me = trackOf(map, plan, side, round);
  const foe = trackOf(map, foePlan, 1 - side, round);
  const k = kinds[Math.floor(Math.random() * kinds.length)];
  if (k === NARA) {
    let best = 1e9;
    let at = 200;
    for (let t = 20; t < TICKS - 10; t += 6) {
      const d = Math.hypot(me.xs[t] - foe.xs[t], me.ys[t] - foe.ys[t]);
      if (d < best) { best = d; at = t; }
    }
    return { k, t: Math.max(5, at - Math.floor(rnd(6, 18))), x: 0, y: 0 };
  }
  return aimAt(me, foe, k, Math.floor(rnd(8, k === KORO ? 270 : 230)));
}

export function makePlan(map, rounds, side) {
  const round = rounds.length;
  const mine = { p: randomPath(map, side, round), s: null };
  const guess = { p: randomPath(map, 1 - side, round), s: null };
  mine.s = randomShot(map, mine, side, round, guess, ammoLeft(rounds, side, AMMO));
  return mine;
}

const pause = () => new Promise((r) => setTimeout(r));

/** rounds: oynanmış turlar. Arayüzü dondurmamak için işi parçalara böler. */
export async function think(map, rounds, side, level = 'orta') {
  const cfg = LEVELS[level] ?? LEVELS.orta;
  const foes = Array.from({ length: cfg.theirs }, () => makePlan(map, rounds, 1 - side));
  const ranked = [];
  let slice = performance.now();
  for (let i = 0; i < cfg.mine; i++) {
    const mine = makePlan(map, rounds, side);
    let score = Math.random() * 0.02;
    for (const foe of foes) {
      const pair = side === 0 ? [mine, foe] : [foe, mine];
      const { result } = simulate(map, [...rounds, pair], { record: false });
      if (result.winner === side) score += result.reason === 'hit' ? 1.15 : 1;
      else if (result.winner === 1 - side) score -= 1;
      if (performance.now() - slice > 8) {
        await pause();
        slice = performance.now();
      }
    }
    ranked.push({ mine, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked[Math.floor(Math.random() * Math.min(cfg.pick, ranked.length))].mine;
}
