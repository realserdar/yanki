// Belirlenimci simülasyon. İki cihaz aynı planlardan birebir aynı turu hesaplar,
// bu yüzden yalnızca + - * / ve Math.sqrt kullanılır (sin/cos tarayıcıdan tarayıcıya değişebilir).
import {
  W, H, R, CX, CY, ZONE, TICKS, SPEED, AFTERMATH,
  SPAWN_X, SPAWN_Y, SHOTS, CIGLIK, KORO, NARA,
} from './config.js';

export function spawnOf(side, round) {
  const x = SPAWN_X[round % SPAWN_X.length];
  return side === 0 ? { x, y: SPAWN_Y } : { x: W - x, y: H - SPAWN_Y };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Oyuncuyu duvarların dışına iter. depth: ne kadar içeri girdiği. */
export function resolve(px, py, map, rad = R) {
  let x = clamp(px, rad, W - rad);
  let y = clamp(py, rad, H - rad);
  let depth = 0;
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (const b of map.rects) {
      const qx = clamp(x, b.x, b.x + b.w);
      const qy = clamp(y, b.y, b.y + b.h);
      const dx = x - qx;
      const dy = y - qy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rad * rad) continue;
      moved = true;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        if (rad - d > depth) depth = rad - d;
        x = qx + (dx / d) * rad;
        y = qy + (dy / d) * rad;
      } else {
        const l = x - b.x;
        const r = b.x + b.w - x;
        const t = y - b.y;
        const o = b.y + b.h - y;
        const m = Math.min(l, r, t, o);
        if (rad + m > depth) depth = rad + m;
        if (m === l) x = b.x - rad;
        else if (m === r) x = b.x + b.w + rad;
        else if (m === t) y = b.y - rad;
        else y = b.y + b.h + rad;
      }
    }
    for (const c of map.circles) {
      const dx = x - c.x;
      const dy = y - c.y;
      const rr = c.r + rad;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      moved = true;
      const d = Math.sqrt(d2);
      if (rr - d > depth) depth = rr - d;
      if (d > 1e-6) {
        x = c.x + (dx / d) * rr;
        y = c.y + (dy / d) * rr;
      } else {
        y = c.y + rr;
      }
    }
    x = clamp(x, rad, W - rad);
    y = clamp(y, rad, H - rad);
    if (!moved) break;
  }
  return { x, y, depth };
}

const trackCache = new WeakMap();

/** Planın her tikteki konumu. arrive: yolun bittiği tik. */
export function trackOf(map, plan, side, round) {
  const hit = trackCache.get(plan);
  if (hit && hit.map === map && hit.side === side && hit.round === round) return hit;
  const s = spawnOf(side, round);
  const xs = new Float64Array(TICKS + 1);
  const ys = new Float64Array(TICKS + 1);
  const pts = plan.p;
  let x = s.x;
  let y = s.y;
  let gx = x;
  let gy = y;
  let i = 0;
  let arrive = 0;
  let stopped = false;
  xs[0] = x;
  ys[0] = y;
  for (let t = 1; t <= TICKS; t++) {
    let left = SPEED;
    while (!stopped && left > 0 && i < pts.length) {
      const dx = pts[i][0] - x;
      const dy = pts[i][1] - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= left) {
        x = pts[i][0];
        y = pts[i][1];
        left -= d;
        i++;
      } else {
        x += (dx / d) * left;
        y += (dy / d) * left;
        left = 0;
      }
      arrive = t;
    }
    if (!stopped) {
      const q = resolve(x, y, map);
      if (q.depth > 24) stopped = true; // duvarın içinden geçen plan orada durur
      else {
        gx = q.x;
        gy = q.y;
      }
    }
    xs[t] = gx;
    ys[t] = gy;
  }
  const out = { map, side, round, xs, ys, arrive };
  trackCache.set(plan, out);
  return out;
}

// ---- mermiler -----------------------------------------------------------

