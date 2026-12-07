# Segirt — işaret kavramları

Dört özgün çizim, brief'te verilen **seğirtmek / sékri- / sekmek / sekirtke** kök ailesinden yola çıkar. Mevcut uygulama varlıkları değiştirilmedi; bu klasör seçim ve değerlendirme içindir.

## Sıralama ve öneri

| Sıra | Kavram | Değerlendirme |
| --- | --- | --- |
| **1** | **Sekirtke** | İsimle güçlü ilişki, ayırt edici siluet ve küçük boyutta açık kalan iç boşluk. Ana uygulama ikonu için önerim. |
| **2** | **Seğirt** | S harfi en hızlı tanınan seçenek; ok aynı kesintisiz hareketin bitişi. |
| **3** | **Yazıt** | Küçük boyutta sağlam ve köşeli; sıçrama fikrinden önce yön işareti olarak okunabiliyor. |
| **4** | **Sekme** | Bölümlü indirme hikâyesi en açık seçenek; üç sıçrama nedeniyle küçük boyutta en yoğun siluet. |

### Sekme

Yan yana ilerleyen üç yay, taşın su üzerinde sekmesini ve dosya parçalarının paralel gelişini temsil eder; yatay sıçrama mesafeleri 180, 200 ve 240 birim olarak artar, son yay aşağı yönlü bir uçla suyu/varışı belirten kısa tabana iner. Yaylar ortak merkezli olmadığı için Wi-Fi/sinyal işareti oluşturmaz; 32 ve 24 px'te üç sıçrama seçilir, 16 px'te delikleri açık kalan dalgalı siluet ile iniş tabanı korunur ancak taş-sekme hikâyesi daha az belirgindir.

### Seğirt

Alttaki açık uçtan izlenen tek dolu kontur, S boyunca yükselir ve üst sağda ileri-aşağı bakan bir uçla sıçrayışını tamamlar; ok ayrı bir parça veya renk eki değildir. “Seğirtmek”teki atılma hareketini harfle birleştirir; 32 ve 24 px'te S ve ok birlikte okunur, 16 px'te S belirgin kalırken okun omuz ayrıntısı sadeleşir.

### Sekirtke

Uzun itiş kolu, yüksek diz kırığı ve geri katlanan kısa kol, çekirgenin yay gibi gerilmiş arka bacağını iki çizim öğesiyle soyutlar; son geniş uç aşağı inişi gösterir. “Sekirtke”, yani sıçrayan canlı fikri, böcek resmi çizmeden aktarılır; 32, 24 ve 16 px'te köşeli dış hat, açık iç boşluk ve aşağı bakan uç ayırt edilir.

### Yazıt

Yükselen eğik kesik, kırılan tepe ve dik iniş, Orhun yazıtlarının düz, oyulmuş çizgi estetiğinden hareket eder; bu çizim belirli bir runik harf değildir ve böyle bir harfi taklit etmez. Sıçrama ve yere varış tek köşeli siluette birleşir; 32, 24 ve 16 px'te tepe, gövde ve aşağı uç okunur, en küçük boyutta oyma karakterinden çok yön hareketi öne çıkar.

## Palet ve geometri

- Plaka: **#18181B**; işaret: **#159B86**. Her SVG'de en fazla iki düz renk vardır; gradyan, metin çizimi, font ve gömülü raster yoktur.
- Mevcut açık teal yerine orta açıklıkta teal seçildi: dolu rengin kontrastı plakada **5,12:1**, koyu test zemininde **4,76:1**, açık test zemininde **3,12:1**. Böylece aynı çıplak işaret iki zeminde de görünür; bu oranlar kenarlardaki yumuşatılmış piksellerin değil, düz renklerin oranıdır.
- Tüm SVG'ler **1024 × 1024**, `viewBox="0 0 1024 1024"`; plakalar tam olarak `x="48" y="48" width="928" height="928" rx="232"`.
- `-bare.svg` eşleri aynı koordinat ve renktedir, yalnızca plaka çıkarılmıştır. Kenarlara kırpılmadıkları için plakalı dosyalarla yer değiştirdiklerinde işaret ölçeği sabit kalır.
- Tüm yollar elle yazılmış tam sayı koordinatları kullanır. Sekme çizgileri 88, Sekirtke çizgisi 116 birimdir; Seğirt ve Yazıt dolu konturlardır.

