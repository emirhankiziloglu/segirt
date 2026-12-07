# Microsoft Store listing text (Segirt app)

As entered in Partner Center > Store listings on 2026-12-07. The browser-extension texts are in `store/listing/`.

Memory claim: measured on 2026-12-07 with the app running: `segirt.exe` (the Rust engine) about 52 MB working set, 14 MB private. The UI window (WebView2) uses more while it is open, so the texts speak of the download engine, not the whole app.

## Türkçe (tr-TR)

### Açıklama

Segirt, Windows için hızlı ve sade bir indirme yöneticisidir. Rust ile yazıldı: indirme motoru arka planda yalnızca birkaç on MB bellek kullanır, büyük dosyaları birden çok bağlantıyla indirirken bile bilgisayarı yormaz.

Neler yapar:
- Çok bağlantılı hızlı indirme. Bağlantı sayısını kendisi ayarlar, bağlantı sınırı koyan sunucularda kabul edilen sayıyı hatırlar.
- Kesilen indirmeleri kaldığı yerden sürdürür, bilgisayar kapansa bile.
- Chrome, Edge, Firefox, Brave ve Opera GX uzantısıyla tarayıcıdaki indirmeleri devralır. Pencereler kullandığın tarayıcının görünümüne uyar.
- Video ve ses indirme (yt-dlp ile), torrent ve magnet bağlantıları.
- Kuyruklar ve zamanlayıcı: indirmeleri gece başlat, istediğin saatte durdur.
- Yavaş mod: görüntülü görüşme ya da oyun sırasında tek tıkla hızı sınırla, süre dolunca tam hıza dönsün.
- Kotalı bağlantıda (telefon hotspot'u) ve aylık indirme sınırı dolunca indirmeleri kendiliğinden duraklatır.
- Büyük dosyaların SHA-256 özetini sunucuda yayımlanmışsa bulur ve dosyayı doğrular.
- Telefona gönder: biten dosyayı QR kodla aynı Wi-Fi'deki telefonuna aktar.
- Dosyaları türüne göre klasörlere ayırır, indirmeler bitince bilgisayarı kapatabilir veya uyku moduna alabilir.

Hesap, reklam ya da telemetri yok. İndirme listen ve ayarların yalnızca bilgisayarında kalır.

### Kısa açıklama

Rust ile yazılmış, hızlı ve az bellek kullanan bir Windows indirme yöneticisi. Çok bağlantılı indirir, kaldığı yerden sürdürür, tarayıcınla çalışır.

### Özellikler

- Rust ile yazıldı: hızlı, indirme motoru az bellek kullanır
- Büyük dosyaları birden çok bağlantıyla indirir, kaldığı yerden sürdürür
- Chrome, Edge, Firefox, Brave ve Opera GX uzantısıyla çalışır
- Video, ses, torrent ve magnet indirme
- Kuyruk, zamanlayıcı ve tek tıkla yavaş mod
- Kotalı bağlantıda ve aylık sınırda kendiliğinden durur
- SHA-256 doğrulama ve QR kodla telefona gönderme
- Hesap, reklam ve telemetri yok

### Arama terimleri

indirme yöneticisi, download manager, video indir, torrent, magnet, hızlandırıcı, segirt

### Telif

© 2026 Emirhan Kızıloğlu

## English (en-US)

### Description

Segirt is a fast, simple download manager for Windows. It is written in Rust: the download engine runs in the background on just a few tens of MB of memory, and stays light even while it downloads large files over many connections.

What it does:
- Fast multi-connection downloads. Segirt picks the number of connections itself and remembers how many a server accepts when it limits them.
- Resumes interrupted downloads where they stopped, even after a restart.
- Takes over browser downloads with the Chrome, Edge, Firefox, Brave and Opera GX extension. Its windows match the look of the browser you use.
- Video and audio downloads (through yt-dlp), torrents and magnet links.
- Queues and a scheduler: start downloads at night, stop them at a set time.
- Slow mode: limit the speed with one click during a call or a game, and go back to full speed when the time is up.
- Pauses downloads by itself on a metered connection (a phone hotspot) and when the monthly download limit is reached.
- Finds a published SHA-256 for large files on the server and verifies the file.
- Send to phone: move a finished file to your phone on the same Wi-Fi with a QR code.
- Sorts files into folders by type, and can shut down or sleep the PC when downloads finish.

No account, ads or telemetry. Your download list and settings stay on your computer.

### Short description

A fast, lightweight download manager for Windows, written in Rust. Multi-connection, resumable downloads that work with your browser.

### Product features

- Written in Rust: fast, with a download engine that uses little memory
- Multi-connection downloads that resume where they stopped
- Works with the Chrome, Edge, Firefox, Brave and Opera GX extension
- Video, audio, torrent and magnet downloads
- Queues, scheduler and one-click slow mode
- Pauses by itself on metered connections and at a monthly limit
- SHA-256 verification and send-to-phone with a QR code
- No account, ads or telemetry

### Search terms

download manager, downloader, video downloader, torrent, magnet, download accelerator, segirt

### Copyright

© 2026 Emirhan Kızıloğlu
