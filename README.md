# Slop Detector

Açtığın sayfalardaki İngilizce metni tarayan, AI üslubu taşıyan bölümleri ve klişe kalıpları işaretleyen Chrome eklentisi. [Slop Sans](https://github.com/context-dot-dev/slopsans) fontunun içindeki modeli ve kalıp listesini kullanır. Her şey tarayıcıda çalışır, metin hiçbir yere gönderilmez.

## Kurulum

```sh
npm run build   # Node 22; modeli indirir, dist/slop-detector.zip üretir
```

1. `chrome://extensions` sayfasını aç, sağ üstten **Geliştirici modu**nu aç.
2. **Paketlenmemiş öğe yükle** de ve `extension/` klasörünü seç.
3. Açık sekmeleri yenile.

## Ne gösterir

- **Pembe zemin:** bölümün üslubu, modelin AI eşiğini aşıyor. En az 45 kelime gerekir, bir bölüm en fazla 160 kelimedir. Kısa komşu paragraflar birleştirilir.
- **Kırmızı dalgalı çizgi:** klişe kalıp. Bölümün skorundan bağımsızdır.
- **Simgedeki sayı:** sayfada işaretlenen bölüm sayısı. Simgeye tıklayınca liste açılır.

## X (Twitter)

X'te yalnızca gönderiler okunur: akış, gönderi sayfası, yorumlar, alıntılar, article'lar, profil ve arama. Mesajlar, bildirimler ve ayarlar atlanır. Eklenti yalnızca sayfaya yüklenmiş gönderileri görür, "Show more" ile kısaltılmış olanları sen açana kadar değerlendirmez.

Font modeli kısa gönderilerde işe yaramadığı için X'te Slop Sans'ın ikinci modeli (MiniLM) kullanılır, article'larda font modeli kalır. Pencereden kapatılabilir. En az 25 kelime ister. 0,65 eşiğiyle ölçümümüz:

| Metin | İşaretlenen |
| --- | ---: |
| 2014-2019 Bitcoin tweet'leri, 25-60 kelime (insan) | 966'da %2,6 |
| Eski genel tweet'ler, 25-34 kelime (insan) | 77'de %5,2 |
| Güncel modellerin LinkedIn gönderileri, 25-60 kelimeye kısaltılmış | 499'da %21 |
| Aynı gönderiler, 61-160 kelime | 285'te %58 |

Güncel modellerle yazılmış gerçek tweet verisi bulamadık; oranlar X'te farklı çıkabilir. Yanlış işaretler tanıtım dilinde yazılmış gönderilerde yoğunlaşıyor. Model çalışırken yaklaşık 400 MB bellek kullanır, 5 dakika iş gelmezse kapanır.

X'in sayfa yapısı değişirse `extension/x.js` güncellenmelidir. Pencere bu durumda "Gönderi bulunamadı" der.

## Sınırlar

- **Yalnızca İngilizce.** Türkçe ve diğer dillerdeki bölümler atlanır, haklarında sonuç verilmez.
- **İşaret olmaması insan yazdı demek değildir.** Varsayılan eşik, güncel modellerin yazdığı LinkedIn gönderilerinin neredeyse hiçbirini yakalamadı (100 kelimelik 161 metinde %1).
- İşaret bir üslup ipucudur, yazarlık kanıtı değildir. Slop Sans, bu eşikte kendi testindeki 1.850 insan metninin 47'sini (%2,5) yanlış işaretlediğini bildiriyor. Uzun sayfada birkaç yanlış işaret beklenir.
- Metin kutuları, düzenlenebilir alanlar, kod, menüler, iframe ve shadow DOM içi taranmaz.

## Sitede ne yapar, site ne görebilir

Eklenti yalnızca okur: siteye istek göndermez, tıklamaz, yazmaz, kendiliğinden kaydırmaz ve sayfanın DOM'unu değiştirmez. Tek hareketi, listeden bir bölüme tıkladığında sayfayı oraya kaydırmaktır. Bunu `npm run test:e2e` denetler.

Gizlenmeye çalışmaz: sayfa isterse `CSS.highlights` üzerinden `slop-` ile başlayan işaretleri görüp eklentinin kurulu olduğunu anlayabilir.

## Geliştirme

`extension/scorer.js` fontun skorunu ve kalıp kurallarını JavaScript'e taşır. `background.js` modeli tek yerde tutar. `offscreen.js` MiniLM'i çalıştırır. `x.js` X'in gönderilerini ayırır. `content.js` metni toplar ve CSS Custom Highlight API ile sayfanın DOM'una dokunmadan işaretler.

```sh
npm run build && npm test
npm run test:e2e   # Playwright ve Chromium gerekir
```

## Lisans

Slop Sans deposunda kod ve kaynak veriler için genel bir lisans dosyası yok; font OFL, damıtıldığı model EcoGPT Attribution License altında. Bu yüzden model ve kalıp listesi bu depoya konmadı, derleme sırasında sabit bir commit'ten indirilir. Eklentiyi yayımlamadan önce Slop Sans'ın sahibinden izin al.

Passage scorer distilled from [DualDet-v3-9B](https://huggingface.co/ecogpt/dualdet-v3-9b) by [EcoGPT](https://ecogpt.com). Bağımsız bir projedir. Slop Sans: Michael Ryaboy, [Context.dev](https://context.dev).
