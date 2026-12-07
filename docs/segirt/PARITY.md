# Multron ile özellik eşitliği

Tarih: 2026-12-06. Hedef: Segirt'in arayüzü Multron'un arayüzündeki her özelliği en az onun kadar sunsun.

Multron'un Svelte arayüzü (`main:frontend/src`, yaklaşık 12.000 satır) React + Material UI'ya taşındı. Arka uç (Rust motoru, yaklaşık 150 Tauri komutu) zaten ortaktı; eksik olan, bu komutları kullanan ekranlardı. Taşımadan önce Multron'da olup Segirt arayüzünde hiç kullanılmayan **95 komut** ve **180'den fazla ayar** vardı.

## Ne taşındı

| Alan | Multron kaynağı | Segirt dosyası |
|---|---|---|
| Ayarlar: 33 bölüm, arama, gruplar | `SettingsView.svelte` (2.875 satır) | `ui/src/components/SettingsView.tsx`, `components/settings/*` |
| İndirme listesi: çoklu seçim, toplu işlemler, satır menüsü, sürükle-bırak dışarı, etiketler, uyarılar | `DownloadItem`, `DownloadList` | `components/DownloadTable.tsx` |
| Ayrıntılar paneli: HTTP, medya ve torrent sekmeleri, parçalar, eşler, izleyiciler, olay kaydı | `DetailsPane`, `TorrentTabs` | `components/DetailsDrawer.tsx`, `components/details/*` |
| Arşiv tarayıcı, oynatma, torrent oluşturma, notlar ve etiketler | `ArchiveBrowser`, `PlaybackDialog`, `CreateTorrentModal`, `NotesPanel` | `components/details/*` |
| Yeni görev: bağlantı, medya (yt-dlp kalite seçimi), torrent (dosya seçimi), seçenekler | `NewTaskModal` (632 satır) | `components/AddForm.tsx`, `components/add/*` |
| Toplu ekleme, uzantı kurulum sihirbazı, eşleştirme, kopya uyarısı, CAPTCHA paneli, pencere içi bildirimler | `BatchModal`, `ExtensionSetup`, `Dialogs` | `components/PendingHost.tsx`, `components/add/*` |
| Sorma, bildirim ve onay pencereleri | `AskApp`, `NoticeApp`, `ConfirmApp` | `ui/src/windows/*` |
| Bağlantı yakalayıcı | `LinkGrabberView`, `grabber.svelte.ts` | `components/pages/LinkGrabber.tsx`, `pages/grabber/*` |
| RSS ve podcast | `RssView` | `components/pages/Rss.tsx` |
| İstatistik, geçmiş, hız grafiği | `StatsView`, `HistoryView`, `SpeedGraph` | `components/pages/*`, `components/SpeedGraph.tsx` |
| Yan menü (düzen, gizleme, sağ tık menüsü, özel kategoriler, etiketler), üst çubuk, komut paleti (Ctrl+K) | `Sidebar` (672 satır), `Header`, `CommandPalette` | `components/Sidebar.tsx`, `Toolbar.tsx`, `CommandPalette.tsx` |
| Görünüm motoru: vurgu rengi, arka plan resmi, köşeler, animasyon, Windows pencere malzemesi | `lib/theme.ts`, `wallpaper.ts` | `ui/src/appearance.ts`, `main.tsx` |
| Genel davranışlar: bitiş ve hata sesi, indirme başına olay kaydı, hız örnekleri, CAPTCHA uyarısı, disk alanı | `store.svelte.ts` | `ui/src/lib/store.ts` |
| Durum çubuğu: kaplumbağa (alternatif hız), "Tam hız", Tor, bekleyen CAPTCHA | `StatusBar` | `components/StatusBar.tsx` |

## Bilerek alınmayanlar

- **Multron Cloud taraması, karantina ve tarama geçmişi:** servis Segirt için yok (`cloudscan::SERVICE_AVAILABLE=false`).
- **Uygulamanın kendini güncellemesi:** Segirt'in imzalı bir sürüm kanalı yok (`SELF_UPDATE=false`). yt-dlp, FFmpeg ve Deno güncellemeleri duruyor.
- **Mozilla mağazası ve XPI kurulumu:** uzantı henüz imzalı değil.
- **Türkçe ve İngilizce dışındaki diller.**

