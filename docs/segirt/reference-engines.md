# Referans motor incelemesi

İnceleme tarihi: 2026-12-06. Tüm depolar yalnızca kaynak okunarak incelendi. Hiçbiri derlenmedi veya çalıştırılmadı. Satır numaraları aşağıdaki commit'lere aittir.

## Lisans ve commit

| Proje | Commit | Lisans | Segirt'e (GPL-3.0-or-later) kod alınabilir mi? |
|---|---|---|---|
| rdm | `86888b4ba0f39d8ccec849eac1112eca5c3cb487` | LICENSE dosyası yok, Cargo.toml'da lisans alanı yok. README yalnızca XDM'e atıf yapıyor. | Hayır. Yalnızca davranış referansı. |
| webcraft | `d0ebbb6ae45c8296cba28606092e20c608909734` | Cargo.toml'da `license = "MIT"`, LICENSE dosyası ve telif sahibi yok. | Belirsiz. Yalnızca davranış referansı. |
| rget-cli 0.3.3 | `4cc0e47baf78251fa436124af8528de5e87ef156` (crate içindeki VCS kaydı) | MIT, "Copyright (c) 2026 Cesar Ferreira" | Evet, atıfla. |
| KGet | `12929c61c0c1db20111496f9596f5b91959cb433` | MIT, "Copyright (c) 2025 Davi Moreira Fuzatto" | Evet, atıfla. |
| aria2 | `9e7273583f83e881e3ec067b523ba88724088d2f` | GPLv2 metni, dosya başlıkları "or (at your option) any later version" (yalnız SegmentMan.cc kontrol edildi) | Başlığında "or later" olan dosyalar için evet. Her dosyanın başlığı ayrıca kontrol edilmeli. |

**Segirt'e doğrudan kod alınmadı.** Aşağıdaki iyileştirmeler gözlemlenen davranıştan hareketle Segirt'in kendi kodu olarak yazıldı.

## Bulgular

### rdm (yalnızca davranış)
- `rdm_core/src/downloader/segment_grabber.rs` `probe_url` (s.20-70): tek `GET Range: bytes=0-0` ile 206/200, `Content-Range` boyutu, `Content-Disposition` adı, tür ve Last-Modified okunuyor. HEAD yok.
- `strategy/multipart_download_strategy.rs` `create_segments` (s.250-335): en büyük parçayı bağlantı sayısına (en çok 8) ulaşana kadar ikiye bölüyor. En küçük parça 256 KiB. Bölme yalnızca başta yapılıyor, çalışma sırasında yeniden bölme yok.
- Her bölme adımında her parça için gerçek bir aralıklı GET atılıyor (`probe_segment`, s.392-421). 8 bağlantıda yaklaşık 35 gereksiz istek.
- Sürdürmede uzak dosya doğrulanmıyor (Last-Modified saklanıyor ama karşılaştırılmıyor, ETag/If-Range yok).
- Parça başına geçici dosya, sonunda birleştirme. Veri diske iki kez yazılıyor.
- 429/503 dahil her hata 200/400/800 ms ile 3 kez deneniyor, `Retry-After` okunmuyor.
- **Segirt için:** dosya adı ve boyutu tek 0-0 isteğiyle önceden almak yararlı. Her bölmede deneme isteği atma yaklaşımı alınmamalı.

### webcraft (yalnızca davranış)
- `src/engine.rs` `prewarm()` (s.1464): kullanıcı ekleme penceresindeyken aralık yoklamasını yapıp başlıkları 120 sn önbelleğe alıyor (`PREWARM_TTL`). Onaylandığında yoklama turu zaten ödenmiş oluyor. HTML oturum sayfaları önbelleğe alınmıyor.
- `probe()` (s.1660-1750): 200 gelirse gövde atılmadan tek akış olarak kullanılıyor. En kötü durumda iki istek.
- `try_claim_or_split_t` (s.1109-1160): boşta kalan işçi bekleyen parçayı alıyor. Bekleyen yoksa en uzun kuyruğu olan aktif parçayı ikiye bölüyor, iki yarı da en az 4 MiB.
- `ConcurrencyGate` (s.665-780): ilk 429'da sınır o anda 206 ile akan bağlantı sayısına kilitleniyor, 4 temiz tamamlamadan sonra bir yuva geri kazanılıyor. `Retry-After` saniye cinsinden okunuyor (1-60 sn).
- Sürdürme: url/state_key, toplam boyut ve ETag eşitliği. If-Range yok.
- **Segirt için:** yoklama önbelleği ve 429'da bağlantıyı öğrenilen sınıra düşürme en yararlı iki fikir.

