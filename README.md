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

## Sınırlar

- **Yalnızca İngilizce.** Türkçe ve diğer dillerdeki bölümler atlanır, haklarında sonuç verilmez.
- **X/Twitter gibi kısa gönderilerde işe yaramaz.** 45 kelimeden kısa metin değerlendirilmez. Eşiği tweet'lere göre düşürmeyi denedik: 25-34 kelimede 2014-2019 tweet'lerinin yaklaşık %2'sini yanlış işaretleyen eşik, güncel modellerin yazdığı LinkedIn gönderilerinin de yalnızca %1'ini yakaladı.
- **İşaret olmaması insan yazdı demek değildir.** Varsayılan eşik, güncel modellerin yazdığı LinkedIn gönderilerinin neredeyse hiçbirini yakalamadı (100 kelimelik 161 metinde %1).
- İşaret bir üslup ipucudur, yazarlık kanıtı değildir. Slop Sans, bu eşikte kendi testindeki 1.850 insan metninin 47'sini (%2,5) yanlış işaretlediğini bildiriyor. Uzun sayfada birkaç yanlış işaret beklenir.
- Metin kutuları, düzenlenebilir alanlar, kod, menüler, iframe ve shadow DOM içi taranmaz.

## Sitede ne yapar, site ne görebilir

Eklenti yalnızca okur: siteye istek göndermez, tıklamaz, yazmaz, kendiliğinden kaydırmaz ve sayfanın DOM'unu değiştirmez. Tek hareketi, listeden bir bölüme tıkladığında sayfayı oraya kaydırmaktır. Bunu `npm run test:e2e` denetler.

Gizlenmeye çalışmaz: sayfa isterse `CSS.highlights` üzerinden `slop-` ile başlayan işaretleri görüp eklentinin kurulu olduğunu anlayabilir.

## Geliştirme

`extension/scorer.js` fontun skorunu ve kalıp kurallarını JavaScript'e taşır. `background.js` modeli tek yerde tutar. `content.js` metni toplar ve CSS Custom Highlight API ile sayfanın DOM'una dokunmadan işaretler.

```sh
npm run build && npm test
npm run test:e2e   # Playwright ve Chromium gerekir
```

## Lisans

Slop Sans deposunda kod ve kaynak veriler için genel bir lisans dosyası yok; font OFL, damıtıldığı model EcoGPT Attribution License altında. Bu yüzden model ve kalıp listesi bu depoya konmadı, derleme sırasında sabit bir commit'ten indirilir. Eklentiyi yayımlamadan önce Slop Sans'ın sahibinden izin al.

Passage scorer distilled from [DualDet-v3-9B](https://huggingface.co/ecogpt/dualdet-v3-9b) by [EcoGPT](https://ecogpt.com). Bağımsız bir projedir. Slop Sans: Michael Ryaboy, [Context.dev](https://context.dev).