## Render ve revizyon kaydı

```powershell
node store/art/concepts/render-concepts.mjs
```

Betik npm bağımlılığı kullanmaz. `../render.mjs` örüntüsündeki gibi Microsoft Edge'i başsız, ayrı geçici profille, saydam tarayıcı zemini ve **1× cihaz piksel oranıyla** çalıştırır; `EDGE` ortam değişkeniyle yürütülebilir dosya yolu değiştirilebilir. HTML dosyaları yalnızca bu klasörde geçici olarak oluşturulur; mevcut SVG'ler sadece okunur, çıktı PNG imzaları ve boyutları doğrulanır.

Her kavramın sayfasında üstte plakalı, altta çıplak işaret; her ikisinde **#1F1F1F** ve **#F3F3F3** zemin satırları bulunur. `comparison-sheet.png`, dört kavramı ve mevcut işareti **256, 64, 32, 24, 16 px** boyutlarında karşılaştırır; ek `small-sizes-sheet.png`, çıplak sürümleri de içeren **64, 32, 24, 16 px** kontrolüdür. PNG'leri %100 ölçekte inceleyin; hiçbir örnekte boyuta özel farklı SVG kullanılmadı.

İlk renderlar incelendikten sonra bir geometri ve renk revizyonu yapıldı:

- **Sekme:** İlk dar yayın kapanması giderildi; yay açıklıkları ve sıçrama mesafeleri büyütüldü, tabanla ok arasında boşluk bırakıldı.
- **Seğirt:** Sola bakan ilk ok kaldırıldı; kesintisiz S konturu sağa-aşağı biten bir sıçrayış olarak yeniden çizildi.
- **Sekirtke:** Başlangıç kolu sola açıldı, diz ve iniş ucu yeniden dengelendi; iç boşluk büyütüldü.
- **Palet:** Açık zeminde soluk kalan ilk mint tonu `#5EEAD4`, her iki zeminde kontrast sağlayan `#159B86` ile değiştirildi.
- **Sayfa düzeni:** 256 px örneklerin sütun taşması düzeltildi ve bütün PNG'ler yeniden üretildi.

Son dört kavram sayfası ve küçük boyut sayfası görsel olarak incelendi: 16 px'te tek dolu lekeye dönüşen işaret kalmadı. Wi-Fi, Chrome, Nike, uTorrent veya IDM işaretleriyle belirgin bir görsel eşleşme görülmedi; Sekme'nin dalgalı/M benzeri, Yazıt'ın yön oku benzeri okunması sıralamada dikkate alındı.

## Dosyalar

| Kavram | Plakalı SVG | Çıplak SVG | PNG kontrol sayfası |
| --- | --- | --- | --- |
| Sekme | [sekme.svg](sekme.svg) | [sekme-bare.svg](sekme-bare.svg) | [sekme-sheet.png](sekme-sheet.png) |
| Seğirt | [segirt.svg](segirt.svg) | [segirt-bare.svg](segirt-bare.svg) | [segirt-sheet.png](segirt-sheet.png) |
| Sekirtke | [sekirtke.svg](sekirtke.svg) | [sekirtke-bare.svg](sekirtke-bare.svg) | [sekirtke-sheet.png](sekirtke-sheet.png) |
| Yazıt | [yazit.svg](yazit.svg) | [yazit-bare.svg](yazit-bare.svg) | [yazit-sheet.png](yazit-sheet.png) |

- [Tüm kavramlar ve mevcut işaret](comparison-sheet.png)
- [Küçük boyut karşılaştırması](small-sizes-sheet.png)
- [Render betiği](render-concepts.mjs)
- [Türkçe değerlendirme](README.md)
