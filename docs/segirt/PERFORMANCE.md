# Segirt ölçüm raporu

Ölçüm tarihi: 2026-12-06. Tüm sayılar aşağıdaki makinede, `scripts/bench/` betikleriyle alındı. Ham sonuçlar bu klasördeki `bench/*.json` dosyalarındadır.

- **Makine:** Windows 11 Home 10.0.26200, AMD Ryzen 7 9800X3D (16 iş parçacığı), 31 GiB RAM
- **Segirt:** `segirt-bench` (release), uygulamanın kullandığı motor yolunu aynen izler: yoklama, sürdürme kuralı, bağlantı seçimi, hızlı başlangıç ve büyüme, tek ön tahsisli dosya
- **Karşılaştırma:** aria2 1.37.0 (winget `aria2.aria2`)
- **Ölçülmeyenler:**
  - **IDM:** bu makinede kurulu değil, ölçülmedi.
  - **Multron:** motoru Segirt'in başlangıç motoruyla aynı. "Önce" satırlarındaki "Segirt (Multron engine)" etiketli değerler Multron'un motorunu temsil eder. Multron uygulaması ayrıca ölçülmedi.

## Yöntem

- **Kontrollü sunucu** (`scripts/bench/server.py`): deterministik içerik, `Range`/206, güçlü `ETag`, `Content-Length`. Her bağlantı ayrı ayrı hız sınırlı (`--rate-kib`). Her yanıt ilk byte'tan önce gecikme ekler (`--latency-ms`). İsteğe bağlı olarak nginx `limit_req` benzeri istek hızı sınırı vardır (`--req-rate`, `--req-burst`, `Retry-After` göndermeden 429). Sunucu gönderdiği yük baytını, yanıtladığı isteği ve reddettiği isteği sayar.
- **Her çalışma:** boş klasöre indirir, SHA-256'yı kaynakla karşılaştırır. Duvar saati süresi, işlem CPU süresi ve işlemin diske yazdığı bayt (`Win32_Process.WriteTransferCount`, 100 ms örnekleme, yaklaşık değer) kaydedilir.
- **İlk byte süresi:** yalnızca Segirt için ölçülebildi (motor içinden). aria2 için ölçülmedi.
- **Değerler:** tablolarda medyan var (2-3 tekrar). İnternet testi yalnızca 1 tekrar, sunucu davranışı zamana göre değiştiği için gösterge niteliğindedir.

## 1. Bağlantı başına sınırlı sunucu (128 MiB, bağlantı başına 4 MiB/sn, 40 ms gecikme)

Yavaş bağlantılı büyük dosya senaryosu. `bench/local-before.json` (3 tekrar) ve `bench/local-after.json` (2 tekrar).

| Araç | Süre | Ortalama | İlk byte | İstek | Diske yazılan | CPU |
|---|---|---|---|---|---|---|
| Segirt, tek bağlantı | 32,3 sn | 4,0 MiB/sn | 93 ms | 2 | 128 MiB | 0,07 sn |
| aria2 `-x1 -s1` | 32,1 sn | 4,0 MiB/sn | — | 1 | 255 MiB | 0,09 sn |
| Segirt, varsayılan (8, hızlı başlangıç, büyüme) | 2,83 sn | 45,2 MiB/sn | 90 ms | 24 | 126 MiB | 0,39 sn |
| Segirt, 16 sabit | 2,83 sn | 45,3 MiB/sn | 93 ms | 24,5 | 125 MiB | 0,43 sn |
| aria2 `-x16 -s16 -k1M` | 2,63 sn | 48,7 MiB/sn | — | 26,5 | 252 MiB | 0,16 sn |

- Paralel indirmede Segirt ve aria2 aynı sınıfta. 45-49 MiB/sn bu kontrollü Python sunucusunun tavanına yakın, gerçek ağ hızı değil. Tekrar indirilen veri 0-1 MiB (parça bölmede küçük örtüşmeler).
- **Disk:** Segirt dosyayı seyrek (sparse) ön tahsisle açıp ofset bazlı yazdığı için diske yaklaşık dosya boyutu kadar yazıyor. aria2'nin varsayılan `prealloc` modu önce dosyayı sıfırla dolduruyor, toplam yazım iki katı. Birleştirme maliyeti olmadığı için "tek ön tahsisli dosyaya doğrudan yazma" iyileştirmesi gerekmedi: Multron motoru bunu zaten yapıyor.

