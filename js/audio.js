// Efektler ses/ klasöründeki kayıtlardan, müzik tarayıcıda üretilir.
// Müzik bir döngü istasyonu gibi: her tur bir katman ekler.
import { CIGLIK, KORO, NARA } from './config.js';

const BEAT = 60 / 96; // 8 vuruş = 5 saniye = bir tur
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
const WHO = ['kirmizi', 'mavi'];
const CLIPS = [
  'kirmizi-ciglik', 'mavi-ciglik', 'koro-1', 'koro-2', 'koro-3', 'nara',
  'kirmizi-ah-1', 'kirmizi-ah-2', 'kirmizi-ah-3', 'mavi-ah-1', 'mavi-ah-2', 'mavi-ah-3',
  'kirmizi-gul', 'mavi-gul', 'yumruk', 'darbe', 'sek',
  'dokun', 'sec', 'hazir', 'hata', 'balon', 'tik', 'gecis', 'geldi',
  'tur-iyi', 'tur-kotu', 'tur-esit', 'mac-iyi', 'mac-kotu', 'mac-esit',
];
const LEVEL = 0.9;

export class Sound {
  constructor() {
    try { this.muted = localStorage.getItem('yanki:sessiz') === '1'; } catch { this.muted = false; }
    this.loopBus = null;
    this.clips = {};
    this.grace = 0;
  }

