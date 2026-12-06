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

**Önerilen sonraki iyileştirme:** reddedilen veya biten bir bağlantının sahipsiz bitişik aralığını, aynı aralığın hemen önünde akan bağlantıya devretmek. Bunun için açık uçlu ya da genişletilebilir aralık istekleri gerekir. Ölçüm hedefi: bu senaryoda 6 sn civarı ve 10'dan az istek, normal senaryoda gerileme yok.

## 5. Gerçek internet (Hetzner hız testi dosyası, 100 MB, tek tekrar)

`bench/internet-before.json`, `bench/internet-after.json`. Sunucu ani isteklere 429 dönüyor ve sınırı zamana göre değişiyor. Önceki istekler bir sonraki çalışmayı etkiliyor. Bu yüzden sayılar gösterge niteliğinde.

| Araç | Önce | Sonra (bkz. not) |
|---|---|---|
| Segirt, tek bağlantı | 6,9 sn, 14,5 MiB/sn | 10,6 sn, 9,4 MiB/sn |
| aria2 `-x1` | 6,1 sn, 16,3 MiB/sn | 7,6 sn, 13,2 MiB/sn |
| Segirt, varsayılan paralel | 75,8 sn, 1,3 MiB/sn | 153 sn |
| Segirt, 16 sabit | 95,5 sn, 1,0 MiB/sn | 188 sn |
| aria2 `-x16` | 429 ile başarısız | 5,9 sn, 17 MiB/sn |

**Not:** "Sonra" satırları, sonradan geri alınan ilk 429 denemesiyle (genel soğuma) ölçüldü. Dağıtılan motor bu sunucuda "Önce" satırlarındaki Multron davranışını gösterir. Sunucu kısıtladığında Segirt'in paralel modu tek akıştan belirgin şekilde yavaş kalıyor. Bölüm 4'teki önerilen iyileştirme bu davranışı da hedefliyor. O zamana kadar bu tür sunucular için Ayarlar → Bağlantı ve hız → Sunucu başına sınırlar bölümünde sunucuya 1-2 bağlantı tanımlamak en hızlı sonucu verir.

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
node scripts/bench/run.mjs --internet https://nbg1-speed.hetzner.com/100MB.bin --repeats 1
```

aria2 PATH'te değilse `--aria2 <aria2c.exe yolu>` verin. İnternet testi her çalışmada yaklaşık 500 MB trafik kullanır.
