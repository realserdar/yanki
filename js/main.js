import { TICKS, WIN_SCORE, CX, CY, AMMO, QUIPS } from './config.js';
import { MAPS, mapFor } from './maps.js';
import { simulate } from './sim.js';
import { makePlan, LEVELS } from './bot.js';
import { Renderer, drawPoster } from './render.js';
import { Planner } from './planner.js';
import { Sound } from './audio.js';
import { Match } from './match.js';
import { Room, randomText, cleanCode, isCode, savedRoom, forgetRoom, onlineSupported } from './net.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* gizli sekme */ } };
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

const sound = new Sound();
const renderer = new Renderer($('arena'), { fit: 'cover' });
let match = null;
let room = null;
let last = null; // son maç: afiş ve tekrar için
let lock = null;

// ---- ekranlar ------------------------------------------------------------
function show(screen) {
  app.dataset.screen = screen;
  renderer.fit = screen === 'home' ? 'cover' : 'contain';
  renderer.cam = { x: CX, y: CY, zoom: 1 };
  renderer.resize(true);
  if (screen !== 'match') { strip(''); $('banner').hidden = true; }
  keepAwake(screen === 'match' || screen === 'lobby');
}

async function keepAwake(on) {
  try {
    if (on && !lock) {
      lock = await navigator.wakeLock?.request('screen');
      lock?.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) await lock.release();
  } catch { /* desteklenmiyorsa ekran normal kapanır */ }
}

function strip(text) {
  $('strip').textContent = text;
  $('strip').hidden = !text;
}

// ---- maçın kullandığı arayüz ----------------------------------------------
let readyFn = null;
let deadline = 0;
let clockTimer = 0;
let bannerTimer = 0;

const ui = {
  scene: null,

  hud({ names, score, side, round, fresh }) {
    document.body.classList.toggle('taraf-0', side === 0);
    app.style.setProperty('--me', side === 0 ? 'var(--red)' : 'var(--blue)');
    app.style.setProperty('--foe', side === 0 ? 'var(--blue)' : 'var(--red)');
    $('round-no').textContent = `Tur ${round + 1}`;
    for (const [id, s] of [['who-me', side], ['who-foe', 1 - side]]) {
      const el = $(id);
      el.querySelector('b').textContent = names[s];
      const pips = el.querySelector('.pips');
      pips.className = `pips${s === 1 ? ' kare' : ''}`;
      pips.setAttribute('aria-label', `${score[s]} puan`);
      pips.replaceChildren(...Array.from({ length: WIN_SCORE }, (_, i) => {
        const d = document.createElement('i');
        if (i < score[s]) d.className = fresh === s && i === score[s] - 1 ? 'on yeni' : 'on';
        return d;
      }));
    }
  },

  planning(ammo) {
    app.dataset.phase = 'plan';
    document.querySelectorAll('.tool[data-tool]').forEach((b) => {
      const k = b.dataset.tool;
      if (k === 'rota') return;
      b.disabled = ammo[k] <= 0;
      b.setAttribute('aria-label', `${b.querySelector('span').textContent}, ${ammo[k]} hak kaldı`);
      b.querySelector('em').replaceChildren(...Array.from({ length: AMMO }, (_, i) => {
        const d = document.createElement('i');
        if (i < ammo[k]) d.className = 'var';
        return d;
      }));
    });
    planChanged(planner);
  },

  onReady(fn, until) {
    readyFn = fn;
    deadline = until;
    clearInterval(clockTimer);
    let said = 6;
    const draw = () => {
      if (!deadline) { $('clock').textContent = ''; $('clock').className = ''; return; }
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      $('clock').textContent = `${left} sn`;
      $('clock').className = left <= 10 ? 'az' : '';
      if (left < said && left > 0) { said = left; sound.count(); } // son 5 saniye
      if (left <= 0) readyFn?.();
    };
    draw();
    if (until) clockTimer = setInterval(draw, 250);
  },

  offReady() {
    readyFn = null;
    clearInterval(clockTimer);
    $('clock').textContent = '';
    $('clock').className = '';
  },

  wait(text) {
    app.dataset.phase = 'wait';
    $('wait-text').textContent = text;
    $('quips').hidden = !room;
    hint('');
  },

  playing() {
    app.dataset.phase = 'play';
    $('wait-text').textContent = room ? '' : 'Rakibi vur ya da ortada daha uzun kal';
    $('quips').hidden = !room;
    $('bar').querySelector('.bar-path').style.width = '0';
    hint('');
  },

  progress(u) {
    $('bar').querySelector('.bar-path').style.width = `${u * 100}%`;
    $('bar').querySelector('.bar-head').style.left = `${u * 100}%`;
  },

  banner(title, sub, { ms, good = false }) {
    const b = $('banner');
    clearTimeout(bannerTimer);
    b.hidden = true;
    void b.offsetWidth; // canlandırma baştan başlasın
    b.className = `banner${good ? ' iyi' : ''}`;
    b.querySelector('strong').textContent = title;
    b.querySelector('span').textContent = sub;
    b.hidden = false;
    b.style.pointerEvents = 'none';
    return new Promise((ok) => { bannerTimer = setTimeout(() => { b.hidden = true; ok(); }, ms); });
  },

  handoff({ title, note, ok, side }) {
    $('hand-title').textContent = title;
    $('hand-note').textContent = note;
    $('hand-ok').textContent = ok;
    $('hand-ok').className = `btn big ${side === 0 ? 'red' : 'blue'}`;
    const d = $('d-hand');
    d.oncancel = (e) => e.preventDefault();
    d.showModal();
    return new Promise((res) => { d.onclose = res; });
  },
};

