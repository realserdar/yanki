// Simge ve iPhone açılış kapaklarını oyunun kendi çizim motoruyla üretir.
// Tarayıcıda çalışır: npm start, sonra konsolda
//   (await import('/tools/gorsel.mjs')).icon(1024)
import { Renderer, INK, TEAM, halftone } from '../js/render.js';
import { MAPS } from '../js/maps.js';
import { R, CX, CY } from '../js/config.js';

/** iPhone ekranları: css genişliği, yüksekliği, piksel oranı. */
export const PHONES = [
  [440, 956, 3], [430, 932, 3], [428, 926, 3], [420, 912, 3], [414, 896, 3], [414, 896, 2],
  [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [414, 736, 3], [375, 667, 2],
];

export const fonts = () => Promise.all([
  document.fonts.load('400 100px "Dela Gothic One"', 'YANKI'),
  document.fonts.load('700 40px "Familjen Grotesk"', 'Geçmiş ığüş'),
]);

function sheet(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = INK.paper;
  g.fillRect(0, 0, w, h);
  return [c, g];
}

/** Logoyu verilen genişliğe sığdırır, kapladığı yüksekliği döndürür. */
function logo(g, x, y, width) {
  g.font = '400 100px "Dela Gothic One"';
  const size = (width / g.measureText('YANKI').width) * 100;
  g.font = `400 ${size}px "Dela Gothic One"`;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  const cap = size * 0.73;
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = INK.blue;
  g.fillText('YANKI', x + size * 0.032, y + cap + size * 0.032);
  g.fillStyle = INK.red;
  g.fillText('YANKI', x - size * 0.02, y + cap - size * 0.02);
  g.globalCompositeOperation = 'source-over';
  return cap;
}

/** Sahayı çizer, üstüne istenen boyda karakterler koyar. Yerler tuvalin oranı olarak verilir. */
function arena(w, h, { zoom, size, cell, cast, wave }) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const r = new Renderer(c, { fit: 'cover' });
  r.setup(w, h);
  r.clear();
  r.ctx.fillStyle = INK.floor;
  r.ctx.fillRect(0, 0, w, h);
  r.cam = { x: CX, y: CY, zoom };
  r.drawFloor(MAPS[4]);
  r.dots = TEAM.map((ink) => halftone(r.ctx, ink, cell, 0.27));
  r.cam = { x: CX, y: CY, zoom: size / (R * r.base) };
  const at = (u, v) => ({ x: CX + ((u - 0.5) * w) / r.scale, y: CY + ((v - 0.5) * h) / r.scale });
  if (wave) r.shot({ ...at(wave[0], wave[1]), vx: wave[2], vy: wave[3], k: 0, side: 0 });
  for (const [u, v, side, look, mouth, echo] of cast) r.voice({ ...at(u, v), side, look, mouth, echo });
  return c;
}

export function icon(px) {
  const S = 1024;
  const [c, g] = sheet(S, S);
  const top = 372;
  g.drawImage(arena(S, S - top, {
    zoom: 1.75, size: 158, cell: 30, wave: [0.655, 0.36, 0.9, -0.42],
    cast: [[0.18, 0.7, 0, [-0.1, -0.5], 0, true], [0.82, 0.3, 1, [-0.8, 0.5], 0, false], [0.44, 0.61, 0, [0.8, -0.45], 1, false]],
  }), 0, top);
  g.fillStyle = INK.navy;
  g.fillRect(0, top - 9, S, 18);
  logo(g, 84, 108, S - 172);
  const [out, o] = sheet(px, px);
  o.imageSmoothingQuality = 'high';
  o.drawImage(c, 0, 0, px, px);
  return out;
}

export function splash(cssW, cssH, dpr) {
  const w = cssW * dpr;
  const h = cssH * dpr;
  const u = w / 390; // tasarım 390 genişliğe göre
  const [c, g] = sheet(w, h);
  const top = Math.round(h * 0.33);
  g.drawImage(arena(w, h - top, {
    zoom: 1.12, size: 33 * u, cell: 7.5 * u, wave: [0.6, 0.41, 0.72, -0.7],
    cast: [
      [0.27, 0.81, 0, [0.3, -0.6], 0, true], [0.35, 0.645, 0, [0.5, -0.6], 0, true],
      [0.28, 0.17, 1, [0.3, 0.8], 0, true], [0.735, 0.26, 1, [-0.7, 0.6], 0, false],
      [0.49, 0.53, 0, [0.7, -0.65], 1, false],
    ],
  }), 0, top);
  g.fillStyle = INK.navy;
  g.fillRect(0, top - 2 * u, w, 4 * u);
  const y = top - 138 * u;
  const cap = logo(g, 24 * u, y, w - 50 * u);
  g.fillStyle = INK.navy;
  g.font = `700 ${19 * u}px "Familjen Grotesk"`;
  g.fillText('Geçmiş turlardaki halin yanında savaşır.', 24 * u, y + cap + 34 * u, w - 48 * u);
  return c;
}
