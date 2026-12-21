// Planlama ekranı: rota çizme, nişan alma ve zaman çubuğu.
import { W, H, R, CX, TICKS, SPEED, MAX_PATH, NARA } from './config.js';
import { spawnOf, walkToward, simplify, pathLength, trackOf, simulate, emptyPlan } from './sim.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Planner {
  constructor({ renderer, timeline, onChange, sound }) {
    this.r = renderer;
    this.bar = timeline;
    this.onChange = onChange;
    this.sound = sound;
    this.active = false;
    const c = renderer.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, (e) => this.up(e));
    timeline.addEventListener('pointerdown', (e) => this.barDown(e));
    timeline.addEventListener('pointermove', (e) => this.barMove(e));
    for (const t of ['pointerup', 'pointercancel']) timeline.addEventListener(t, () => { this.barDrag = null; });
    timeline.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -6, ArrowRight: 6 }[e.key];
      if (!d || !this.editable) return;
      e.preventDefault();
      this.playing = false;
      this.setTau(this.tau + d);
      this.changed();
    });
  }

  start({ map, rounds, side, ammo }) {
    Object.assign(this, { map, rounds, side, ammo, round: rounds.length });
    this.from = spawnOf(side, this.round);
    this.raw = [];
    this.plan = emptyPlan();
    this.tool = 'rota';
    this.tau = 0;
    this.playing = rounds.length > 0; // önce yankıların ne yapacağını göster
    this.drag = null;
    this.barDrag = null;
    this.active = true;
    this.locked = false;
    this.rebuild();
    this.changed();
  }

  stop() {
    this.active = false;
    this.drag = null;
    this.barDrag = null;
  }

  /** Plan gönderildi: çizim sürer ama dokunuş kabul edilmez. */
  lock() {
    this.locked = true;
    this.playing = true;
    this.drag = null;
    this.barDrag = null;
  }

  get editable() { return this.active && !this.locked; }

  get head() {
    const l = this.raw.at(-1);
    return l ? { x: l[0], y: l[1] } : this.from;
  }

  rebuild() {
    this.plan = { p: simplify(this.from, this.raw), s: this.plan.s };
    this.track = trackOf(this.map, this.plan, this.side, this.round);
    const pair = this.side === 0 ? [this.plan, null] : [null, this.plan];
    this.preview = simulate(this.map, [...this.rounds, pair]);
    const me = this.preview.actors.find((a) => a.live);
    this.danger = me.deadAt;
  }

  changed() { this.onChange?.(this); }

  setTau(t) { this.tau = clamp(t, 0, TICKS); }

  shotPos() {
    const s = this.plan.s;
    return s ? { x: this.track.xs[s.t], y: this.track.ys[s.t] } : null;
  }

  setTool(tool) {
    if (!this.editable) return;
    this.playing = false;
    if (tool === 'rota') {
      this.tool = 'rota';
      this.setTau(this.track.arrive);
    } else if (this.tool === tool) {
      // Seçili sese tekrar basmak atışı kaldırır.
      this.plan.s = null;
      this.tool = 'rota';
    } else {
      if (this.ammo[tool] <= 0) return;
      const old = this.plan.s;
      const t = old ? old.t : clamp(Math.round((this.track.arrive || 60) * 0.55), 0, TICKS - 1);
      let dir = old && (old.x || old.y) ? { x: old.x, y: old.y } : null;
      if (!dir) {
        const dx = CX - this.track.xs[t];
        const dy = (this.side === 0 ? 100 : H - 100) - this.track.ys[t];
        const d = Math.hypot(dx, dy) || 1;
        dir = { x: Math.round((dx / d) * 1000), y: Math.round((dy / d) * 1000) };
      }
      this.plan.s = { k: tool, t, ...dir };
      this.tool = tool;
      this.setTau(t);
    }
    this.rebuild();
    this.changed();
  }

  clear() {
    this.raw = [];
    this.plan = emptyPlan();
    this.tool = 'rota';
    this.playing = false;
    this.setTau(0);
    this.rebuild();
    this.changed();
  }

  nearestTick(p) {
    let best = Infinity;
    let at = 0;
    for (let t = 0; t <= this.track.arrive; t += 2) {
      const d = Math.hypot(this.track.xs[t] - p.x, this.track.ys[t] - p.y);
      if (d < best) { best = d; at = t; }
    }
    return { t: Math.min(at, TICKS - 1), d: best };
  }

  cutAt(t) {
    let left = t * SPEED;
    let { x, y } = this.from;
    const out = [];
    for (const q of this.raw) {
      left -= Math.hypot(q[0] - x, q[1] - y);
      if (left < 0) break;
      out.push(q);
      [x, y] = q;
    }
    this.raw = out;
  }

  down(e) {
    if (!this.editable || this.drag) return;
    e.preventDefault();
    this.r.canvas.setPointerCapture?.(e.pointerId);
    this.playing = false;
    const p = this.r.toArena(e.clientX, e.clientY);
    const grab = Math.max(70, 30 * this.r.unitsPerCssPx());
    const near = this.nearestTick(p);
    this.drag = { id: e.pointerId, start: p, moved: false };
    if (this.tool === 'rota') {
      // Yolun üstüne dokununca oradan yeniden çizilir, başka yere dokununca uçtan devam eder.
      const headD = Math.hypot(this.head.x - p.x, this.head.y - p.y);
      if (near.d < grab && headD > grab) this.cutAt(near.t);
      this.extend(p);
    } else {
      if (this.plan.s.k === NARA || near.d < grab) {
        this.plan.s = { ...this.plan.s, t: near.t };
        this.drag.origin = true;
      } else {
        this.aim(p);
      }
      this.setTau(this.plan.s.t);
      this.rebuild();
      this.changed();
    }
    this.sound?.tick();
  }

  move(e) {
    if (!this.editable || !this.drag || this.drag.id !== e.pointerId) return;
    const p = this.r.toArena(e.clientX, e.clientY);
    if (Math.hypot(p.x - this.drag.start.x, p.y - this.drag.start.y) > 22) this.drag.moved = true;
    if (this.tool === 'rota') return this.extend(p);
    if (this.plan.s.k === NARA) {
      this.plan.s = { ...this.plan.s, t: this.nearestTick(p).t };
    } else if (!this.drag.origin || this.drag.moved) {
      this.aim(p);
    }
    this.setTau(this.plan.s.t);
    this.rebuild();
    this.changed();
  }

  up(e) {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    this.drag = null;
    this.changed();
  }

  extend(p) {
    const to = { x: clamp(p.x, R, W - R), y: clamp(p.y, R, H - R) };
    const used = pathLength(this.from, this.raw);
    const add = walkToward(this.map, this.head, to, MAX_PATH - used);
    if (add.length) {
      this.raw.push(...add);
      const n = Math.floor((used + add.length * 6) / 110);
      if (n !== Math.floor(used / 110)) this.sound?.tick(n);
    }
    this.rebuild();
    // Zaman parmakla birlikte akar: çizerken yankılar da o ana gelir.
    this.setTau(this.track.arrive);
    this.changed();
  }

  aim(p) {
    const o = this.shotPos();
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    const d = Math.hypot(dx, dy);
    if (d < 24) return;
    this.plan.s = { ...this.plan.s, x: Math.round((dx / d) * 1000), y: Math.round((dy / d) * 1000) };
  }

  // ---- zaman çubuğu ----
  barTick(e) {
    const b = this.bar.getBoundingClientRect();
    return clamp(((e.clientX - b.left) / b.width) * TICKS, 0, TICKS);
  }

  barDown(e) {
    if (!this.editable) return;
    e.preventDefault();
    this.bar.setPointerCapture?.(e.pointerId);
    this.playing = false;
    const t = this.barTick(e);
    const px = this.bar.clientWidth / TICKS;
    this.barDrag = this.plan.s && Math.abs(this.plan.s.t - t) * px < 20 ? 'shot' : 'scrub';
    this.barMove(e);
  }

  barMove(e) {
    if (!this.editable || !this.barDrag) return;
    const t = this.barTick(e);
    if (this.barDrag === 'shot') {
      this.plan.s = { ...this.plan.s, t: Math.min(TICKS - 1, Math.round(t)) };
      this.rebuild();
    }
    this.setTau(t);
    this.changed();
  }

  frame(dt, clock) {
    if (!this.active) return;
    if (this.playing) {
      this.tau += dt * 60;
      if (this.tau > TICKS + 20) this.tau = 0;
    }
    const r = this.r;
    const used = pathLength(this.from, this.raw);
    const info = {
      plan: this.plan, side: this.side, round: this.round, map: this.map, track: this.track,
      shotPos: this.shotPos(), danger: this.danger, clock,
      drawing: this.drag && this.tool === 'rota', leftU: clamp(1 - used / MAX_PATH, 0, 1),
    };
    r.clear();
    r.drawFloor(this.map);
    r.planUnder(info);
    // Rakibin yeni hali nereden başlayacak: boş bir silüet
    const foe = spawnOf(1 - this.side, this.round);
    r.voice({ x: foe.x, y: foe.y, side: 1 - this.side, look: [0, this.side === 0 ? 0.6 : -0.6], echo: false, label: '?', alpha: this.tau < 30 ? 1 : 0.35 });
    r.world(this.preview, Math.min(this.tau, TICKS), { viewer: this.side });
    r.planOver(info);
  }

  /** Arayüz için kısa yönlendirme. */
  hint() {
    if (this.danger >= 0) return { text: `Bu planda ${(this.danger / 60).toFixed(1).replace('.', ',')}. saniyede bilinen bir sese çarpıyorsun`, warn: true };
    if (!this.raw.length) return { text: this.round ? 'Yankıları izle, sonra rotanı çiz' : 'Karakterinden başla, parmağınla rotanı çiz' };
    if (!this.plan.s) return { text: 'Şimdi bir ses seç' };
    if (this.plan.s.k === NARA) return { text: 'Rotanda nerede patlayacağını kaydır' };
    return { text: 'Rotana dokunup sürükle ya da hedefe dokun' };
  }
}
