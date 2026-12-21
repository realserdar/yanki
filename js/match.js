// Bir maçın akışı: planla, oynat, puanla, tekrarla.
import { WIN_SCORE, MAX_ROUNDS, AMMO, PLAN_SECONDS, TICKS, CX, CY, SHOTS } from './config.js';
import { MAPS } from './maps.js';
import { simulate, ammoLeft } from './sim.js';
import { think } from './bot.js';

const STOP = Symbol('dur');
const smooth = (a, b, v) => {
  const u = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const sec = (ticks) => (ticks / 60).toFixed(1).replace('.', ',');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export class Match {
  /**
   * mode: 'bot' | 'local' | 'online'
   * side: bu cihazdaki oyuncunun tarafı (aynı telefonda modunda sıra kimdeyse o)
   */
  constructor({ mode, side = 0, level, names, mapId, room, ui, renderer, planner, sound, history = [], committed = false }) {
    Object.assign(this, { mode, side, level, names, room, ui, renderer, planner, sound, committed });
    this.map = MAPS[mapId];
    this.rounds = [];
    this.sims = [];
    this.score = [0, 0];
    this.halt = new Promise((_, no) => { this.abort = () => no(STOP); });
    this.halt.catch(() => {});
    for (const pair of history) this.push(pair);
  }

  stop() {
    this.abort();
    this.planner.stop();
    this.sound.stopLoop();
    this.ui.scene = null;
  }

  guard(p) { return Promise.race([p, this.halt]); }

  push(pair) {
    this.rounds.push(pair);
    const sim = simulate(this.map, this.rounds);
    this.sims.push(sim);
    if (sim.result.winner >= 0) this.score[sim.result.winner]++;
    return sim;
  }

  get over() { return Math.max(...this.score) >= WIN_SCORE || this.rounds.length >= MAX_ROUNDS; }

  hud(side = this.side, fresh = -1) {
    this.ui.hud({ names: this.names, score: this.score, side, round: this.rounds.length, fresh });
  }

  async run() {
    try {
      this.renderer.flip = this.side === 1;
      while (!this.over) {
        const round = this.rounds.length;
        this.hud();
        const pair = await this.plans(round);
        const before = [...this.score];
        const sim = simulate(this.map, [...this.rounds, pair]);
        await this.playback(sim, round);
        this.push(pair);
        const w = this.score.findIndex((s, i) => s > before[i]);
        this.ui.hud({ names: this.names, score: this.score, side: this.side, round, fresh: w });
        await this.verdict(sim);
      }
      this.ui.scene = null;
      return { rounds: this.rounds, sims: this.sims, score: this.score, map: this.map, names: this.names };
    } catch (e) {
      if (e === STOP) return null;
      throw e;
    }
  }

  // ---- planlama ----
  async plans(round) {
    if (this.mode === 'local') {
      const a = await this.ask(0, round, true);
      const b = await this.ask(1, round, true);
      this.side = 0;
      this.renderer.flip = false;
      this.hud();
      await this.guard(this.ui.handoff({ title: 'İki plan da hazır', note: 'Telefonu ortaya koyun, birlikte izleyin.', ok: 'Oynat', side: 0 }));
      return [a, b];
    }
    if (this.mode === 'bot') {
      const foe = think(this.map, this.rounds, 1, this.level);
      const mine = await this.ask(0, round);
      this.ui.wait('Bot planını bitiriyor');
      return [mine, await this.guard(foe)];
    }
    if (!this.committed) {
      const mine = await this.ask(this.side, round);
      await this.room.play(round, mine);
    } else {
      // Sayfa yenilenmiş, plan zaten gönderilmiş.
      this.planner.start({ map: this.map, rounds: this.rounds, side: this.side, ammo: [0, 0, 0] });
      this.ui.scene = (dt, clock) => this.planner.frame(dt, clock);
      this.committed = false;
    }
    this.planner.lock();
    this.ui.wait(`${this.names[1 - this.side]} düşünüyor`);
    const pair = await this.guard(this.room.both(round, this.rounds));
    this.planner.stop();
    return pair;
  }

  async ask(side, round, hand = false) {
    this.side = side;
    this.renderer.flip = side === 1;
    this.hud(side);
    if (hand) {
      this.ui.scene = null;
      this.renderer.clear();
      await this.guard(this.ui.handoff({
        title: `Sıra ${side === 0 ? 'Kırmızıda' : 'Mavide'}`,
        note: `Telefonu ${this.names[side]} alsın. ${this.names[1 - side]} bakmasın.`,
        ok: 'Bende, başla', side,
      }));
    }
    const ammo = ammoLeft(this.rounds, side, AMMO);
    this.renderer.cam = { x: CX, y: CY, zoom: 1 };
    this.planner.start({ map: this.map, rounds: this.rounds, side, ammo });
    this.ui.scene = (dt, clock) => this.planner.frame(dt, clock);
    this.ui.planning(ammo);
    this.sound.loop(round + 1, { soft: true });

    const point = this.score[0] === WIN_SCORE - 1 || this.score[1] === WIN_SCORE - 1;
    const sub = round === 0 ? this.map.name
      : point ? 'Maç sayısı'
        : round === 1 ? 'Önceki halin artık yankın'
          : `Sahada ${round * 2} yankı var`;
    this.sound.turn();
    this.ui.banner(`Tur ${round + 1}`, sub, { ms: 1300 });

    const until = this.mode === 'online' ? Date.now() + PLAN_SECONDS * 1000 : 0;
    const plan = await this.guard(new Promise((ok) => this.ui.onReady(() => ok(this.planner.plan), until)));
    this.ui.offReady();
    this.sound.go();
    this.sound.stopLoop();
    if (this.mode !== 'online') this.planner.stop();
    return plan;
  }

  // ---- oynatma ----
  playback(sim, round) {
    const { renderer: r, sound } = this;
    const viewer = this.side;
    const kill = sim.result.reason === 'hit' || sim.result.reason === 'both' ? sim.result.t : Infinity;
    const spot = sim.events.find((e) => e.type === 'hit' && e.live);
    let t = -24; // kısa bir nefes
    let next = 0;
    this.ui.playing();
    let begun = false;
    return this.guard(new Promise((done) => {
      this.ui.scene = (dt, clock) => {
        if (!begun && t >= 0) { begun = true; sound.loop(round + 1); }
        const slow = !calm.matches && t > kill - 12 && t < kill + 9;
        t += dt * 60 * (slow ? 0.24 : 1);
        while (next < sim.events.length && sim.events[next].t <= t) this.effect(sim.events[next++]);

        let cam = { x: CX, y: CY, zoom: 1 };
        if (spot && !calm.matches) {
          const u = smooth(kill - 34, kill - 2, t) * (1 - smooth(kill + 26, kill + 44, t));
          cam = { x: CX + (spot.x - CX) * 0.62 * u, y: CY + (spot.y - CY) * 0.62 * u, zoom: 1 + 0.34 * u };
          const a = t - kill;
          if (a >= 0 && a < 16) {
            const k = (1 - a / 16) * 13;
            cam.dx = Math.sin(clock * 0.09) * k;
            cam.dy = Math.cos(clock * 0.13) * k;
          }
        }
        r.framed(cam, () => {
          r.drawFloor(this.map);
          r.world(sim, Math.max(0, t), { viewer, path: false });
        });
        this.ui.progress(Math.max(0, Math.min(t, TICKS)) / TICKS);
        if (t >= sim.end + 6) {
          r.cam = { x: CX, y: CY, zoom: 1 };
          this.ui.scene = () => {
            r.clear();
            r.drawFloor(this.map);
            r.world(sim, sim.end, { viewer, path: false });
          };
          sound.stopLoop(0.3);
          done();
        }
      };
    }));
  }

  effect(e) {
    const s = this.sound;
    if (e.type === 'fire') s.fire(e.k, e.side, !e.live);
    else if (e.type === 'bounce') s.bounce();
    else if (e.type === 'hit') {
      s.hit(e.live, e.side);
      if (e.live) navigator.vibrate?.([35, 30, 90]);
    }
  }

  async verdict(sim) {
    const { winner, reason } = sim.result;
    const me = this.side;
    const local = this.mode === 'local';
    const won = winner === me;
    const name = ['Kırmızı', 'Mavi'][winner];
    const hit = sim.events.find((e) => e.type === 'hit' && e.live);
    let title;
    let sub;
    if (reason === 'both') [title, sub] = ['İkiniz de düştünüz', 'Bu tur puan yok'];
    else if (reason === 'equal') [title, sub] = ['Berabere', 'Bu tur puan yok'];
    else if (reason === 'hit') {
      title = local ? `${name} vurdu` : won ? 'Vurdun!' : 'Vuruldun';
      const old = hit.from < this.rounds.length - 1;
      sub = old ? `${hit.from + 1}. turun yankısı, ${SHOTS[hit.k].name}` : `${SHOTS[hit.k].name} ile, ${sec(sim.result.t)}. saniyede`;
    } else {
      title = local ? `Orta ${winner ? 'mavinin' : 'kırmızının'}` : won ? 'Orta senin' : 'Orta rakibin';
      const [a, b] = local ? [0, 1] : [me, 1 - me];
      sub = reason === 'zone' ? `Ortada kalma: ${sec(sim.zone[a])} sn ve ${sec(sim.zone[b])} sn` : 'Tur biterken ortaya daha yakındı';
      if (reason === 'near' && won && !local) sub = 'Tur biterken ortaya daha yakındın';
    }
    this.sound.end(winner < 0 ? 0 : local || won ? 1 : -1);
    await this.guard(this.ui.banner(title, sub, { ms: 2300, good: winner >= 0 && (local || won) }));
  }
}