  /** Kayıtlar dokunuş beklemeden iner ve çözülür, ilk dokunuşta hazır olurlar. */
  load() {
    const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OC) return Promise.resolve();
    const dec = new OC(1, 1, 44100);
    return Promise.all(CLIPS.map(async (name) => {
      try {
        const res = await fetch(`ses/${name}.mp3`);
        if (!res.ok) return;
        const buffer = await dec.decodeAudioData(await res.arrayBuffer());
        // MP3 başa birkaç ms sessizlik ekler: sesin gerçekten başladığı yeri bul.
        const a = buffer.getChannelData(0);
        let i = 0;
        while (i < a.length && Math.abs(a[i]) < 0.012) i++;
        this.clips[name] = { buffer, from: Math.max(0, i / buffer.sampleRate - 0.002) };
      } catch { /* bu ses eksik kalır, oyun sürer */ }
    }));
  }

  /** Dokunuş bittiğinde çağrılır: iPhone sesi ancak o an açar, kilit ekranından dönünce de yeniden ister. */
  unlock() {
    this.session();
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const c = (this.ctx = new AC());
      this.out = c.createDynamicsCompressor();
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : LEVEL;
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
    if (this.ctx.state !== 'running') {
      this.grace = performance.now() + 400; // açılırken istenen sesler kaybolmasın
      this.ctx.resume().catch(() => { /* sonraki dokunuşta yeniden denenir */ });
    }
  }

  /** iPhone'un yan tuşu sessizdeyken de çalsın. Oyunun kendi ses düğmesi kapalıysa başka uygulamaya karışmaz. */
  session() {
    try { if (navigator.audioSession) navigator.audioSession.type = this.muted ? 'ambient' : 'playback'; } catch { /* desteklenmiyor */ }
  }

  /** Sayfa arkadayken müzik çalmasın. */
  background(hidden) {
    if (!this.ctx) return;
    (hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => { /* dokunuşta açılır */ });
  }

  toggle() {
    this.muted = !this.muted;
    try { localStorage.setItem('yanki:sessiz', this.muted ? '1' : '0'); } catch { /* gizli sekme */ }
    this.unlock();
    this.master?.gain.setTargetAtTime(this.muted ? 0 : LEVEL, this.ctx.currentTime, 0.02);
    return this.muted;
  }

  get awake() { return Boolean(this.ctx) && (this.ctx.state === 'running' || performance.now() < this.grace); }
  get ready() { return this.awake && !this.muted; }

  /** Bir kaydı çalar. rate: hız ve incelik, send: yankı, cut: boğukluk (Hz). */
  play(name, { vol = 1, rate = 1, at = 0, send = 0, cut = 0 } = {}) {
    const clip = this.clips[name];
    if (!clip || !this.ready) return;
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = clip.buffer;
    s.playbackRate.value = rate;
    let from = s;
    if (cut) {
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = cut;
      from = s.connect(lp);
    }
    const g = c.createGain();
    g.gain.value = vol;
    from.connect(g).connect(this.out);
    if (send) {
      const e = c.createGain();
      e.gain.value = send;
      g.connect(e).connect(this.echo);
    }
    s.start(c.currentTime + at, clip.from);
  }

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

  hiss({ at = 0, len = 0.1, vol = 0.2, f = 4000, q = 0.8, type = 'bandpass', bus = this.out }) {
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
    s.start(t, Math.random() * 0.5, len + 0.05);
  }

  // ---- arayüz ----
  tick(n = 0) { if (this.ready) this.tone({ f: 520 + n * 38, len: 0.05, vol: 0.12, type: 'sine' }); } // rota çizerken incelir
  tap() { this.play('dokun', { vol: 0.5 }); }
  pick() { this.play('sec', { vol: 0.4 }); }
  go() { this.play('hazir', { vol: 0.5 }); }
  error() { this.play('hata', { vol: 0.5 }); }
  count() { this.play('tik', { vol: 0.9 }); }
  turn() { this.play('gecis', { vol: 0.45, rate: 0.8 }); }
  joined() { this.play('geldi', { vol: 0.5 }); }

  /** Laf atma: balon sesi, üstüne atan karakterin gülüşü ya da ahı. */
  quip(i, side) {
    this.play('balon', { vol: 0.4 });
    if (i === 1 || i === 2) this.play(`${WHO[side]}-gul`, { at: 0.08, vol: 0.7, send: 0.15 });
    if (i === 3) this.play(`${WHO[side]}-ah-1`, { at: 0.08, vol: 0.5, send: 0.15 });
  }

  // ---- saha ----
  /** Yankıların sesi daha kısık, boğuk ve uzaktan gelir. */
  fire(k, side, echo) {
    const vol = echo ? 0.3 : 0.85;
    const send = echo ? 0.8 : 0.3;
    const cut = echo ? 1500 : 0;
    const rate = echo ? 0.94 : 1;
    if (k === CIGLIK) this.play(`${WHO[side]}-ciglik`, { vol, send, cut, rate });
    if (k === KORO) ['koro-1', 'koro-2', 'koro-3'].forEach((n, i) => this.play(n, { vol: vol * 0.62, send, cut, rate: rate * (side === 0 ? 1.1 : 0.8), at: i * 0.03 }));
    if (k === NARA) {
      this.play('nara', { vol: vol * 1.9, send: send / 2, cut, rate: rate * (side === 0 ? 1.32 : 1.08) });
      if (this.ready) this.tone({ f: 120, to: 38, len: 0.5, vol: vol * 0.5, type: 'sine' });
    }
  }

  bounce() { this.play('sek', { vol: 0.28, rate: 0.95 + Math.random() * 0.25 }); }

  hit(live, side) {
    if (!live) { this.play('darbe', { vol: 0.35, cut: 2500 }); return; }
    this.play('yumruk', { vol: 1, send: 0.2 });
    if (this.ready) this.tone({ f: 190, to: 45, len: 0.5, vol: 0.4, type: 'sine' });
    this.play(`${WHO[side]}-ah-${1 + Math.floor(Math.random() * 3)}`, { at: 0.09, vol: 0.9, send: 0.4 });
    this.stopLoop(0.05);
  }

  /** Tur sonu */
  end(good) { this.play(good > 0 ? 'tur-iyi' : good < 0 ? 'tur-kotu' : 'tur-esit', { vol: good > 0 ? 0.95 : 0.6 }); }
  /** Maç sonu */
  finale(good) { this.play(good > 0 ? 'mac-iyi' : good < 0 ? 'mac-kotu' : 'mac-esit', { vol: good ? 0.75 : 0.45 }); }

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
    if (!this.awake) return;
    this.stopLoop(0.05);
    const c = this.ctx;
    const bus = (this.loopBus = c.createGain());
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = soft ? 900 : 9000;
    bus.gain.value = soft ? 0.5 : 0.62;
    bus.connect(lp).connect(this.out);
    const once = () => {
      if (this.loopBus !== bus) return;
      if (this.awake) this.bar(layers, bus);
      if (soft) this.loopTimer = setTimeout(once, BEAT * 8000);
    };
    once();
  }

  bar(layers, bus) {
    const T = (b) => b * BEAT + 0.02;
    // Davul ve bas, telefon hoparlörünün duyurabildiği tonda (300 Hz çevresi ve üstü)
    for (const b of [0, 2, 4, 6, 7.5]) {
      this.tone({ f: 420, to: 90, at: T(b), len: 0.2, vol: 0.5, type: 'triangle', bus });
      this.hiss({ at: T(b), len: 0.03, vol: 0.25, f: 1200, bus });
    }
    if (layers > 1) for (let b = 0.5; b < 8; b++) this.hiss({ at: T(b), len: 0.05, vol: 0.16, f: 8000, type: 'highpass', bus });
    if (layers > 2) [[0, 33], [1.5, 33], [2, 36], [3.5, 33], [4, 40], [5.5, 38], [6, 36], [7, 31]].forEach(([b, n]) => this.tone({ f: hz(n + 12), at: T(b), len: 0.34, vol: 0.34, bus }));
    if (layers > 3) [[1, 57], [1, 60], [1, 64], [5, 55], [5, 60], [5, 64]].forEach(([b, n]) => this.tone({ f: hz(n), at: T(b), len: 0.3, vol: 0.09, type: 'square', bus, send: 0.35 }));
    if (layers > 4) [69, 72, 76, 79, 76, 72, 74, 69].forEach((n, i) => this.tone({ f: hz(n), at: T(i + 0.25), len: 0.16, vol: 0.12, bus, send: 0.4 }));
    if (layers > 5) for (const b of [2, 6]) this.hiss({ at: T(b), len: 0.14, vol: 0.3, f: 1700, bus });
  }
}
