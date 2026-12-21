# Yankı

Telefonda ve bilgisayarda, tarayıcıdan oynanan online 1v1 düello. İndirme ve üyelik yok.

**Oyna:** https://realserdar.github.io/yanki/

![Yankı](img/kapak.png)

## Oyun

1. **Rotanı çiz.** Karakterinin 5 saniyede gideceği yolu parmağınla çizersin.
2. **Bir ses seç, nişan al.** İki oyuncunun planı aynı anda oynanır.
3. **Yankın kalır.** O turda yaptığın her şey sonraki turlarda aynen tekrarlanır.
4. **Turu al.** Gerçek rakibi vur. Kimse vurulmazsa sarı alanda daha uzun kalan kazanır. 3 puan maçı bitirir, en fazla 6 tur oynanır.

| Ses | Ne yapar | Hak |
|---|---|---|
| Çığlık | Tek ve hızlı, duvardan 2 kez seker | 2 |
| Koro | Üç ses, yelpaze gibi açılır | 2 |
| Nara | Etrafına patlar, duvardan geçer, rakip mermileri siler | 2 |

Üç mod var: linkle online, bota karşı (üç seviye), aynı telefonda sırayla.

## Çalıştırma

Derleme adımı ve bağımlılık yok, Node 20 veya üstü yeter.

```
npm start          # http://localhost:5173
npm test           # kurallar, bot ve oda testleri
npm run balance    # botları oynatıp ses ve harita dengesini ölçer
```

## Online nasıl çalışıyor

- Kendi sunucusu yok. İki cihaz, `js/config.js` içindeki iki açık MQTT aktarıcısı (EMQX ve HiveMQ) üzerinden haberleşir. Biri düşerse diğeri yeter.
- Mesajlar oda kodundan türetilen anahtarla AES-GCM ile şifrelenir.
- Planlar önce mühürlenir (SHA-256), iki taraf da mühürleyince açılır. Kimse rakibinin planını önceden göremez.
- Simülasyon belirlenimcidir: sunucuya hareket değil yalnızca plan gider, iki cihaz aynı sonucu hesaplar.
- Sayfa yenilenirse maç kaldığı yerden sürer.

Bu aktarıcılar herkese açık ve ücretsizdir, kesintisiz çalışma garantisi vermez. Oyun kalabalıklaşırsa `RELAYS` listesine kendi MQTT sunucunu yaz.

## Dosyalar

| Dosya | Görev |
|---|---|
| `js/config.js` | Bütün denge ayarları |
| `js/maps.js` | Haritalar (yarısı yazılır, diğer yarısı aynalanır) |
| `js/sim.js` | Kurallar ve simülasyon |
| `js/bot.js` | Yapay rakip |
| `js/planner.js` | Rota çizme ve nişan |
| `js/render.js` | Çizim ve maç afişi |
| `js/audio.js` | Ses efektleri ve tur tur büyüyen müzik |
| `ses/` | Efekt kayıtları ve lisansı |
| `js/net.js` | MQTT istemcisi ve oda |
| `js/match.js`, `js/main.js` | Maç akışı ve ekranlar |

Kural veya harita değişirse `PROTO` sayısını artır, eski sürümle yeni sürüm eşleşmesin.

Ses efektleri: "Oculus Audio Pack 01" by Oculus VR, LLC (https://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Kırpıldı, MP3'e çevrildi, yeniden adlandırıldı. Ayrıntı: `ses/LISANS.txt`.

Yazı tipleri: Dela Gothic One ve Familjen Grotesk, SIL Open Font License 1.1 (`fonts/`).