function hint(text, warn = false) {
  $('hint').textContent = text;
  $('hint').classList.toggle('uyari', warn);
}

let lastHint = '';
function planChanged(p) {
  if (!p.active || p.locked) return;
  const h = p.hint();
  if (h.text !== lastHint) { hint(h.text, h.warn); lastHint = h.text; }
  else $('hint').textContent = h.text;
  document.querySelectorAll('.tool').forEach((b) => {
    const on = String(p.tool) === b.dataset.tool;
    b.setAttribute('aria-pressed', on);
    b.classList.toggle('cagir', !p.plan.s && p.raw.length > 20 && b.dataset.tool !== 'rota' && !b.disabled && !p.drag);
  });
  const r = $('ready');
  const bare = !p.plan.s;
  r.classList.toggle('sade', bare);
  r.textContent = bare ? 'Atışsız oyna' : 'Hazır';
  const shot = $('bar').querySelector('.bar-shot');
  shot.hidden = bare;
  if (!bare) shot.style.left = `${(p.plan.s.t / TICKS) * 100}%`;
  $('bar').querySelector('.bar-path').style.width = `${(p.track.arrive / TICKS) * 100}%`;
}

const planner = new Planner({ renderer, timeline: $('bar'), onChange: planChanged, sound });

// ---- çizim döngüsü ---------------------------------------------------------
let prev = performance.now();
let wasPlaying = null;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  if (app.dataset.screen === 'result') return;
  renderer.resize();
  if (!renderer.w) return;
  (ui.scene ?? (app.dataset.screen === 'match' ? null : idleScene))?.(dt, now);
  if (planner.active) {
    const u = Math.min(1, planner.tau / TICKS);
    const bar = $('bar');
    bar.querySelector('.bar-head').style.left = `${u * 100}%`;
    bar.setAttribute('aria-valuenow', (u * 5).toFixed(1));
    if (wasPlaying !== planner.playing) {
      wasPlaying = planner.playing;
      $('play').querySelector('use').setAttribute('href', wasPlaying ? '#i-dur' : '#i-oynat');
      $('play').setAttribute('aria-label', wasPlaying ? 'Önizlemeyi durdur' : 'Önizlemeyi oynat');
    }
  }
}

// ---- ana sayfa: kendi kendine oynayan maç; lobi: seslenen karakter -----------
const demo = { map: MAPS[4], rounds: [], sim: null, t: 0 };
function nextDemo() {
  if (demo.rounds.length >= 4) {
    demo.rounds = [];
    demo.map = MAPS[(MAPS.indexOf(demo.map) + 1) % MAPS.length];
  }
  // İlk andan itibaren yankılar görünsün.
  if (!demo.rounds.length) demo.rounds.push([makePlan(demo.map, [], 0), makePlan(demo.map, [], 1)]);
  demo.rounds.push([makePlan(demo.map, demo.rounds, 0), makePlan(demo.map, demo.rounds, 1)]);
  demo.sim = simulate(demo.map, demo.rounds);
  demo.t = 40; // karakterler görüş alanına girmiş olsun
}

