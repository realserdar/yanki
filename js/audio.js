// Bütün sesler tarayıcıda üretilir. Müzik bir döngü istasyonu gibi: her tur bir katman ekler.
import { CIGLIK, KORO, NARA } from './config.js';

const BEAT = 60 / 96; // 8 vuruş = 5 saniye = bir tur
const hz = (n) => 440 * 2 ** ((n - 69) / 12);

export class Sound {
  constructor() {
    this.muted = localStorage.getItem('yanki:sessiz') === '1';
    this.loopBus = null;
  }

  /** Tarayıcı sesi ancak dokunuştan sonra açar. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const c = (this.ctx = new AC());
      this.out = c.createDynamicsCompressor();
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.out.connect(this.master).connect(c.destination);
      // Yankı hattı
      this.echo = c.createGain();
      const d = c.createDelay(1);
      d.delayTime.value = BEAT * 0.75;
      const fb = c.createGain();
      fb.gain.value = 0.42;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2400;
      this.echo.connect(d).connect(lp).connect(fb).connect(d);
      lp.connect(this.out);
      const n = (this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate));
      const a = n.getChannelData(0);
      for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggle() {
    this.muted = !this.muted;
    localStorage.setItem('yanki:sessiz', this.muted ? '1' : '0');
    this.unlock();
    this.master?.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.02);
    return this.muted;
  }

  get ready() { return this.ctx && this.ctx.state === 'running' && !this.muted; }

  tone({ f, to = f, at = 0, len = 0.15, vol = 0.2, type = 'triangle', bus = this.out, send = 0, attack = 0.004 }) {
    const c = this.ctx;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to !== f) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(bus);
    if (send) {
      const s = c.createGain();
      s.gain.value = send;
      g.connect(s).connect(this.echo);
    }
    o.start(t);
    o.stop(t + len + 0.02);
  }

  hiss({ at = 0, len = 0.1, vol = 0.2, f = 4000, q = 0.8, type = 'bandpass', bus = this.out, send = 0 }) {
    const c = this.ctx;
    const t = c.currentTime + at;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const b = c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(b).connect(g).connect(bus);
    if (send) {
      const e = c.createGain();
      e.gain.value = send;
      g.connect(e).connect(this.echo);
    }
    s.start(t, Math.random() * 0.5, len + 0.05);
  }

  /** İnsan sesine yakın kısa bir bağırış: iki formant süzgeci. */
  shout({ f, to, len, vol, a = 750, b = 1250, send = 0.5, at = 0 }) {
    const c = this.ctx;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f, t);
    o.frequency.linearRampToValueAtTime(f * 1.12, t + len * 0.25);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    for (const [fr, q, v] of [[a, 6, 1], [b, 8, 0.7], [2700, 9, 0.25]]) {
      const p = c.createBiquadFilter();
      p.type = 'bandpass';
      p.frequency.value = fr;
      p.Q.value = q;
      const m = c.createGain();
      m.gain.value = v * 2.2;
      o.connect(p).connect(m).connect(g);
    }
    g.connect(this.out);
    const e = c.createGain();
    e.gain.value = send;
    g.connect(e).connect(this.echo);
    o.start(t);
    o.stop(t + len + 0.05);
  }

  tick(n = 0) { if (this.ready) this.tone({ f: 520 + n * 38, len: 0.05, vol: 0.07, type: 'sine' }); }
  tap() { if (this.ready) this.tone({ f: 330, to: 250, len: 0.07, vol: 0.16, type: 'square' }); }
  pick() { if (this.ready) { this.tone({ f: 440, len: 0.08, vol: 0.13 }); this.tone({ f: 660, at: 0.06, len: 0.12, vol: 0.13, send: 0.4 }); } }
  go() { if (this.ready) [57, 64, 69].forEach((n, i) => this.tone({ f: hz(n), at: i * 0.07, len: 0.22, vol: 0.16, send: 0.5 })); }

  fire(k, side, echo) {
    if (!this.ready) return;
    const m = side === 0 ? 1.25 : 0.86;
    const vol = echo ? 0.1 : 0.28;
    const send = echo ? 0.9 : 0.45;
    if (k === CIGLIK) this.shout({ f: 420 * m, to: 300 * m, len: 0.28, vol, a: 900, b: 1500, send });
    if (k === KORO) [1, 1.26, 1.5].forEach((r, i) => this.shout({ f: 260 * m * r, to: 215 * m * r, len: 0.34, vol: vol * 0.6, a: 600, b: 1050, send, at: i * 0.012 }));
    if (k === NARA) {
      this.shout({ f: 170 * m, to: 82 * m, len: 0.55, vol: vol * 1.35, a: 620, b: 980, send });
      this.tone({ f: 120, to: 38, len: 0.4, vol: vol * 1.2, type: 'sine' });
    }
  }

  bounce() { if (this.ready) this.tone({ f: 880, to: 640, len: 0.07, vol: 0.07, send: 0.3 }); }

  hit(live) {
    if (!this.ready) return;
    this.hiss({ len: live ? 0.4 : 0.16, vol: live ? 0.5 : 0.18, f: live ? 900 : 1800, send: 0.4 });
    this.tone({ f: live ? 190 : 260, to: 45, len: live ? 0.5 : 0.18, vol: live ? 0.55 : 0.2, type: 'sine' });
    if (live) this.stopLoop(0.05);
  }

  end(good) {
    if (!this.ready) return;
    const notes = good > 0 ? [57, 60, 64, 69, 72] : good < 0 ? [60, 57, 53, 48] : [57, 57];
    notes.forEach((n, i) => this.tone({ f: hz(n), at: i * 0.11, len: 0.4, vol: 0.18, send: 0.6, type: good > 0 ? 'triangle' : 'sine' }));
  }

  // ---- döngü ----
  stopLoop(fade = 0.12) {
    clearTimeout(this.loopTimer);
    if (!this.loopBus) return;
    const b = this.loopBus;
    b.gain.setTargetAtTime(0, this.ctx.currentTime, fade);
    setTimeout(() => b.disconnect(), fade * 6000 + 200);
    this.loopBus = null;
  }

  /** layers: kaç tur birikti. soft: planlarken boğuk ve kısık çalar. */
  loop(layers, { soft = false } = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.stopLoop(0.05);
    const c = this.ctx;
    const bus = (this.loopBus = c.createGain());
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = soft ? 420 : 9000;
    bus.gain.value = soft ? 0.34 : 0.62;
    bus.connect(lp).connect(this.out);
    const once = () => {
      if (this.loopBus !== bus) return;
      this.bar(layers, bus);
      if (soft) this.loopTimer = setTimeout(once, BEAT * 8000);
    };
    once();
  }

  bar(layers, bus) {
    const T = (b) => b * BEAT + 0.02;
    for (const b of [0, 2, 4, 6, 7.5]) this.tone({ f: 130, to: 42, at: T(b), len: 0.26, vol: 0.5, type: 'sine', bus });
    if (layers > 1) for (let b = 0.5; b < 8; b++) this.hiss({ at: T(b), len: 0.05, vol: 0.16, f: 8000, type: 'highpass', bus });
    if (layers > 2) [[0, 33], [1.5, 33], [2, 36], [3.5, 33], [4, 40], [5.5, 38], [6, 36], [7, 31]].forEach(([b, n]) => this.tone({ f: hz(n), at: T(b), len: 0.34, vol: 0.34, bus }));
    if (layers > 3) [[1, 57], [1, 60], [1, 64], [5, 55], [5, 60], [5, 64]].forEach(([b, n]) => this.tone({ f: hz(n), at: T(b), len: 0.3, vol: 0.09, type: 'square', bus, send: 0.35 }));
    if (layers > 4) [69, 72, 76, 79, 76, 72, 74, 69].forEach((n, i) => this.tone({ f: hz(n), at: T(i + 0.25), len: 0.16, vol: 0.12, bus, send: 0.4 }));
    if (layers > 5) for (const b of [2, 6]) this.hiss({ at: T(b), len: 0.14, vol: 0.3, f: 1700, bus });
  }
}
