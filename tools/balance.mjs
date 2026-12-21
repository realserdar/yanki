// Botları birbiriyle oynatıp dengeyi ölçer: npm run balance [maç sayısı]
import { MAPS } from '../js/maps.js';
import { simulate } from '../js/sim.js';
import { think } from '../js/bot.js';
import { WIN_SCORE, MAX_ROUNDS, SHOTS } from '../js/config.js';

const games = Number(process.argv[2] ?? 40);
const [la, lb] = [process.argv[3] ?? 'orta', process.argv[4] ?? 'orta'];
const reasons = {};
const wins = [0, 0, 0];
const byKind = [0, 0, 0];
const used = [0, 0, 0];
const perMap = MAPS.map(() => [0, 0]);
let total = 0;
let hitAt = 0;
const t0 = Date.now();

for (let g = 0; g < games; g++) {
  const map = MAPS[g % MAPS.length];
  const rounds = [];
  const score = [0, 0];
  while (Math.max(...score) < WIN_SCORE && rounds.length < MAX_ROUNDS) {
    const pair = [await think(map, rounds, 0, la), await think(map, rounds, 1, lb)];
    rounds.push(pair);
    const sim = simulate(map, rounds);
    const { winner, reason, t } = sim.result;
    pair.forEach((p) => p.s && used[p.s.k]++);
    reasons[reason] = (reasons[reason] ?? 0) + 1;
    perMap[g % MAPS.length][reason === 'hit' ? 0 : 1]++;
    if (reason === 'hit') {
      hitAt += t;
      byKind[sim.events.find((e) => e.type === 'hit' && e.live).k]++;
    }
    if (winner >= 0) score[winner]++;
    total++;
  }
  wins[score[0] === score[1] ? 2 : score[0] > score[1] ? 0 : 1]++;
}
console.log(`${games} maç, ${total} tur (${(total / games).toFixed(1)} tur/maç), ${Date.now() - t0} ms`);
console.log(`kazanan  alt(${la}) ${wins[0]}  üst(${lb}) ${wins[1]}  berabere ${wins[2]}`);
console.log('tur sonu', reasons, 'ortalama vuruş sn', (hitAt / (reasons.hit ?? 1) / 60).toFixed(2));
console.log('sesler  ', SHOTS.map((s, k) => `${s.name}: ${byKind[k]} vuruş / ${used[k]} atış`).join('  '));
console.log('harita  ', MAPS.map((m, i) => `${m.name} ${perMap[i][0]}v/${perMap[i][1]}m`).join('  '));