function idleScene(dt, now) {
  renderer.flip = false;
  renderer.clear();
  if (app.dataset.screen === 'home') {
    if (!demo.sim || demo.t > demo.sim.end + 30) nextDemo();
    demo.t += dt * 60;
    renderer.drawFloor(demo.map);
    renderer.world(demo.sim, Math.min(demo.t, demo.sim.end), { labels: false, path: false });
    return;
  }
  const side = room?.role ?? 0;
  const t = (now / 1000 * 60) % 110;
  renderer.drawFloor(MAPS[0]);
  for (const k of [0, 14, 28]) renderer.pulse({ t: k, side, x: CX, y: CY }, t);
  renderer.voice({ x: CX, y: CY, side, look: [0, -0.5], mouth: t < 40 ? 1 - t / 40 : 0, pop: t < 14 ? 1 - t / 14 : 0 });
}

// ---- maç başlat, bitir ------------------------------------------------------
async function begin(opts) {
  match?.stop();
  show('match');
  ui.offReady();
  document.querySelectorAll('dialog[open]').forEach((d) => { d.onclose = null; d.close(); });
  const m = (match = new Match({ ui, renderer, planner, sound, ...opts }));
  const out = await m.run();
  if (!out || match !== m) return;
  match = null;
  last = { ...out, opts, viewer: opts.side ?? 0 };
  finish();
}

async function finish() {
  const { score, viewer, opts } = last;
  const a = score[viewer];
  const b = score[1 - viewer];
  const local = opts.mode === 'local';
  show('result');
  sound.finale(local ? Math.abs(a - b) : a - b);
  $('result-title').textContent = a === b ? 'Berabere' : local ? (a > b ? 'Kırmızı kazandı' : 'Mavi kazandı') : a > b ? 'Kazandın' : 'Kaybettin';
  $('result-note').textContent = room && room.status !== 'ready' ? 'Rakibin bağlantısı yok, bekleniyor' : 'Bu maçta çizilen bütün rotalar';
  $('again').disabled = Boolean(room?.stopped);
  $('again').textContent = 'Tekrar oyna';
  await document.fonts.ready;
  drawPoster($('poster'), last);
}

function goHome() {
  match?.stop();
  match = null;
  room?.close();
  room = null;
  ui.scene = null;
  ui.offReady();
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  show('home');
}

let mapTurn = Math.floor(Math.random() * MAPS.length);
const nextMap = () => (mapTurn = (mapTurn + 1) % MAPS.length);
const playBot = (level) => begin({ mode: 'bot', level, names: ['Sen', `Bot, ${LEVELS[level].name.toLocaleLowerCase('tr')}`], mapId: nextMap() });
const playLocal = () => begin({ mode: 'local', names: ['Kırmızı', 'Mavi'], mapId: nextMap() });

// ---- online -----------------------------------------------------------------
const roomLink = (code) => `${location.origin}${location.pathname}#${code}`;
const LOBBY = {
  connecting: ['Bağlanıyor', 'Odaya bağlanıyor'],
  waiting: ['Linki gönder, arkadaşın açınca maç başlar', 'Oda kuranı bekliyoruz. Sayfası açık olmalı.'],
  ready: ['Arkadaşın geldi', 'Oda bulundu'],
  lost: ['Arkadaşının bağlantısı koptu, bekliyoruz', 'Oda kuranın bağlantısı koptu, bekliyoruz'],
  full: ['', 'Bu oda dolu. Arkadaşından yeni bir link iste.'],
  version: ['Oyunun yeni sürümü var. İkiniz de sayfayı yenileyin.', 'Oyunun yeni sürümü var. İkiniz de sayfayı yenileyin.'],
};

/** Oda bitti: yalnızca nedenini ve çıkışı göster. */
function deadLobby(text) {
  show('lobby');
  $('lobby-host').hidden = true;
  $('lobby-status').textContent = text;
  $('lobby-leave').textContent = 'Ana sayfa';
}