function wallHit(x, y, r, map) {
  if (x < r || x > W - r || y < r || y > H - r) return true;
  for (const b of map.rects) {
    const dx = x - clamp(x, b.x, b.x + b.w);
    const dy = y - clamp(y, b.y, b.y + b.h);
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

/** Mermiyi üçte bir tik ilerletir. 0: sürüyor, 1: sekti, 2: bitti. */
function stepSub(p, map) {
  const nx = p.x + p.vx / 3;
  const ny = p.y + p.vy / 3;
  for (const c of map.circles) {
    const dx = nx - c.x;
    const dy = ny - c.y;
    const rr = c.r + p.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= rr * rr) continue;
    if (p.b <= 0) return 2;
    const d = Math.sqrt(d2) || 1;
    const ux = dx / d;
    const uy = dy / d;
    const dot = p.vx * ux + p.vy * uy;
    if (dot < 0) {
      p.vx -= 2 * dot * ux;
      p.vy -= 2 * dot * uy;
    }
    p.b--;
    return 1;
  }
  const hx = wallHit(nx, p.y, p.r, map);
  const hy = wallHit(p.x, ny, p.r, map);
  const hd = !hx && !hy && wallHit(nx, ny, p.r, map);
  if (hx || hy || hd) {
    if (p.b <= 0) return 2;
    if (hx || hd) p.vx = -p.vx;
    if (hy || hd) p.vy = -p.vy;
    p.b--;
    return 1;
  }
  p.x = nx;
  p.y = ny;
  return 0;
}

// Koro sesleri arasındaki 12 derece: cos ve sin sabit yazıldı.
const FAN = [[1, 0], [0.9781476, 0.2079117], [0.9781476, -0.2079117]];

function launch(shot, x, y, side, round, id) {
  const spec = SHOTS[shot.k];
  const d = Math.sqrt(shot.x * shot.x + shot.y * shot.y) || 1;
  const ux = shot.x / d;
  const uy = shot.y / d;
  const dirs = shot.k === KORO ? FAN : FAN.slice(0, 1);
  return dirs.map(([c, s], i) => ({
    id: id + i, k: shot.k, side, round, x, y,
    vx: (ux * c - uy * s) * spec.speed,
    vy: (ux * s + uy * c) * spec.speed,
    r: spec.radius, b: spec.bounces, life: spec.life,
  }));
}

export const naraRadius = (k) => {
  const n = SHOTS[NARA].grow;
  const u = k >= n ? 1 : k / n;
  return SHOTS[NARA].reach * u * (2 - u);
};

/** Nişan çizgisi için merminin izleyeceği yol. */
export function traceShot(map, shot, x, y, ticks = TICKS) {
  if (shot.k === NARA) return [];
  return launch(shot, x, y, 0, 0, 0).map((p) => {
    const pts = [[p.x, p.y]];
    let n = Math.min(ticks, p.life);
    let dead = false;
    while (n-- > 0 && !dead) {
      for (let j = 0; j < 3; j++) {
        const s = stepSub(p, map);
        if (s === 1) pts.push([p.x, p.y]);
        if (s === 2) { dead = true; break; }
      }
    }
    pts.push([p.x, p.y]);
    return pts;
  });
}

/**
 * Bir turu baştan sona oynatır.
 * rounds: [[plan0, plan1], ...] sonuncusu canlı tur, öncekiler yankı. Boş plan (null) atlanır.
 */
export function simulate(map, rounds, { record = true } = {}) {
  const live = rounds.length - 1;
  const actors = [];
  rounds.forEach((pair, r) => {
    for (const s of [0, 1]) {
      const plan = pair[s];
      if (!plan) continue;
      const tr = trackOf(map, plan, s, r);
      actors.push({ side: s, round: r, live: r === live, xs: tr.xs, ys: tr.ys, arrive: tr.arrive, shot: plan.s, deadAt: -1 });
    }
  });

  let shots = [];
  const pulses = [];
  const events = [];
  const frames = [];
  const zone = [0, 0];
  const zoneLog = record ? [] : null;
  let result = null;
  let end = TICKS;
  let nextId = 1;

  for (let t = 0; t <= end; t++) {
    const k = t < TICKS ? t : TICKS;

    for (const a of actors) {
      if (a.deadAt >= 0 || !a.shot || a.shot.t !== t) continue;
      const x = a.xs[k];
      const y = a.ys[k];
      if (a.shot.k === NARA) pulses.push({ t, side: a.side, round: a.round, x, y });
      else {
        const made = launch(a.shot, x, y, a.side, a.round, nextId);
        nextId += made.length;
        shots.push(...made);
      }
      if (record) events.push({ t, type: 'fire', k: a.shot.k, side: a.side, round: a.round, live: a.live, x, y });
    }

    const struck = [];

    for (const p of pulses) {
      const age = t - p.t;
      if (age > SHOTS[NARA].grow) continue;
      const rad = naraRadius(age);
      const reach = rad + R * 0.4;
      for (const a of actors) {
        if (a.side === p.side || a.deadAt >= 0) continue;
        const dx = a.xs[k] - p.x;
        const dy = a.ys[k] - p.y;
        if (dx * dx + dy * dy <= reach * reach) struck.push([a, p.side, NARA, p.round]);
      }
      shots = shots.filter((q) => {
        if (q.side === p.side) return true;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        if (dx * dx + dy * dy > rad * rad) return true;
        if (record) events.push({ t, type: 'block', side: p.side, x: q.x, y: q.y });
        return false;
      });
    }

    shots = shots.filter((q) => {
      if (q.life-- <= 0) return false;
      for (let j = 0; j < 3; j++) {
        const s = stepSub(q, map);
        if (s && record) events.push({ t, type: s === 1 ? 'bounce' : 'die', side: q.side, x: q.x, y: q.y });
        if (s === 2) return false;
        const rr = R + q.r;
        for (const a of actors) {
          if (a.side === q.side || a.deadAt >= 0) continue;
          const dx = a.xs[k] - q.x;
          const dy = a.ys[k] - q.y;
          if (dx * dx + dy * dy < rr * rr) {
            struck.push([a, q.side, q.k, q.round]);
            return false;
          }
        }
      }
      return true;
    });

    const fallen = [false, false];
    for (const [a, by, kind, from] of struck) {
      if (a.deadAt >= 0) continue;
      a.deadAt = t;
      if (a.live) fallen[a.side] = true;
      if (record) events.push({ t, type: 'hit', by, from, k: kind, side: a.side, round: a.round, live: a.live, x: a.xs[k], y: a.ys[k] });
    }

    if (!result && (fallen[0] || fallen[1])) {
      const winner = fallen[0] && fallen[1] ? -1 : fallen[0] ? 1 : 0;
      result = { winner, reason: winner < 0 ? 'both' : 'hit', t };
      end = t + AFTERMATH;
    }

    if (!result) {
      for (const a of actors) {
        if (!a.live) continue;
        const dx = a.xs[k] - CX;
        const dy = a.ys[k] - CY;
        if (dx * dx + dy * dy < ZONE * ZONE) zone[a.side]++;
      }
    }

    if (record) {
      frames.push(shots.map((q) => ({ id: q.id, k: q.k, side: q.side, round: q.round, x: q.x, y: q.y, vx: q.vx, vy: q.vy })));
      zoneLog.push([zone[0], zone[1]]);
    }
    if (!record && result) break;
  }

  if (!result) {
    let winner = zone[0] === zone[1] ? -1 : zone[0] > zone[1] ? 0 : 1;
    let reason = 'zone';
    if (winner < 0) {
      const d = [Infinity, Infinity];
      for (const a of actors) {
        if (!a.live) continue;
        const dx = a.xs[TICKS] - CX;
        const dy = a.ys[TICKS] - CY;
        d[a.side] = Math.sqrt(dx * dx + dy * dy);
      }
      reason = 'near';
      if (Math.abs(d[0] - d[1]) > 1) winner = d[0] < d[1] ? 0 : 1;
      else reason = 'equal';
    }
    result = { winner, reason, t: TICKS };
  }
  return { actors, frames, events, pulses, zone, zoneLog, result, end };
}

// ---- plan kurma ---------------------------------------------------------

export const emptyPlan = () => ({ p: [], s: null });

/** Parmağa doğru küçük adımlarla ilerler, duvarda kayar. Eklenen noktaları döndürür. */
export function walkToward(map, from, to, budget) {
  const step = 6;
  const out = [];
  let { x, y } = from;
  let left = budget;
  for (let n = 0; n < 400 && left > 0.5; n++) {
    const dx = to.x - x;
    const dy = to.y - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1) break;
    const s = Math.min(step, d, left);
    const q = resolve(x + (dx / d) * s, y + (dy / d) * s, map);
    const mx = q.x - x;
    const my = q.y - y;
    const m = Math.sqrt(mx * mx + my * my);
    // Duvara dik bastırınca ileri geri titremesin.
    const gx = to.x - q.x;
    const gy = to.y - q.y;
    if (m < 0.4 || d - Math.sqrt(gx * gx + gy * gy) < 0.15) break;
    x = q.x;
    y = q.y;
    left -= m;
    out.push([x, y]);
  }
  return out;
}