## 2. İlk byte süresi (32 MiB, 150 ms gecikme)

Kullanıcı ekleme penceresinde bağlantıyı yoklar, sonra indirmeyi başlatır. Eski motor başlatırken yoklamayı tekrarlıyordu. Yeni motor, ekleme sırasında yapılan yoklamayı 90 saniye içinde bir kez yeniden kullanıyor. `bench/ttfb-before.json`, `bench/ttfb-after.json`.

| | Önce (Multron motoru) | Sonra (yoklama yeniden kullanılır) |
|---|---|---|
| İlk byte, tek bağlantı | 318 ms | **159 ms** |
| İlk byte, varsayılan paralel | 307 ms | **157 ms** |
| Toplam süre, varsayılan paralel | 1,23 sn | 1,36 sn (fark ölçüm gürültüsü sınırında) |

Kazanç, sunucuya olan bir gidiş-dönüş süresi ve başlatma başına bir istek. Büyük dosyalarda toplam süreye etkisi küçük. Kısa dosyalarda ve yüksek gecikmeli bağlantılarda belirgin.

## 3. Kesinti ve sürdürme (128 MiB, 8 bağlantı)

`bench/resume-before.json`, `bench/resume-after.json`. "Sonra" sütunu dağıtılan motorla ölçüldü.

| Durum | Önce | Sonra | aria2 |
|---|---|---|---|
| %50'de duraklat, sürdür: tekrar indirilen | 0,6 MiB | 0,5 MiB | — |
| Uzaktaki dosya değişti (ETag v1 → v2), sonra sürdür | Motor kendi başına eski parçaları yeni içerikle birleştirdi (uygulamada yönetici katmanı bunu ETag karşılaştırmasıyla engelliyordu, ETag kaybolursa engellemiyordu) | Baştan indirdi, SHA-256 doğru. Kural artık motorda (`engine::can_resume`), ETag'in kaybolması da değişiklik sayılıyor | — |
| İşlem 2,2 sn'de zorla kapatıldı, durum 5 sn'de bir kaydediliyor (eski aralık) | Henüz kayıt yoktu, sürdürme yapılamadı, dosya baştan iner | — | — |
| İşlem 2,2 sn'de zorla kapatıldı, durum 1 sn'de bir kaydediliyor (yeni aralık) | — | 16,1 MiB tekrar indirildi, SHA-256 doğru | — |
| aria2 zorla kapatıldı, `-c` ile sürdürüldü | — | — | 71,1 MiB tekrar indirildi (dosyanın tamamı yeniden indi), SHA-256 doğru |

Uygulama etkin indirme varken parça durumunu artık her saniye kaydediyor (önceden 5-10 sn). Kaydedilen konum diske yazılmış veriden (`written`) alındığı için çökmeden sonra dosyada boşluk kalmaz. Kayıp, en çok yaklaşık bir saniyelik veri ve bağlantı başına 1 MiB tampon kadardır.

## 4. İstek hızı sınırlı sunucu (64 MiB, saniyede 2 istek, en çok 2 ani istek, 429)

`bench/ratelimit-before.json`, `bench/ratelimit-after.json`.

| Araç | Süre | İstek | Reddedilen | En çok eşzamanlı |
|---|---|---|---|---|
| Segirt, tek bağlantı | 16,4 sn | 2 | 0 | 1 |
| aria2 `-x1` | 16,2 sn | 1 | 0 | 1 |
| Segirt, varsayılan | 9,0 sn (önce), 12,9 sn (sonra, aynı motor davranışı, iki tekrar arası oynama) | 18 | 14 | 2 |
| Segirt, 16 sabit | 9,1 sn (önce), 8,9 sn (sonra) | 18 | 14 | 2 |
| aria2 `-x16` | 5,9-6,1 sn | 6,5-7,5 | 13-14 | 4 |

**Bu senaryoda aria2 Segirt'ten hızlı.** aria2 açık uçlu aralıklar (`bytes=N-`) kullanıyor. Reddedilen bağlantıyı bırakıyor, kalan bağlantılar bitişik alanı aynı istekle sürdürüyor. Segirt ise hızlı başlangıçta dosyayı 16 parçaya bölüyor ve her parçayı ayrı bir istekle alıyor. Hız sınırlı sunucuda her parça yeni bir istek hakkı tüketiyor.

**Denenip geri alınan yaklaşımlar** (hepsi bu senaryoda ölçüldü ve orijinal davranıştan kötü çıktı):

