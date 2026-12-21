// Oyunun bütün ayarları tek yerde. Birimler: saha 1000 x 1400, zaman 60 tik/sn.

export const PROTO = 1; // iki oyuncunun kural sürümü aynı olmalı

export const W = 1000;
export const H = 1400;
export const TPS = 60;
export const TICKS = 300; // bir tur 5 saniye
export const AFTERMATH = 45; // vuruştan sonra gösterilen süre

export const R = 42; // oyuncu yarıçapı
export const SPEED = 4.4; // tik başına yol
export const MAX_PATH = SPEED * TICKS;

export const CX = W / 2;
export const CY = H / 2;
export const ZONE = 150; // merkez halkasının yarıçapı

export const WIN_SCORE = 3;
export const MAX_ROUNDS = 6;
export const AMMO = 2; // her sesten maç başına hak
export const PLAN_SECONDS = 40; // online planlama süresi

// Her turda farklı yerden başlanır, eski yankılar üst üste binmesin.
export const SPAWN_X = [500, 230, 770, 365, 635, 500];
export const SPAWN_Y = 1300;

export const CIGLIK = 0;
export const KORO = 1;
export const NARA = 2;

export const SHOTS = [
  { key: 'ciglik', name: 'Çığlık', short: 'Tek, hızlı, 2 kez seker', speed: 17, radius: 17, bounces: 2, life: 9999 },
  { key: 'koro', name: 'Koro', short: '3 ses, yelpaze gibi açılır', speed: 11, radius: 14, bounces: 0, life: 66 },
  { key: 'nara', name: 'Nara', short: 'Etrafına patlar, mermi siler', reach: 192, grow: 22 },
];

// Online mesajları taşıyan açık aktarıcılar. İkisine birden bağlanılır, biri düşerse diğeri yeter.
export const RELAYS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

export const QUIPS = ['Vay be!', 'Şans işte', 'Hadi hadi', 'Eyvah!'];