**Kod tabanından da kaldırıldı (2026-12-06):** Yukarıdaki iki özelliğin kodu hiç çalışmadığı için tamamen silindi. Kaldırılanlar:
- **Multron Cloud:** tarama, karantina, tarama geçmişi ve şifreli arşiv yardımcısı.
- **Uygulamanın kendini güncellemesi.**
- **Linux paket kodu:** Flatpak, Snap ve AUR.
- **Portatif sürümün kendi dosyalarını değiştirme kodu.**

Sonuç:
- **Silinen kod:** toplam yaklaşık 7.500 satır ve iki Rust bağımlılığı.
- **Boyut:** kurucu 12,2 MB'tan 11,5 MB'a, `segirt.exe` 44,2 MB'tan 42,5 MB'a indi.
- **Davranış:** değişmedi. Eski `downloads.json` ve `settings.json` dosyaları sorunsuz açılıyor.
- **Korunan yerel kontroller:** uzantısı değiştirilmiş program tespiti ve Windows antivirüs taraması.

**Ürün kararıyla kaldırıldı (2026-12-07):**
- **Rus özel torrent izleyicileri (rutracker, nnmclub, rutor):** uzantının bu sitelere kullanıcının çerezleriyle istek attığı "tarayıcı işleri" de birlikte kaldırıldı.
- **Torrent arama sayfası:** Torrents-CSV ve İnternet Arşivi araması.
- **Torrenti inerken izleme ve akış:** yerel `/play` ve `/stream` adresleri ile uzantıdaki izleme penceresi.

Nedenler: Türk kullanıcıya hitap etmiyorlardı, korsanlık algısı yaratıyorlardı ve gereksiz bir saldırı yüzeyi açıyorlardı. Torrent indirme, herkese açık izleyici listeleri ve RSS duruyor.

**Sadeleştirildi:**
- **Click'n'Load:** varsayılan olarak kapalı. Kapalıyken 9666 portu artık hiç dinlenmiyor; önceden ayar kapalıyken de açıktı.
- **Görünüm ayarları:** görsel karşılığı olmayan 13 efekt anahtarı kaldırıldı.

## Segirt'in Multron'dan farklı kararları

- Güç işlemi zorla kapatma yapmıyor; 60 saniyelik iptal edilebilir geri sayım var.
- Pencere şeffaflığı varsayılan olarak kapalı. Multron'da açıktı; Segirt'in tasarlanan görünümü opak.
- Kategori klasörleri varsayılan olarak açık.
- Bir ekran hata verirse yalnızca o ekran bir hata mesajı gösterir. Bütün pencere boşalmaz: `components/ErrorBoundary.tsx`.
- Arayüz durumu tek bir önbellekli seçici üzerinden okunuyor (`lib/useSelector.ts`). Bu, taşıma sırasında bulunan sonsuz döngü hatasını kalıcı olarak önlüyor.

## Doğrulama

| Kontrol | Sonuç | Tür |
|---|---|---|
| TypeScript tip kontrolü (`npm --prefix ui run check`) | Hatasız | — |
| Türkçe çeviri kontrolü (`scripts/ui-i18n-check.mjs`) | 1.501 metnin hepsinin karşılığı var | — |
| Arayüz derlemesi | Hatasız | — |
| Tüm sayfalar (indirmeler, görünümler, bağlantı yakalayıcı, RSS, torrent arama, istatistik, geçmiş, torrent oluşturma) | Konsol hatası olmadan açıldı | Kontrollü: tarayıcıda, sahte arka uç ve gerçek varsayılan ayarlarla |
| 33 ayar bölümünün tamamı | Hepsi açıldı, hiçbiri yer tutucu değil, hata sınırına düşen yok | Aynı |
| Rust testleri | Bkz. TEST-REPORT.md | Kontrollü |

Kontrol sırasında bulunup düzeltilen hatalar:
1. **Sonsuz döngü.** Liste ya da nesne üreten seçiciler, React'te pencereyi tamamen boşaltan bir döngüye yol açıyordu. Seçici önbelleği ile düzeltildi.
2. **Tek ekran bütün uygulamayı düşürüyordu.** Bir ekrandaki `null` veri tüm pencereyi boşaltıyordu. Hata sınırı eklendi.
3. **Multron'un genel davranışları eksikti.** Bitiş sesi, pencere içi bildirimler, olay kaydı ve CAPTCHA uyarısı ilk React arayüzünde yoktu. Uygulama durumuna eklendi.