function openRoom(code, role, saved = null) {
  room?.close(false);
  const name = saved?.name ?? playerName();
  history.replaceState(null, '', `#${code}`);
  const r = (room = new Room({
    code, role, name, saved,
    on: {
      status(s) {
        if (room !== r) return;
        $('lobby-status').textContent = LOBBY[s][role];
        if (s === 'full' || s === 'version') { match?.stop(); match = null; deadLobby(LOBBY[s][role]); return; }
        strip(s === 'connecting' ? 'Bağlantın koptu, yeniden bağlanıyor' : s === 'lost' ? `${r.peerName} çevrimdışı, bekliyoruz` : '');
        if (app.dataset.screen !== 'match') strip('');
        if (app.dataset.screen === 'result') $('result-note').textContent = s === 'ready' ? 'Rakibin burada' : 'Rakibin bağlantısı yok, bekleniyor';
      },
      start({ match: no, history: past, committed }) {
        if (room !== r) return;
        if (!past?.length) sound.joined();
        const names = role === 0 ? [name, r.peerName] : [r.peerName, name];
        begin({ mode: 'online', side: role, names, mapId: mapFor(code, no), room: r, history: past, committed });
        if (r.status === 'connecting') strip('Maça geri dönülüyor');
      },
      again() {
        if (room === r && app.dataset.screen === 'result') $('result-note').textContent = `${r.peerName} tekrar oynamak istiyor`;
      },
      quip(i) { if (room === r && QUIPS[i]) quip(i, false); },
      left() {
        if (room !== r) return;
        match?.stop();
        match = null;
        if (app.dataset.screen === 'result') {
          $('result-note').textContent = `${r.peerName} odadan ayrıldı`;
          $('again').disabled = true;
          return;
        }
        deadLobby(`${r.peerName} maçtan ayrıldı`);
      },
    },
  }));
  $('lobby-leave').textContent = 'Vazgeç';
  $('lobby-code').textContent = code;
  $('lobby-host').hidden = role === 1;
  show('lobby');
  r.open();
}

const NAMES = ['Gürses', 'Fısıltı', 'Çınlama', 'Uğultu', 'Tınlama', 'Haykırış', 'Mırıltı', 'Gümbürtü'];
function playerName() {
  const n = $('name').value.trim().slice(0, 14) || NAMES[Math.floor(Math.random() * NAMES.length)];
  store('yanki:ad', n);
  return n;
}

function onlineSheet(invite = '') {
  $('online-title').textContent = invite ? 'Düelloya çağrıldın' : 'Arkadaşınla oyna';
  $('online-note').textContent = invite ? `Oda ${invite}. Adını yaz, maça gir.` : 'Oda kur, linki gönder. Arkadaşın dokunduğu an maç başlar, bir şey indirmez.';
  $('create').hidden = Boolean(invite);
  $('join-box').querySelector('label').hidden = Boolean(invite);
  $('join-box').classList.toggle('davet', Boolean(invite));
  $('join').className = invite ? 'btn big red' : 'btn blue';
  $('join').textContent = invite ? 'Maça gir' : 'Katıl';
  $('code').value = invite;
  $('online-error').textContent = onlineSupported() ? '' : 'Online oyun için sayfa https ile açılmalı.';
  $('d-online').showModal();
}

let quipTimer = 0;
function quip(i, mine) {
  const q = $('quip');
  clearTimeout(quipTimer);
  q.hidden = true;
  void q.offsetWidth;
  const side = mine ? room.role : 1 - room.role;
  q.className = `quip${mine ? ' ben' : ''}${side === 0 ? ' kirmizi' : ''}`;
  q.textContent = QUIPS[i];
  q.hidden = false;
  sound.quip(i, side);
  quipTimer = setTimeout(() => { q.hidden = true; }, 1900);
}

// ---- paylaşma -----------------------------------------------------------------
async function copy(text, btn) {
  const old = btn.textContent;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = 'Kopyalandı';
  } catch {
    btn.textContent = text;
  }
  setTimeout(() => { btn.textContent = old; }, 2200);
}

