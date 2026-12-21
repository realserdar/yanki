// Çizim: iki mürekkepli baskı (riso) görünümü. Kırmızı ve mavi üst üste gelince koyulaşır.
// Efektler yalnızca zamana bağlıdır, bu sayede ağır çekim ve ileri geri sarma bedava gelir.
import { W, H, R, CX, CY, ZONE, TICKS, SHOTS, CIGLIK, NARA } from './config.js';
import { naraRadius, traceShot, spawnOf } from './sim.js';

export const INK = { paper: '#E3E0EF', floor: '#F5F3FB', navy: '#1B1842', red: '#FF4A36', blue: '#2F49FF', sun: '#FFC61A' };
export const TEAM = [INK.red, INK.blue];
const TAU = Math.PI * 2;
const ease = (u) => 1 - (1 - u) ** 3;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

export function halftone(ctx, color, cell, dot) {
  const s = Math.max(4, Math.round(cell));
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = color;
  for (const [x, y] of [[s / 4, s / 4], [(s * 3) / 4, (s * 3) / 4]]) {
    g.beginPath();
    g.arc(x, y, s * dot, 0, TAU);
    g.fill();
  }
  return ctx.createPattern(c, 'repeat');
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

export class Renderer {
  constructor(canvas, { fit = 'contain' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.fit = fit;
    this.flip = false;
    this.cam = { x: CX, y: CY, zoom: 1 };
    this.floorKey = '';
  }

  /** Ölçüyü CSS boyutundan alır. Değiştiyse true döner. */
  resize(force) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (!w || !h) return false;
    if (!force && w === this.canvas.width && h === this.canvas.height) return false;
    this.canvas.width = w;
    this.canvas.height = h;
    this.setup(w, h, dpr);
    return true;
  }

  setup(w, h, dpr = 1) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    const pad = 34;
    this.base = this.fit === 'cover' ? w / W : Math.min(w / (W + pad), h / (H + pad));
    const cell = 13 * this.base;
    this.dots = TEAM.map((c) => halftone(this.ctx, c, cell, 0.27));
    this.thin = TEAM.map((c) => halftone(this.ctx, c, cell, 0.17));
    this.sunDots = halftone(this.ctx, INK.sun, cell, 0.3);
    this.navyDots = halftone(this.ctx, INK.navy, cell * 0.9, 0.2);
    this.floorKey = '';
  }

  get scale() { return this.base * this.cam.zoom; }

  px(x, y) {
    if (this.flip) { x = W - x; y = H - y; }
    let cx = this.cam.x;
    let cy = this.cam.y;
    if (this.flip) { cx = W - cx; cy = H - cy; }
    return [this.w / 2 + (x - cx) * this.scale, this.h / 2 + (y - cy) * this.scale];
  }

  dir(x, y) { return this.flip ? [-x, -y] : [x, y]; }

  /** Dokunulan yeri (CSS pikseli) saha koordinatına çevirir. */
  toArena(clientX, clientY) {
    const b = this.canvas.getBoundingClientRect();
    const sx = ((clientX - b.left) / b.width) * this.w;
    const sy = ((clientY - b.top) / b.height) * this.h;
    let x = (sx - this.w / 2) / this.scale + (this.flip ? W - this.cam.x : this.cam.x);
    let y = (sy - this.h / 2) / this.scale + (this.flip ? H - this.cam.y : this.cam.y);
    if (this.flip) { x = W - x; y = H - y; }
    return { x, y };
  }

  /** Ekrandaki css pikselinin saha birimi karşılığı. */
  unitsPerCssPx() { return this.dpr / this.scale; }

  // ---- zemin (bir kez çizilip saklanır) ----
  floor(map) {
    const key = `${map.name}|${this.flip}|${this.base}`;
    if (key === this.floorKey) return this.floorLayer;
    this.floorKey = key;
    const s = this.base;
    const m = 30; // gölge payı
    const c = document.createElement('canvas');
    c.width = Math.ceil((W + m * 2) * s);
    c.height = Math.ceil((H + m * 2) * s);
    const g = c.getContext('2d');
    g.scale(s, s);
    g.translate(m, m);

    g.save();
    roundRect(g, 0, 0, W, H, 30);
    g.fillStyle = INK.floor;
    g.fill();
    g.clip();

    // Eş yükselti eğrileri: merkezden yayılan ses gibi.
    const seed = map.name.length * 1.7;
    g.strokeStyle = INK.navy;
    for (let i = 0; i < 17; i++) {
      const r = ZONE + 46 + i * 52;
      g.globalAlpha = i % 4 === 0 ? 0.17 : 0.085;
      g.lineWidth = i % 4 === 0 ? 3.2 : 2.2;
      g.beginPath();
      for (let k = 0; k <= 120; k++) {
        const a = (k / 120) * TAU;
        const wob = 1 + (0.02 + i * 0.006) * (Math.sin(a * 2 + seed) + 0.7 * Math.sin(a * 4 - seed * 2) + 0.4 * Math.sin(a * 6 + i * 0.35));
        const x = CX + Math.cos(a) * r * wob;
        const y = CY + Math.sin(a) * r * wob;
        if (k) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
    g.globalAlpha = 1;

    // Desenler cihaz pikselinde tanımlı, ölçeği geri alarak doldur.
    const pat = (p, fn) => {
      g.save();
      fn();
      g.clip();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = p;
      g.fillRect(0, 0, c.width, c.height);
      g.restore();
    };
    pat(this.sunDots, () => { g.beginPath(); g.arc(CX, CY, ZONE, 0, TAU); });
    g.strokeStyle = INK.navy;
    g.lineWidth = 5;
    g.setLineDash([3, 15]);
    g.lineCap = 'round';
    g.beginPath();
    g.arc(CX, CY, ZONE, 0, TAU);
    g.stroke();
    g.setLineDash([]);

    const rects = map.rects.map((b) => (this.flip ? { x: W - b.x - b.w, y: H - b.y - b.h, w: b.w, h: b.h } : b));
    const circles = map.circles.map((b) => (this.flip ? { x: W - b.x, y: H - b.y, r: b.r } : b));
    const shapes = [
      ...rects.map((b) => (o) => roundRect(g, b.x + o, b.y + o, b.w, b.h, 16)),
      ...circles.map((b) => (o) => { g.beginPath(); g.arc(b.x + o, b.y + o, b.r, 0, TAU); }),
    ];
    for (const f of shapes) pat(this.navyDots, () => f(15));
    g.fillStyle = INK.navy;
    for (const f of shapes) { f(0); g.fill(); }
    // Duvarların üstünde ince parlak çizgi: baskı kayması.
    g.strokeStyle = 'rgba(245,243,251,.22)';
    g.lineWidth = 3;
    for (const b of rects) { roundRect(g, b.x + 8, b.y + 8, b.w - 16, b.h - 16, 10); g.stroke(); }
    for (const b of circles) { g.beginPath(); g.arc(b.x, b.y, b.r - 9, 0, TAU); g.stroke(); }
    g.restore();

    g.strokeStyle = INK.navy;
    g.lineWidth = 7;
    roundRect(g, 0, 0, W, H, 30);
    g.stroke();
    this.floorLayer = { c, m };
    return this.floorLayer;
  }

  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.globalAlpha = 1;
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  /** Yakınlaşınca sahanın çerçevesi yerinde kalır, içindeki görüntü büyür. */
  framed(cam, draw) {
    const zoom = cam.zoom;
    const hw = W / 2 / zoom;
    const hh = H / 2 / zoom;
    this.cam = {
      zoom,
      x: Math.max(hw, Math.min(W - hw, cam.x)) + (cam.dx ?? 0),
      y: Math.max(hh, Math.min(H - hh, cam.y)) + (cam.dy ?? 0),
    };
    this.clear();
    if (zoom < 1.001 && !cam.dx) return draw();
    const g = this.ctx;
    const s = this.base;
    const box = () => roundRect(g, this.w / 2 - (W / 2) * s, this.h / 2 - (H / 2) * s, W * s, H * s, 30 * s);
    g.save();
    box();
    g.clip();
    draw();
    g.restore();
    g.strokeStyle = INK.navy;
    g.lineWidth = 7 * s;
    box();
    g.stroke();
  }

  drawFloor(map) {
    const { c, m } = this.floor(map);
    const z = this.cam.zoom;
    const cx = this.flip ? W - this.cam.x : this.cam.x;
    const cy = this.flip ? H - this.cam.y : this.cam.y;
    const x = this.w / 2 - (cx + m) * this.scale;
    const y = this.h / 2 - (cy + m) * this.scale;
    this.ctx.drawImage(c, x, y, c.width * z, c.height * z);
  }

  // ---- karakterler ----
  bodyPath(side, x, y, r) {
    const g = this.ctx;
    g.beginPath();
    if (side === 0) g.arc(x, y, r, 0, TAU);
    else g.roundRect(x - r * 0.93, y - r * 0.93, r * 1.86, r * 1.86, r * 0.52);
  }

  voice({ x, y, side, look = [0, 0], mouth = 0, echo = false, label = '', alpha = 1, pop = 0 }) {
    const g = this.ctx;
    const s = this.scale;
    const [px, py] = this.px(x, y);
    const [lx, ly] = this.dir(look[0], look[1]);
    const r = R * s * (1 + pop * 0.18);
    g.save();
    g.globalAlpha = alpha;
    this.bodyPath(side, px, py, r);
    if (echo) {
      g.fillStyle = INK.floor;
      g.fill();
      g.fillStyle = this.dots[side];
      g.fill();
      g.lineWidth = 4.5 * s;
      g.strokeStyle = TEAM[side];
      g.stroke();
    } else {
      g.fillStyle = TEAM[side];
      g.fill();
      g.lineWidth = 6 * s;
      g.strokeStyle = INK.navy;
      g.stroke();
    }

    const ex = px + lx * r * 0.2;
    const ey = py + ly * r * 0.2 - r * 0.16;
    for (const k of [-1, 1]) {
      if (!echo) {
        g.fillStyle = INK.floor;
        g.beginPath();
        g.ellipse(ex + k * r * 0.33, ey, r * 0.23, r * 0.28, 0, 0, TAU);
        g.fill();
      }
      g.fillStyle = INK.navy;
      g.beginPath();
      g.arc(ex + k * r * 0.33 + lx * r * 0.09, ey + ly * r * 0.11, r * (echo ? 0.11 : 0.13), 0, TAU);
      g.fill();
    }
    const mx = px + lx * r * 0.22;
    const my = py + ly * r * 0.2 + r * 0.42;
    if (mouth > 0.05) {
      g.fillStyle = INK.navy;
      g.beginPath();
      g.ellipse(mx, my, r * (0.14 + 0.2 * mouth), r * (0.05 + 0.28 * mouth), 0, 0, TAU);
      g.fill();
    } else {
      g.strokeStyle = INK.navy;
      g.lineWidth = r * 0.08;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(mx - r * 0.15, my);
      g.lineTo(mx + r * 0.15, my);
      g.stroke();
    }
    if (label) {
      const bx = px + r * 0.82;
      const by = py - r * 0.82;
      g.fillStyle = INK.navy;
      g.beginPath();
      g.arc(bx, by, r * 0.36, 0, TAU);
      g.fill();
      g.fillStyle = INK.floor;
      g.font = `700 ${r * 0.5}px "Familjen Grotesk", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, bx, by + r * 0.03);
    }
    g.restore();
  }

  // ---- mermi, halka, efekt ----
  shot(q) {
    const g = this.ctx;
    const s = this.scale;
    const [x, y] = this.px(q.x, q.y);
    const [vx, vy] = this.dir(q.vx, q.vy);
    const a = Math.atan2(vy, vx);
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.translate(x, y);
    g.rotate(a);
    g.strokeStyle = TEAM[q.side];
    g.lineCap = 'round';
    const n = q.k === CIGLIK ? 4 : 2;
    const spread = q.k === CIGLIK ? 0.72 : 0.6;
    for (let i = 0; i < n; i++) {
      const rad = (q.k === CIGLIK ? 34 : 26) - i * 5;
      g.globalAlpha = 1 - i * 0.2;
      g.lineWidth = (q.k === CIGLIK ? 11 : 9) * s * (1 - i * 0.13);
      g.beginPath();
      g.arc((-22 - i * 17) * s, 0, rad * s, -spread, spread);
      g.stroke();
    }
    g.restore();
  }

  pulse(p, t) {
    const age = t - p.t;
    const fade = SHOTS[NARA].grow + 20;
    if (age < 0 || age > fade) return;
    const g = this.ctx;
    const s = this.scale;
    const [x, y] = this.px(p.x, p.y);
    const rad = naraRadius(age);
    const out = 1 - clamp01((age - SHOTS[NARA].grow) / 20);
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.globalAlpha = out;
    g.beginPath();
    g.arc(x, y, rad * s, 0, TAU);
    g.fillStyle = this.thin[p.side];
    g.fill();
    g.strokeStyle = TEAM[p.side];
    for (let i = 0; i < 4; i++) {
      const rr = rad - i * 34;
      if (rr < 6) break;
      g.globalAlpha = out * (1 - i * 0.22);
      g.lineWidth = (14 - i * 3) * s;
      g.beginPath();
      g.arc(x, y, rr * s, 0, TAU);
      g.stroke();
    }
    g.restore();
  }

  effect(e, t) {
    const age = t - e.t;
    if (age < 0) return;
    const g = this.ctx;
    const s = this.scale;
    const [x, y] = this.px(e.x, e.y);
    if (e.type === 'bounce' || e.type === 'die' || e.type === 'block') {
      if (age > 14) return;
      const u = age / 14;
      g.save();
      g.globalAlpha = 1 - u;
      g.strokeStyle = e.type === 'block' ? INK.navy : TEAM[e.side];
      g.lineWidth = 5 * s;
      g.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.4;
        const r0 = (12 + ease(u) * 22) * s;
        const r1 = r0 + 13 * s * (1 - u);
        g.beginPath();
        g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
        g.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
        g.stroke();
      }
      g.restore();
      return;
    }
    if (e.type !== 'hit') return;
    const life = e.live ? 60 : 26;
    if (age > life) return;
    const u = clamp01(age / life);
    const big = e.live ? 1 : 0.5;
    g.save();
    g.globalCompositeOperation = 'multiply';
    const n = e.live ? 34 : 14;
    for (let i = 0; i < n; i++) {
      const h = Math.sin(i * 127.1 + e.t * 3.7) * 43758.5453;
      const f = h - Math.floor(h);
      const a = (i / n) * TAU + f * 0.5;
      const d = (50 + f * 190) * ease(u) * big + 20;
      g.globalAlpha = 1 - u;
      g.fillStyle = i % 3 === 0 && e.live ? INK.navy : TEAM[e.side];
      g.beginPath();
      g.arc(x + Math.cos(a) * d * s, y + Math.sin(a) * d * s, (6 + f * 15) * (1 - u * 0.7) * s * (e.live ? 1 : 0.7), 0, TAU);
      g.fill();
    }
    g.restore();
    if (e.live) {
      const v = clamp01(age / 9);
      g.save();
      g.translate(x, y);
      g.rotate(-0.07);
      g.globalAlpha = 1 - clamp01((age - 40) / 20);
      const size = 92 * s * (0.6 + ease(v) * 0.4);
      // Patlama yıldızı
      g.beginPath();
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * TAU;
        const rr = (i % 2 ? 1.12 : 1.62) * size * (1 + 0.08 * Math.sin(i * 5));
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.72);
      }
      g.closePath();
      g.fillStyle = INK.sun;
      g.fill();
      g.lineWidth = 7 * s;
      g.strokeStyle = INK.navy;
      g.lineJoin = 'round';
      g.stroke();
      g.font = `400 ${size * 0.62}px "Dela Gothic One", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = INK.navy;
      g.fillText('PAT!', 0, size * 0.04);
      g.restore();
    }
  }

  zoneMeter(zone, viewer) {
    const g = this.ctx;
    const s = this.scale;
    const [x, y] = this.px(CX, CY);
    g.save();
    g.lineWidth = 15 * s;
    g.lineCap = 'round';
    for (const side of [0, 1]) {
      const u = clamp01(zone[side] / 170);
      if (u <= 0) continue;
      const mid = side === viewer ? Math.PI / 2 : -Math.PI / 2;
      g.strokeStyle = TEAM[side];
      g.beginPath();
      g.arc(x, y, (ZONE + 19) * s, mid - u * Math.PI * 0.485, mid + u * Math.PI * 0.485);
      g.stroke();
    }
    g.restore();
  }

  /** Simülasyonun t anını çizer. */
  world(sim, t, { viewer = 0, showLive = [true, true], ghosts = 1, labels = true, path = true } = {}) {
    const g = this.ctx;
    const s = this.scale;
    const ti = Math.max(0, Math.min(sim.end, Math.floor(t)));
    const k = Math.min(TICKS, ti);
    const fr = Math.min(1, Math.max(0, t - ti));
    const at = (a) => {
      const cap = a.deadAt >= 0 ? Math.min(k, a.deadAt) : k;
      const nx = Math.min(TICKS, cap + 1);
      const f = a.deadAt >= 0 && cap >= a.deadAt ? 0 : fr;
      return [a.xs[cap] + (a.xs[nx] - a.xs[cap]) * f, a.ys[cap] + (a.ys[nx] - a.ys[cap]) * f, cap];
    };

    this.zoneMeter(sim.zoneLog[Math.min(ti, sim.zoneLog.length - 1)] ?? [0, 0], viewer);
    for (const p of sim.pulses) this.pulse(p, t);

    const seen = sim.actors.filter((a) => (a.live ? showLive[a.side] : true));
    // Yankıların az sonra gideceği yol
    if (path) {
      g.save();
      g.lineCap = 'round';
      for (const a of seen) {
        if (a.live || (a.deadAt >= 0 && a.deadAt <= ti)) continue;
        g.globalAlpha = 0.5;
        g.strokeStyle = TEAM[a.side];
        g.lineWidth = 5 * s;
        g.setLineDash([1, 13 * s]);
        g.beginPath();
        for (let q = k; q <= Math.min(TICKS, k + 56); q += 4) {
          const [x, y] = this.px(a.xs[q], a.ys[q]);
          if (q === k) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
      g.restore();
    }

    const order = [...seen].sort((a, b) => a.live - b.live);
    for (const a of order) {
      const dead = a.deadAt >= 0 && ti >= a.deadAt;
      if (dead) continue;
      const [x, y, c] = at(a);
      const b = Math.max(0, c - 5);
      let lx = a.xs[c] - a.xs[b];
      let ly = a.ys[c] - a.ys[b];
      let mouth = 0;
      let pop = 0;
      if (a.shot) {
        const age = t - a.shot.t;
        if (age > -14 && age < 16) {
          mouth = age < 0 ? (14 + age) / 28 : 1 - age / 16;
          pop = age < 0 ? 0 : 1 - age / 16;
          if (a.shot.k !== NARA) { lx = a.shot.x; ly = a.shot.y; }
        }
      }
      const d = Math.hypot(lx, ly);
      if (d > 0.5) { lx /= d; ly /= d; } else { lx = 0; ly = a.side === 0 ? -0.6 : 0.6; }

      if (a.live && d > 0.5) {
        // Hareketin yankısı: geride kalan ince siluetler
        g.save();
        g.globalCompositeOperation = 'multiply';
        g.strokeStyle = TEAM[a.side];
        for (let i = 3; i >= 1; i--) {
          const q = Math.max(0, c - i * 8);
          const [tx, ty] = this.px(a.xs[q], a.ys[q]);
          g.globalAlpha = 0.55 - i * 0.13;
          g.lineWidth = 4.5 * s;
          this.bodyPath(a.side, tx, ty, R * s * (1 - i * 0.07));
          g.stroke();
        }
        g.restore();
      }
      this.voice({ x, y, side: a.side, look: [lx, ly], mouth, pop, echo: !a.live, label: !a.live && labels ? String(a.round + 1) : '', alpha: a.live ? 1 : ghosts });
    }

    const fa = sim.frames[ti] ?? [];
    const fb = new Map((sim.frames[ti + 1] ?? []).map((q) => [q.id, q]));
    for (const q of fa) {
      const n = fb.get(q.id);
      this.shot(n ? { ...q, x: q.x + (n.x - q.x) * fr, y: q.y + (n.y - q.y) * fr } : q);
    }
    for (const e of sim.events) if (e.t <= t && t - e.t < 62) this.effect(e, t);
  }

  // ---- planlama katmanı ----
  polyline(pts) {
    const g = this.ctx;
    g.beginPath();
    pts.forEach(([x, y], i) => {
      const [a, b] = this.px(x, y);
      if (i) g.lineTo(a, b);
      else g.moveTo(a, b);
    });
  }

  planUnder({ plan, side, round, map, shotPos, clock, leftU, drawing }) {
    const g = this.ctx;
    const s = this.scale;
    const from = spawnOf(side, round);
    const ink = TEAM[side];
    g.save();
    g.lineJoin = g.lineCap = 'round';
    if (plan.p.length) {
      const pts = [[from.x, from.y], ...plan.p];
      g.globalCompositeOperation = 'multiply';
      g.strokeStyle = ink;
      g.globalAlpha = 0.2;
      g.lineWidth = 40 * s;
      this.polyline(pts);
      g.stroke();
      g.globalAlpha = 1;
      g.lineWidth = 9 * s;
      g.setLineDash([20 * s, 17 * s]);
      g.lineDashOffset = -clock * 0.05 * s;
      g.stroke();
      g.setLineDash([]);
    } else {
      // Başlangıçta nereden tutulacağını gösteren halka
      const [x, y] = this.px(from.x, from.y);
      for (let i = 0; i < 3; i++) {
        const u = ((clock * 0.0006 + i / 3) % 1);
        g.globalAlpha = (1 - u) * 0.8;
        g.strokeStyle = ink;
        g.lineWidth = 6 * s;
        g.beginPath();
        g.arc(x, y, (R + u * 85) * s, 0, TAU);
        g.stroke();
      }
    }
    g.globalAlpha = 1;

    const shot = plan.s;
    if (shot && shotPos) {
      const [x, y] = this.px(shotPos.x, shotPos.y);
      if (shot.k === NARA) {
        g.globalCompositeOperation = 'multiply';
        g.beginPath();
        g.arc(x, y, SHOTS[NARA].reach * s, 0, TAU);
        g.fillStyle = this.thin[side];
        g.fill();
        g.globalCompositeOperation = 'source-over';
        g.strokeStyle = INK.navy;
        g.lineWidth = 6 * s;
        g.setLineDash([16 * s, 13 * s]);
        g.stroke();
      } else {
        g.globalCompositeOperation = 'source-over';
        g.strokeStyle = INK.navy;
        for (const pts of traceShot(map, shot, shotPos.x, shotPos.y, 90)) {
          g.lineWidth = 6 * s;
          g.setLineDash([2 * s, 17 * s]);
          this.polyline(pts);
          g.stroke();
          g.setLineDash([]);
          const [ex, ey] = this.px(...pts.at(-1));
          g.fillStyle = INK.navy;
          g.beginPath();
          g.arc(ex, ey, 10 * s, 0, TAU);
          g.fill();
        }
      }
      g.setLineDash([]);
    }
    if (drawing) {
      // Kalan yolu gösteren halka
      const end = plan.p.at(-1) ?? [from.x, from.y];
      const [x, y] = this.px(end[0], end[1]);
      g.globalCompositeOperation = 'source-over';
      g.lineWidth = 13 * s;
      g.strokeStyle = 'rgba(27,24,66,.16)';
      g.beginPath();
      g.arc(x, y, 92 * s, 0, TAU);
      g.stroke();
      g.strokeStyle = INK.navy;
      g.beginPath();
      g.arc(x, y, 92 * s, -Math.PI / 2, -Math.PI / 2 + TAU * leftU);
      g.stroke();
    }
    g.restore();
  }

  planOver({ shotPos, plan, danger, track }) {
    const g = this.ctx;
    const s = this.scale;
    g.save();
    if (plan.s && shotPos) {
      const [x, y] = this.px(shotPos.x, shotPos.y);
      g.fillStyle = INK.sun;
      g.strokeStyle = INK.navy;
      g.lineWidth = 6 * s;
      g.beginPath();
      g.arc(x, y, 17 * s, 0, TAU);
      g.fill();
      g.stroke();
      if (plan.s.k !== NARA) {
        const d = Math.hypot(plan.s.x, plan.s.y) || 1;
        const [ux, uy] = this.dir(plan.s.x / d, plan.s.y / d);
        const len = 128 * s;
        g.lineCap = 'round';
        g.lineWidth = 13 * s;
        g.beginPath();
        g.moveTo(x + ux * 30 * s, y + uy * 30 * s);
        g.lineTo(x + ux * len, y + uy * len);
        g.stroke();
        g.fillStyle = INK.navy;
        g.beginPath();
        g.moveTo(x + ux * (len + 38 * s), y + uy * (len + 38 * s));
        g.lineTo(x + ux * len - uy * 27 * s, y + uy * len + ux * 27 * s);
        g.lineTo(x + ux * len + uy * 27 * s, y + uy * len - ux * 27 * s);
        g.closePath();
        g.fill();
      }
    }
    if (danger >= 0) {
      const [x, y] = this.px(track.xs[danger], track.ys[danger]);
      const r = 27 * s;
      g.fillStyle = INK.navy;
      g.beginPath();
      g.arc(x, y, r * 1.25, 0, TAU);
      g.fill();
      g.strokeStyle = INK.sun;
      g.lineWidth = 9 * s;
      g.lineCap = 'round';
      for (const k of [-1, 1]) {
        g.beginPath();
        g.moveTo(x - r * 0.45 * k, y - r * 0.45);
        g.lineTo(x + r * 0.45 * k, y + r * 0.45);
        g.stroke();
      }
    }
    g.restore();
  }
}

/** Maç sonu afişi: bütün turların yolları iki mürekkeple üst üste basılır. */
export function drawPoster(canvas, { map, rounds, sims, names, score, viewer = 0 }) {
  const PW = 1080;
  const PH = 1520;
  canvas.width = PW;
  canvas.height = PH;
  const g = canvas.getContext('2d');
  g.fillStyle = INK.paper;
  g.fillRect(0, 0, PW, PH);

  const art = document.createElement('canvas');
  art.width = 940;
  art.height = 1270;
  const r = new Renderer(art);
  r.flip = viewer === 1;
  r.setup(940, 1270);
  r.clear();
  r.drawFloor(map);
  const c = r.ctx;
  const s = r.scale;
  c.lineJoin = c.lineCap = 'round';
  c.globalCompositeOperation = 'multiply';
  rounds.forEach((pair, i) => {
    const sim = sims[i];
    for (const side of [0, 1]) {
      const a = sim.actors.find((q) => q.live && q.side === side);
      if (!a) continue;
      const stop = a.deadAt >= 0 ? a.deadAt : TICKS;
      const pts = [];
      for (let t = 0; t <= stop; t += 3) pts.push([a.xs[t], a.ys[t]]);
      c.strokeStyle = TEAM[side];
      for (const [w, al] of [[58, 0.15], [30, 0.3], [9, 1]]) {
        c.lineWidth = w * s;
        c.globalAlpha = al;
        r.polyline(pts);
        c.stroke();
      }
    }
  });
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  rounds.forEach((pair, i) => {
    for (const side of [0, 1]) {
      const a = sims[i].actors.find((q) => q.live && q.side === side);
      if (!a) continue;
      const t = a.deadAt >= 0 ? a.deadAt : TICKS;
      r.voice({ x: a.xs[t], y: a.ys[t], side, look: [0, 0], mouth: a.deadAt >= 0 ? 1 : 0, echo: a.deadAt >= 0, label: String(i + 1) });
    }
  });
  g.drawImage(art, 70, 168);

  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.font = '400 128px "Dela Gothic One", sans-serif';
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = INK.blue;
  g.fillText('YANKI', 98, 151);
  g.fillStyle = INK.red;
  g.fillText('YANKI', 90, 143);
  g.globalCompositeOperation = 'source-over';

  const foe = 1 - viewer;
  g.font = '400 118px "Dela Gothic One", sans-serif';
  g.textAlign = 'right';
  g.fillStyle = INK.navy;
  g.fillText(`${score[viewer]}–${score[foe]}`, PW - 86, 145);
  const label = (text, x, align, color) => {
    g.textAlign = align;
    g.fillStyle = color;
    let size = 50;
    do { g.font = `700 ${size}px "Familjen Grotesk", sans-serif`; size -= 2; } while (g.measureText(text).width > 420 && size > 20);
    g.fillText(text, x, 1482);
  };
  label(names[viewer], 92, 'left', TEAM[viewer]);
  label(names[foe], PW - 92, 'right', TEAM[foe]);
  return canvas;
}