### rget-cli (MIT)
- `src/file.rs` `preallocate` (s.58) `set_len`, `write_at` (s.67) ofset bazlı yazma. Geçici parça ve birleştirme yok.
- `src/storage.rs` (s.232-296): SQLite `downloads` ve `ranges` tabloları, WAL ve `synchronous=FULL`. Önce veri diske senkronlanıyor, sonra ilerleme tek işlemde kaydediliyor (`commit_progress`, s.534, 500 ms aralık).
- `src/resume.rs` `validate` (s.57-130): boyut, güçlü ETag, Last-Modified sırası. Zayıf ETag kanıt sayılmıyor. `http.rs` `get_range` (s.384-460) `If-Range` gönderiyor. Koşullu aralığa 200 cevabı dosyanın değiştiği anlamına geliyor.
- `http.rs` `probe_priming` (s.197): ilk aralıklı GET aynı zamanda yoklama, gövdesi ilk parça oluyor.
- `scheduler.rs` `chunk_size` (s.57): toplam/bağlantı, 4-128 MiB arası. Doküman yorumuna göre bağlantı başına 4 aralık 200 ms gecikmede 2,5 kat yavaşlatmış.
- `split_locked` (s.290-370): yalnızca kuyruk ≥ 8 MiB ise ve bölme noktası yazma konumunun en az 4 MiB önündeyse bölüyor.
- **Segirt için:** tek ön tahsisli dosyaya ofset bazlı yazma birleştirme maliyetini kaldırır. `If-Range` ile sürdürme doğrulaması doğru yöntem.

### KGet (MIT)
- Kütüphane `advanced_download`, `jobs`, `queue`, `runner`, `daemon` modüllerini dışa veriyor (lib.rs s.94-122). CLI ve GUI aynı motoru sarıyor.
- `src/advanced_download.rs` `probe` (s.310-370): önce HEAD, yetersizse `GET Range: bytes=0-0`.
- `Scheduler::next` (s.1226-1300): önce sahipsiz aralık, yoksa tahmini bitişi en uzun aralığı ikiye bölme. Aralık en az 1 sn akıyor olmalı ve kalan süresi en az 2 sn olmalı. Yarılar en az 512 KiB.
- Ön tahsisli `.part` dosyası, `write_all_at`, JSON durum dosyası (tmp + rename), sonunda `sync_all` ve yeniden adlandırma.
- `ResumeState::is_consistent` (s.227): parçalar 0..toplam aralığını tam kaplamalı. 200 veya 416 cevabı `RangeNotHonored` hatası, kısmi dosya silinip tek akışa dönülüyor.
- **Segirt için:** ETA tabanlı bölme kuralı ve parça kaplama tutarlılık kontrolü.

### aria2 (GPL-2.0-or-later)
- Yoklama isteği yok. İlk istek düz GET, boyut öğrenilince `min(parça, split) - 1` ek bağlantı açılıyor (RequestGroup.cc s.827-844).
- `--split` varsayılan 5, `--max-connection-per-server` varsayılan 1 (1-16), `--min-split-size` varsayılan 20M. 40 MB'tan küçük dosya tek bağlantıyla iner.
- ETag veya If-Range yok. Sürdürme `.aria2` kontrol dosyası ve Content-Range/uzunluk kontrolüyle.
- `--file-allocation` varsayılan `prealloc`, 5 MB altı dosyalar ayrılmıyor. Tek dosyaya yerinde yazma.
- 502/503 yalnızca `--retry-wait` > 0 ise deneniyor. `Retry-After` desteklenmiyor. 429 özel olarak ele alınmıyor.
- **Segirt için:** sıfır yoklama isteği ve sunucu başına bağlantı sınırı. Kıyaslamada `-x16 -s16 -k1M` gibi açık parametrelerle çalıştırılmalı.

## Karşılaştırma

| Motor | Bölme tetikleyicisi | En küçük bölme | Yoklama isteği | Sürdürme doğrulayıcısı | Disk stratejisi |
|---|---|---|---|---|---|
| rdm | Başta sabit ikiye bölme, en çok 8 | 256 KiB | 1 + yaklaşık 35 | Yok | Parça dosyaları + birleştirme |
| webcraft | Boştaki işçi en uzun kuyruğu böler | 4 MiB | 1 (2'ye kadar), 120 sn önbellek | ETag + boyut + url | Parça dosyaları + birleştirme |
| rget-cli | Kuyruk ≥ 8 MiB | 4 MiB | 1 (ilk GET yoklama) | Boyut, güçlü ETag, Last-Modified, If-Range | Ön tahsisli tek dosya, SQLite |
| KGet | En uzun ETA (1 sn / 2 sn eşik) | 512 KiB | 1-2 | URL, boyut, ETag, Last-Modified, If-Range | Ön tahsisli `.part`, JSON |
| aria2 | İlk cevaptan sonra split-1 bağlantı | 20 MiB | 0 | Content-Range/uzunluk | Tek dosya, prealloc |

## Doğrulanmayanlar
- rdm sunucu kimlik doğrulaması ve uzantı kodu, XDM lisansı.
- webcraft tarayıcı yakalama kodu.
- KGet yeniden deneme sayısı ve geri çekilme değerleri.
- aria2 `.aria2` kontrol dosyası biçimi ve checksum kodu.
- Kontrol edilenler dışındaki dosya başlıkları.