export function pathLength(from, pts) {
  let len = 0;
  let { x, y } = from;
  for (const [a, b] of pts) {
    len += Math.sqrt((a - x) * (a - x) + (b - y) * (b - y));
    x = a;
    y = b;
  }
  return len;
}

/** Ramer-Douglas-Peucker sadeleştirmesi, tam sayıya yuvarlar. */
export function simplify(from, pts, tol = 2.5) {
  if (!pts.length) return [];
  const all = [[from.x, from.y], ...pts];
  const keep = new Uint8Array(all.length);
  keep[all.length - 1] = 1;
  const stack = [[0, all.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = tol;
    let at = -1;
    const [ax, ay] = all[a];
    const dx = all[b][0] - ax;
    const dy = all[b][1] - ay;
    const l2 = dx * dx + dy * dy || 1;
    for (let i = a + 1; i < b; i++) {
      const u = clamp(((all[i][0] - ax) * dx + (all[i][1] - ay) * dy) / l2, 0, 1);
      const ex = all[i][0] - ax - u * dx;
      const ey = all[i][1] - ay - u * dy;
      const d = Math.sqrt(ex * ex + ey * ey);
      if (d > best) { best = d; at = i; }
    }
    if (at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out = [];
  for (let i = 1; i < all.length; i++) if (keep[i]) out.push([Math.round(all[i][0]), Math.round(all[i][1])]);
  return out;
}

const int = (v, a, b) => (Number.isFinite(v) ? clamp(Math.round(v), a, b) : a);

/** Dışarıdan gelen planı temizler: rakibin gönderdiği hiçbir şeye körü körüne güvenilmez. */
export function sanitizePlan(raw, ammoLeft = [9, 9, 9]) {
  const plan = emptyPlan();
  if (!raw || typeof raw !== 'object') return plan;
  if (Array.isArray(raw.p)) {
    for (const q of raw.p.slice(0, 400)) {
      if (Array.isArray(q)) plan.p.push([int(q[0], 0, W), int(q[1], 0, H)]);
    }
  }
  const s = raw.s;
  if (s && [CIGLIK, KORO, NARA].includes(s.k) && ammoLeft[s.k] > 0) {
    const x = int(s.x, -1000, 1000);
    const y = int(s.y, -1000, 1000);
    if (s.k === NARA || x || y) plan.s = { k: s.k, t: int(s.t, 0, TICKS - 1), x, y };
  }
  return plan;
}

export function ammoLeft(rounds, side, per) {
  const left = [per, per, per];
  for (const pair of rounds) if (pair[side]?.s) left[pair[side].s.k]--;
  return left;
}