**Henüz doğrulanmayanlar:** yeni ekranlar gerçek uygulamada, gerçek arka uçla tek tek tıklanarak denenmedi (ekran kontrolü izni yok). Sahte arka uç bazı komutlara `null` döndüğü için bazı veri akışları yalnızca kod okumasıyla kontrol edildi. Gerçek tarayıcı uzantı testi kullanıcıyı bekliyor.

## Bilinen eksikler ve sonraki adımlar

- ~~Satırdan kategoriye sürükleme~~: yapıldı. Satır pencere içinde bir kategoriye bırakılınca o kategoriye taşınıyor, pencere dışına sürüklenince dosya olarak çıkıyor.
- ~~İki oynatma penceresi~~: yapıldı, tek pencere kaldı.
- **Görsel efekt anahtarları:** görünümdeki "efektler" anahtarlarının çoğu (arka plan ışığı, kart hareketi ve benzerleri) kaydediliyor, ama Segirt arayüzünde karşılık gelen bir animasyon yok. Yalnızca "açılış animasyonları" ve hareketi kapatma etkili. Bilinçli olarak sade bırakıldı.
- **Anında kaydedilen torrent ayarları:** torrent ayarları her değişiklikte hemen kaydediliyor. Multron'da "Kaydet" düğmesi vardı. Motorun port gibi değişikliklerde yeniden başlaması hızlı, ama gerçek uygulamada denenmeli.
- **Kurulum sihirbazı düğmesi:** Ayarlar → Tarayıcı'da Multron'daki "Kurulum sihirbazını aç" düğmesi yok. İlk açılıştaki sihirbaz ve tarayıcı başına kurulum düğmeleri var.

## Multron'un ötesine geçecek özellik adayları

1. ~~**İstek sınırlayan sunucular:** bitişik aralığı devralma.~~ **Yapıldı (2026-12-06):** gerçek sunucuda paralel indirme 120 sn'den 8,8 sn'ye indi. Bkz. PERFORMANCE.md bölüm 6.
2. **Sunucudan öğrenme:** 429 dönen sunucu için bağlantı sınırını otomatik öğrenip kalıcı kural oluşturma.
3. ~~**Adlı kuyruklar**~~ **Yapıldı (2026-12-06):** Ayarlar → Kuyruk ve zamanlama → Kuyruklar. Her kuyruğun kendi eşzamanlı indirme sayısı, başlama ve durma saatleri ve günleri var. Ana kuyruk eski ayarlarla aynen çalışıyor.
   - **Kuyruk dışında kalanlar:** kuyruğu olmayan indirmeler ana kuyrukta kalıyor. Silinen bir kuyruğun indirmeleri ana kuyruğa dönüyor.
   - **İndirmeyi kuyruğa koyma:** satır menüsünden, toplu seçim çubuğundan, yan menüye sürükleyerek ya da eklerken kuyruk seçerek.
   - **Kuyruk görünümü:** yan menüde kuyruk seçilince "Kuyruğu başlat" ve "Kuyruğu durdur" düğmeleri çıkıyor.
   - **Kontrol:** arka uç birim testleri ve tarayıcıda arayüz akışı. Zamanlayıcının gerçek saatte tetiklenmesi gerçek uygulamada denenmedi.
4. ~~**Site tarayıcı**~~ **Yapıldı:** Bağlantı yakalayıcı → Site tarayıcı. Bir başlangıç sayfasından 1-5 seviye derine iniyor. Taranacak sayfa sayısına üst sınır koyulabiliyor, aynı sitede ya da aynı klasör altında kalınabiliyor, dosyalar türe göre süzülebiliyor. Bulunanlar bağlantı yakalayıcıya düşüyor. Tarama mantığı sahte bir sitede denendi; gerçek bir sitede denenmedi.
5. **Kotalı bağlantı modu:** günlük veya aylık veri sınırı, Windows'ta ölçülü bağlantıyı algılama.
6. **Bulut paylaşım bağlantıları:** Google Drive, MEGA, Dropbox, MediaFire, Pixeldrain ve GitHub Multron'dan beri destekleniyordu. **OneDrive eklendi:** kişisel bağlantılar paylaşım API'si üzerinden, iş ve okul (SharePoint) bağlantıları `download=1` ile çözülüyor. Gerçek bir OneDrive bağlantısıyla denenmedi. API dosyayı vermezse bağlantı tarayıcıya bırakılıyor.
7. **Otomatik doğrulama:** indirmenin yanındaki `.sha256` veya `.md5` dosyasıyla kendiliğinden doğrulama.