async function sharePoster() {
  const blob = await new Promise((ok) => $('poster').toBlob(ok, 'image/png'));
  const file = new File([blob], 'yanki-afis.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---- düğmeler -------------------------------------------------------------------
const closed = (d) => new Promise((ok) => { d.returnValue = ''; d.addEventListener('close', () => ok(d.returnValue), { once: true }); });

async function firstTime() {
  if (read('yanki:ogrendi')) return;
  $('d-how').showModal();
  await closed($('d-how'));
  store('yanki:ogrendi', '1');
}

// iPhone sesi parmak değerken değil, kalkarken açtırır.
for (const t of ['touchend', 'pointerup', 'click', 'keydown']) addEventListener(t, () => sound.unlock(), { capture: true, passive: true });
document.addEventListener('click', (e) => { if (e.target.closest('button') && !e.target.closest('.tool, .ready, #quips')) sound.tap(); });

$('go-online').onclick = () => onlineSheet();
$('go-how').onclick = () => $('d-how').showModal();
$('go-local').onclick = async () => { await firstTime(); playLocal(); };
$('go-bot').onclick = async () => {
  $('d-bot').showModal();
  const level = await closed($('d-bot'));
  if (!LEVELS[level]) return;
  await firstTime();
  playBot(level);
};

$('create').onclick = async () => {
  if (!onlineSupported()) return;
  $('d-online').close();
  await firstTime();
  forgetRoom();
  openRoom(randomText(6), 0);
};
$('join').onclick = async () => {
  if (!onlineSupported()) return;
  const code = cleanCode($('code').value);
  if (!isCode(code)) { $('online-error').textContent = 'Kod 6 harf ve rakamdan oluşur, örneğin ABC234.'; sound.error(); return; }
  $('d-online').close();
  await firstTime();
  joinOrResume(code);
};
$('code').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('join').click(); } };
// Kod kutusuna davet linkinin tamamı da yapıştırılabilir.
$('code').onpaste = (e) => {
  const text = e.clipboardData?.getData('text') ?? '';
  if (!text.includes('#')) return;
  e.preventDefault();
  $('code').value = cleanCode(text.slice(text.lastIndexOf('#') + 1));
};
$('name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('create').hidden ? $('join').click() : $('name').blur(); } };

function joinOrResume(code) {
  const s = savedRoom();
  if (s && s.code === code) openRoom(code, s.role, s);
  else openRoom(code, 1);
}

$('share').onclick = async () => {
  const url = roomLink(room.code);
  if (navigator.share) {
    try { await navigator.share({ title: 'Yankı', text: 'Yankı oynayalım, seni düelloya çağırıyorum:', url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  copy(url, $('share'));
};
$('copy').onclick = () => copy(roomLink(room.code), $('copy'));
$('lobby-leave').onclick = goHome;

document.querySelectorAll('.tool').forEach((b) => {
  b.onclick = () => {
    const t = b.dataset.tool;
    sound.pick();
    planner.setTool(t === 'rota' ? 'rota' : Number(t));
  };
});
$('play').onclick = () => { if (planner.editable) { planner.playing = !planner.playing; if (planner.tau >= TICKS) planner.tau = 0; } };
$('ready').onclick = () => readyFn?.();
$('exit').onclick = async () => {
  $('d-exit').showModal();
  if ((await closed($('d-exit'))) === 'cik') goHome();
};
$('again').onclick = () => {
  if (!last) return;
  if (last.opts.mode === 'online') {
    $('again').disabled = true;
    $('again').textContent = 'Rakip bekleniyor';
    room.rematch();
  } else if (last.opts.mode === 'bot') playBot(last.opts.level);
  else playLocal();
};
$('home').onclick = goHome;
$('poster-share').onclick = sharePoster;

const soundButtons = document.querySelectorAll('[data-sound]');
const paintSound = () => soundButtons.forEach((b) => {
  b.setAttribute('aria-label', sound.muted ? 'Sesi aç' : 'Sesi kapat');
  b.querySelector('use').setAttribute('href', sound.muted ? '#i-sessiz' : '#i-ses');
});
soundButtons.forEach((b) => { b.onclick = () => { sound.toggle(); paintSound(); }; });
paintSound();

$('quips').replaceChildren(...QUIPS.map((t, i) => {
  const b = document.createElement('button');
  b.textContent = t;
  b.onclick = () => { room?.quip(i); quip(i, true); };
  return b;
}));

addEventListener('hashchange', () => {
  const code = cleanCode(location.hash.slice(1));
  if (isCode(code) && code !== room?.code) { goHome(); onlineSheet(code); }
});
document.addEventListener('visibilitychange', () => {
  sound.background(document.hidden);
  if (document.visibilityState === 'visible' && ['match', 'lobby'].includes(app.dataset.screen)) keepAwake(true);
});

// ---- açılış -------------------------------------------------------------------
$('name').value = read('yanki:ad') ?? '';
show('home');
requestAnimationFrame(frame);
sound.load();
{
  const code = cleanCode(location.hash.slice(1));
  if (isCode(code)) {
    const s = savedRoom();
    if (s && s.code === code && onlineSupported()) openRoom(code, s.role, s); // sayfa yenilendi: maça dön
    else onlineSheet(code);
  }
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { /* çevrimdışı kopya olmadan da oynanır */ });

// Konsoldan bakmak ve denemek için
window.yanki = { planner, renderer, ui, sound, get match() { return match; }, get room() { return room; } };
