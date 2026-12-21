import { W, H } from './config.js';

// Haritalar 180 derece simetrik: yalnızca alt yarı yazılır, üst yarı aynalanır.
const rect = (x, y, w, h) => ({ x, y, w, h });
const circ = (x, y, r) => ({ x, y, r });

function mirror(def) {
  const rects = [];
  const circles = [];
  for (const o of def.half) {
    if ('r' in o) {
      circles.push(o, circ(W - o.x, H - o.y, o.r));
    } else {
      rects.push(o, rect(W - o.x - o.w, H - o.y - o.h, o.w, o.h));
    }
  }
  return { name: def.name, rects, circles };
}

export const MAPS = [
  {
    name: 'Vadi',
    half: [rect(150, 935, 250, 56), rect(690, 1030, 180, 56), rect(0, 672, 150, 56)],
  },
  {
    name: 'Sütunlar',
    half: [circ(265, 960, 64), circ(735, 960, 64), circ(500, 1085, 48), circ(58, 700, 58)],
  },
  {
    name: 'Merdiven',
    half: [rect(110, 1065, 230, 50), rect(420, 945, 210, 50), rect(730, 825, 170, 50)],
  },
  {
    name: 'Kanyon',
    half: [rect(292, 890, 52, 240), rect(656, 890, 52, 240), circ(152, 760, 46)],
  },
  {
    name: 'Meydan',
    half: [rect(420, 985, 160, 60), rect(120, 830, 60, 230), rect(820, 830, 60, 230)],
  },
].map(mirror);

// Oda kodu ve maç numarasından harita: iki telefon da aynı sonucu bulur.
export function mapFor(seed, matchNo) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return (h + matchNo * 2) % MAPS.length;
}