| Deneme | Süre (varsayılan) |
|---|---|
| Ret sonrası genel soğuma (1 sn'den 8 sn'ye katlanan) ve 10 sn bölme duraklatma | 73,5 sn |
| Hedefi akan bağlantı sayısına indirme ve saniyede bir istek hızlayıcı | 30,9 sn |
| AIMD hızlayıcı ve 2 sn'de bir bağlantı geri kazanma | 81,7 sn |
| Ayrılan bağlantı başına hedefi 1 azaltma ve AIMD | 123,8 sn |

Ortak sebep: hedef düşünce ana döngü fazla bağlantıları emekliye ayırıyor ve bunu veri akıtan bağlantılar tüketiyor. Ayrıca parça sayısı yüksek kaldığı için istek sayısı düşmüyor. Dağıtılan motor bu yüzden Multron'un `give_way` davranışını koruyor.

**Önerilen sonraki iyileştirme (bölüm 6'da yapıldı):** reddedilen veya biten bir bağlantının sahipsiz bitişik aralığını, aynı aralığın hemen önünde akan bağlantıya devretmek. Bunun için açık uçlu ya da genişletilebilir aralık istekleri gerekir. Ölçüm hedefi: bu senaryoda 6 sn civarı ve 10'dan az istek, normal senaryoda gerileme yok.

## 5. Gerçek internet (Hetzner hız testi dosyası, 100 MB, tek tekrar)

`bench/internet-before.json`, `bench/internet-after.json`. Sunucu ani isteklere 429 dönüyor ve sınırı zamana göre değişiyor. Önceki istekler bir sonraki çalışmayı etkiliyor. Bu yüzden sayılar gösterge niteliğinde.

| Araç | Önce | Sonra (bkz. not) |
|---|---|---|
| Segirt, tek bağlantı | 6,9 sn, 14,5 MiB/sn | 10,6 sn, 9,4 MiB/sn |
| aria2 `-x1` | 6,1 sn, 16,3 MiB/sn | 7,6 sn, 13,2 MiB/sn |
| Segirt, varsayılan paralel | 75,8 sn, 1,3 MiB/sn | 153 sn |
| Segirt, 16 sabit | 95,5 sn, 1,0 MiB/sn | 188 sn |
| aria2 `-x16` | 429 ile başarısız | 5,9 sn, 17 MiB/sn |

**Not:** "Sonra" satırları, sonradan geri alınan ilk 429 denemesiyle (genel soğuma) ölçüldü. Dağıtılan motor bu sunucuda "Önce" satırlarındaki Multron davranışını gösterir. Bu davranış bölüm 6'daki parça devralma ve bağlantı geri kazanma ile düzeltildi: aynı sunucuda varsayılan paralel indirme 120 sn yerine 8,8 sn sürüyor.

## 6. Parça devralma ve bağlantı geri kazanma (2026-12-06)

Bölüm 4 ve 5'te ölçülen zayıflık giderildi. İki değişiklik var (`src-tauri/src/engine/mod.rs`):

1. **Parça devralma.** Her bağlantı açık uçlu aralık ister (`bytes=N-`). Kendi parçasının sonuna gelen bağlantı, hemen arkasındaki parçaya henüz kimse başlamadıysa o parçayı devralır ve aynı yanıttan okumaya devam eder. Yeni istek açılmaz. Arkadaki parça doluysa ya da başka bir bağlantıda ise bağlantı kapanır. Pencere ve istek başına sınır kullanan indirmeler kapalı aralıkta kalır.
2. **Bağlantıyı geri kazanma.** Site bir bağlantıyı reddedince (429/503) sayı eskisi gibi düşer. Ardından 2 saniyede bir, bir bağlantı yeniden denenir ve bu, ilk istenen sayıya kadar sürer. Site yine reddederse bekleme ikiye katlanır (en çok 30 sn). Bağlantı 3 saniye reddedilmezse bekleme yeniden 2 saniyeye iner. Devralma sayesinde geri kazanılan her bağlantı tek bir istekle dosyanın uzun bir bölümünü okur.

Aynı derlemenin `--closed-ranges` seçeneği eski davranışı (kapalı aralık, devralma yok) verir. Böylece önce ve sonra değerleri aynı makinede, aynı oturumda ölçüldü (`run.mjs --ab`).

**İstek hızı sınırlı yerel sunucu** (64 MiB, saniyede 2 istek, en çok 2 ani istek), `bench/ratelimit-takeover.json` ve `bench/ratelimit-regain.json`:

| Segirt motoru | Süre | İstek | Reddedilen | En çok eşzamanlı |
|---|---|---|---|---|
| Eski (kapalı aralık, geri kazanma yok) | 17,5 sn | 17,5 | 15,5 | 1,5 |
| Yalnız devralma | 16,3 sn | 2,5 | 15 | 1 |
| **Devralma ve geri kazanma (dağıtılan)** | **8,3 sn** | 13 | 15,5 | 4 |
| aria2 `-x16` | 5,9 sn | 7,5 | 14 | 4 |
| Tek bağlantı | 16,3 sn | 2 | 0 | 1 |

Yalnız devralma, istek sayısını 17'den 3'e indirdi. Ancak ilk retlerden sonra tek bağlantı kaldığı için süre değişmedi. Geri kazanma eklenince süre yarıya indi. Bir saniyelik geri kazanma adımı da denendi: 10,1 sn ve daha çok ret (22) verdiği için alınmadı. aria2 bu senaryoda hâlâ yaklaşık 2,4 sn önde.

**Normal sunucu, gerileme kontrolü** (128 MiB, bağlantı başına 4 MiB/sn, 40 ms), `bench/local-takeover.json`:

| Segirt motoru | Varsayılan | 16 sabit |
|---|---|---|
| Eski (kapalı aralık) | 2,60 sn | 2,43 sn |
| Yeni | 2,58 sn | 2,70 sn |
| aria2 `-x16` | — | 2,68 sn |

Varsayılanda fark yok. 16 sabitte 0,27 sn'lik fark tekrarlar arasındaki oynama düzeyinde. Bedel: açık uçlu aralıkta bağlantı kapanırken sunucunun yoldaki birkaç yüz KB'ı boşa gider. Bu senaryoda toplam yaklaşık 1 MiB (129 MiB gönderildi, 128 MiB gerekiyordu).

**Kesinti ve sürdürme**, `bench/resume-takeover.json`:
- Duraklatıp sürdürmede 0,9 MiB yeniden indi; önce 0,5 MiB'tı.
- 1 sn kayıt aralığıyla süreç öldürüldüğünde 16 MiB yeniden indi, önceki değerle aynı.
- Dosya değişince indirme baştan başladı ve SHA-256 doğru çıktı.

**Gerçek internet** (Hetzner, 100 MB, her araç 1 kez, çalışmalar arasında 45 sn bekleme), `bench/internet-takeover-2.json`:

| Araç | Süre |
|---|---|
| Segirt, tek bağlantı | 4,5 sn |
| aria2 `-x1` | 5,7 sn |
| **Segirt, varsayılan paralel (yeni)** | **8,8 sn** |
| Segirt, 16 sabit (yeni) | 11,6 sn |
| aria2 `-x16` | 6,8 sn |
| Segirt, varsayılan paralel (eski motor) | 120,5 sn |
| Segirt, 16 sabit (eski motor) | 116,8 sn |

Bu sunucuda paralel indirme eskisine göre yaklaşık 13 kat hızlandı. Sunucu tek bağlantıya tam hız verdiği için tek akış hâlâ en hızlısı. Bekleme koymadan yapılan ilk turda (`bench/internet-takeover.json`) yeni varsayılan 5,4 sn sürdü. O turdaki üç çalışma ise, aria2 dahil, sunucu IP'yi geçici olarak engellediği için ilk istekte başarısız oldu. Bu başarısızlıklar motordan değil, sunucudan kaynaklanıyor.

## 7. Ölçülü geri kazanma denemesi ve sunucu sınırını hatırlama (2026-12-07)

Denenen kural: 429 sonrası geri alınan bağlantı, indirmeyi en az %10 hızlandırmazsa bırakılır. Amaç, tek bağlantının hattı doldurduğu durumda (Hetzner'de tek bağlantının paralelden hızlı çıkması) fazladan istek açmamaktı. Yerel üç senaryoda, iki tekrar, eski ve yeni sürüm karşılaştırıldı (`docs/segirt/bench/gain-*.json`):

| Senaryo | Eski (varsayılan) | Yeni (varsayılan) | aria2 -x16 |
|---|---|---|---|
| İstek hızı sınırlı (64 MiB, 2 istek/sn) | 9,45 / 8,51 sn | 9,80 / 9,79 sn | 5,86 / 5,75 sn |
| Paylaşılan hat (128 MiB, toplam 20 MiB/sn) | 6,88 / 8,10 sn | 7,99 / 7,75 sn | 6,64 / 6,75 sn |
| Normal (128 MiB, bağlantı başına 4 MiB/sn) | 2,74 / 3,02 sn | 2,73 / 2,93 sn | 2,73 / 2,69 sn |

Kural hiçbir senaryoda hızlandırmadı, istek sınırlı sunucuda yavaşlattı. Geri alındı. Paylaşılan hat senaryosu (`--line-kib`) Hetzner'deki farkı yeniden üretmedi.

Açık konu: istek hızı sınırlı sunucuda aria2 hâlâ belirgin şekilde önde (5,8 sn'ye karşı 8,5–9,8 sn). Segirt reddedilen bağlantıyı geri almak için bekleme süresini her retle ikiye katlıyor; aria2 küçük parçalarla daha sık deniyor. (Bölüm 8'de çözüldü; asıl sebep bekleme değildi.)

Sunucu sınırını hatırlama: bir sunucu fazla bağlantıyı reddettiyse, sonunda kabul ettiği bağlantı sayısı `host-limits.json` içinde bir hafta saklanır. Aynı sunucudan bir sonraki indirme hızlı başlangıç (16 bağlantı) yerine bu sayıyla başlar ve bunun üstüne büyümez. Böylece her indirmenin başındaki ret dalgası tekrarlanmaz. Bu davranış birim testleriyle doğrulandı. Benchmark aracı yönetici katmanını kullanmadığı için ayrıca ölçülmedi.

## 8. İstek sınırlı sunucuda aria2'yi geçmek (2026-12-07)

**Sebep.** Motora geçici bir zaman çizelgesi eklenerek bir indirme adım adım izlendi. Kaybın çoğu bekleme süresinin katlanmasından gelmiyordu. Üç sebep vardı:

1. **Kabul edilen tek bağlantı emekliye ayrılıyordu.** 16 bağlantılık hızlı başlangıçta 15 istek 429 alıyor, hedef 1'e iniyor. Ana döngü `emekli = çalışan − hedef` sayısını, reddedilmiş ama henüz toplanmamış işçileri de sayarak kuruyordu. Artan sayı, sunucunun kabul ettiği tek bağlantıyı ilk 8 KB'ta kapattı. Yeni bağlantı 429 aldı, yaklaşık 0,85 sn kayboldu.
2. **Yeni bağlantı, akan bağlantının hemen arkasındaki parçayı alıyordu.** Bu yüzden akan bağlantı devralma yapamıyor, her 4 MiB'lık parça için yeni istek açıyordu. Bu istekler sunucunun saniyede 2 istek hakkını yiyor, 429 alıyor ve 0,8 sn geri çekiliyordu.
3. **Bitişte reddedilen parça boşta kalıyordu.** Parçalar bitince işini bitiren bağlantı başkasının kalanının yarısını alıyor (çalma). Bu istek 429 alınca çalınan yarıyı kimse okumuyordu, çünkü asıl bağlantının sonu çoktan kısaltılmıştı. Geri çekilme süresi boyunca o alan boşta bekliyordu.

Ayrıca geri kazanılan bağlantı ancak 3 sn ret almazsa kabul sayılıyordu. Bu yüzden her yeni bağlantı yaklaşık 5 sn sürüyordu.

**Değişiklikler** (`src-tauri/src/engine/mod.rs`):

- Emekliye ayırma artık yalnızca akan bağlantıları sayar (`Streaming` sayacı). Hedeften fazla akan bağlantı varsa, fazlası kadar bağlantı kapanır. İsteği hâlâ yanıt bekleyen işçiler hesaba girmez.
- `pick_free`: yeni bağlantı önce kimsenin ilerlemediği boş parçayı alır. Böyle bir parça yoksa, akan bir bağlantının ilerlediği en uzun boş dizinin ortasından başlar. İlk yarı devralma ile aynı istekte okunur.
- `hand_back`: 429 alan, el değmemiş parça hemen önündeki meşgul bağlantıya geri verilir. O bağlantı yeni istek açmadan okumaya devam eder.
- Geri kazanma: deneme bağlantısı akmaya başlar başlamaz kabul sayılır. Sonraki deneme 200 ms sonra gelir. Ret sonrası ilk bekleme 2 sn yerine 1 sn. Retler sürdükçe bekleme yine ikiye katlanır (en çok 30 sn). Hedef artınca bağlantı bir sonraki 200 ms'lik turu beklemeden açılır.

Adım adım tek çalışmalık ölçümler (izlemeli derleme, varsayılan ayar): yalnız "akınca kabul" 10,4 sn sürdü, tek başına işe yaramadı. Emekli düzeltmesi ve `pick_free` ile 6,9 / 6,1 sn. Anında açma ve 1 sn bekleme ile 4,9 / 4,9 / 6,1 sn. `hand_back` ile beş çalışmada 4,7–5,1 sn.

**Ölçümler.** Eski ve yeni derleme aynı oturumda, 3 tekrar, medyan (`docs/segirt/bench/regain2-*-{old,new}.json`):

| Senaryo | Segirt eski | Segirt yeni | aria2 `-x16 -k1M` |
|---|---|---|---|
| İstek sınırlı, varsayılan (64 MiB, 2 istek/sn) | 9,52 sn (9,71 / 8,12 / 9,52) | **5,19 sn** (5,02 / 5,33 / 5,19) | 5,86–5,89 sn |
| İstek sınırlı, 16 sabit | 9,43 sn | **5,02 sn** | — |
| İstek sınırlı, kapalı aralık (`--closed-ranges`) | 10,30 sn | 6,19 sn | — |
| Paylaşılan hat, varsayılan (128 MiB, toplam 20 MiB/sn, 2 istek/sn) | 8,55 sn | 7,18 sn | 6,67–6,72 sn |
| Paylaşılan hat, 16 sabit | 7,80 sn | 7,25 sn | — |
| Normal, varsayılan (128 MiB, bağlantı başına 4 MiB/sn) | 2,62 sn | 2,74 sn | 2,58–2,67 sn |
| Normal, 16 sabit | 2,66 sn | 2,65 sn | — |

İstek sınırlı sunucuda varsayılan indirme 9,5 sn'den 5,2 sn'ye indi ve aria2'yi geçti. Kabul edilen istek sayısı 16'dan 9'a düştü, en çok eşzamanlı bağlantı 4'ten 8'e çıktı. Ret sayısı aynı kaldı (17–18). Bunların çoğu hızlı başlangıçtaki ilk dalgadan geliyor. Paylaşılan hatta da hızlandı. Burada aria2 hâlâ yaklaşık 0,5 sn önde.

Normal senaryodaki 0,12 sn'lik fark için iki derleme aynı sunucuda sırayla 8'er kez çalıştırıldı. Eski derlemenin medyanı 2,47 sn (bir çalışma 2,16 sn), yenisinin 2,48 sn. Fark yok. Tek bağlantılı satırlar üç senaryoda da değişmedi.

Birim testleri: `new_connections_start_where_no_stream_is_headed`, `a_refused_steal_goes_back_to_the_connection_before_it`, `only_connections_beyond_the_target_that_stream_retire`. Devralma testi yeni parça seçimine göre güncellendi.

## Tekrarlamak için

```bash
cargo build --release --example segirt-bench --manifest-path src-tauri/Cargo.toml
```

```bash
node scripts/bench/run.mjs --repeats 3 --size-mib 128 --rate-kib 4096 --latency-ms 40
```

```bash
node scripts/bench/run.mjs --repeats 2 --size-mib 64 --rate-kib 4096 --latency-ms 40 --req-rate 2 --req-burst 2
```

```bash
node scripts/bench/run.mjs --repeats 2 --size-mib 32 --latency-ms 150 --prewarm
```

```bash
node scripts/bench/resume.mjs
```

```bash
node scripts/bench/run.mjs --local --repeats 2 --size-mib 64 --rate-kib 4096 --latency-ms 40 --req-rate 2 --req-burst 2 --ab
```

```bash
node scripts/bench/run.mjs --local --repeats 3 --size-mib 128 --rate-kib 0 --line-kib 20480 --latency-ms 40 --req-rate 2 --req-burst 2
```

```bash
node scripts/bench/run.mjs --internet https://nbg1-speed.hetzner.com/100MB.bin --repeats 1 --ab --pause-s 45
```

```bash
node scripts/bench/run.mjs --internet https://nbg1-speed.hetzner.com/100MB.bin --repeats 1
```

aria2 PATH'te değilse `--aria2 <aria2c.exe yolu>` verin. İnternet testi her çalışmada yaklaşık 500 MB trafik kullanır.
