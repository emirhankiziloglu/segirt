# Segirt

Windows 11 x64 için Türkçe öncelikli indirme yöneticisi. Tarayıcıdan dosyayı devralır, büyük dosyaları birden fazla bağlantıyla tek bir ön tahsisli dosyaya indirir, kesintiden sonra kaldığı yerden güvenle devam eder.

Segirt, [Multron Download Manager](https://github.com/Multron-Community/Multron-Download-Manager) projesinin bir fork'udur. Rust indirme motoru ve Tauri masaüstü altyapısı Multron'dan gelir. Arayüz React ve Material UI ile yeniden yazılmıştır. Ayrıntılar: [NOTICE-SEGIRT.md](NOTICE-SEGIRT.md).

> **Durum:** ilk kullanılabilir sürüm (1.1.0 tabanı). Kurucu ve uzantı imzasızdır. Gerçek Windows ve tarayıcı testlerinin durumu [docs/segirt/TEST-REPORT.md](docs/segirt/TEST-REPORT.md) dosyasındadır. Multron ile özellik eşitliği [docs/segirt/PARITY.md](docs/segirt/PARITY.md) dosyasındadır.

## Neler var

- Kendi Tauri penceresi, Başlat menüsü kısayolu ve sistem tepsisi. Pencere kapanınca indirmeler tepside sürebilir. **Segirt'ten çık** tepsi menüsünde ayrı bir işlemdir.
- Türkçe varsayılan, İngilizce seçenek. Ekranlar, ayarlar, bildirimler, tepsi menüsü, kurucu ve uzantı çevrilidir. Boyut, hız, süre ve tarih seçilen dile göre biçimlenir.
- Kategori klasörleri: Belgeler, Arşivler, Programlar, Videolar, Ses, Görseller, Diğer. Her kategorinin klasörü ve uzantı listesi Ayarlar → Klasörler ve kategoriler bölümünden değişir. Tek bir indirme için klasör elle seçilebilir. Aynı adlı dosyanın üzerine yazılmaz, yeni dosya `rapor (1).pdf` gibi boş bir ad alır.
- Kuyruk: duraklatma, sürdürme, tekrar deneme, kaldırma, öncelik (yüksek/normal/düşük), kuyrukta başa/sona taşıma, zamanlayıcı, eşzamanlı indirme sınırı, başarısızları otomatik tekrar deneme.
- Dosya başına bağlantı tavanı, sunucu başına bağlantı ve hız sınırı, genel hız sınırı.
- Dosyayı veya klasörü açma, tamamlanma bildirimi.
- Uygulama içi güncelleme: yeni sürüm bu deponun GitHub sürümlerinden gelir, yayımlanan SHA-256 ile doğrulanır ve Ayarlar → Hakkında'dan tek tıkla kurulur (kurulu ve portable sürüm; Microsoft Store sürümünü Store günceller).
- Kuyruk bitince uyku, kapatma, yeniden başlatma veya Segirt'ten çıkma. Varsayılan kapalıdır. Segirt 60 saniyelik iptal edilebilir bir geri sayım gösterir. İzlenen bir indirme başarısız olursa veya duraklatılırsa işlem iptal edilir. Windows uygulamaları asla zorla kapatılmaz (`shutdown /s /t 0`, `/f` yok).
- Chrome, Edge ve Firefox uzantısı: sağ tıklama menüsünde **Segirt ile indir**, otomatik devralma, alan adı istisnaları, devralmayı geçici duraklatma. Segirt görevi kabul etmeden tarayıcıdaki indirme iptal edilmez. Segirt kapalıysa uzantı onu başlatır.

## Kurulum

`dist/` klasöründe iki paket üretilir:

- `Segirt-<sürüm>-x64-Setup.exe`: kullanıcı başına kurulum. Yönetici izni gerekmez. Başlat menüsü kısayolu, isteğe bağlı masaüstü simgesi, `.torrent` ve `magnet:` ilişkilendirmesi ve Windows ile başlatma seçenekleri vardır. Kaldırırken ayarlar ve indirme listesi silinmez.
- `Segirt-<sürüm>-x64-portable.zip`: kurulumsuz. NTFS bir klasöre çıkarıp `segirt.exe` dosyasını çalıştırın. Ayarlar programın yanındaki `data` klasöründe tutulur.

Paketler imzasız olduğu için Windows SmartScreen ilk açılışta uyarı gösterebilir. **Ek bilgi → Yine de çalıştır** ile devam edilir. Segirt, Microsoft Edge WebView2 Runtime kullanır. Windows 11'de hazır gelir.

Segirt, Multron'la aynı makinede çalışabilir: uygulama kimliği (`com.segirt.downloadmanager`), ayar klasörü, kurucu kimliği, Native Messaging adı, uzantı kimlikleri ve portlar farklıdır.

## Tarayıcı bağlantısı

Uzantı indirmeleri yalnızca bu bilgisayardaki uygulamaya gönderir (`http://127.0.0.1:6871`). Bir tarayıcı ilk kez bağlandığında Segirt penceresinde **Tarayıcı bağlansın mı?** sorusu çıkar. Onaylanmayan uzantı indirme ekleyemez.

### Chrome ve Edge

1. Segirt'i açın ve **Ayarlar → Tarayıcı** bölümüne gidin. **Uzantılar sayfasını aç** düğmesi doğru tarayıcıyı açar. Elle açmak için Chrome'da `chrome://extensions`, Edge'de `edge://extensions` adresini kullanın.
2. Sağ üstteki **Geliştirici modu** anahtarını açın.
3. **Paketlenmemiş öğe yükle** ile kurulum klasöründeki `browser-extension` klasörünü seçin. Kurulumda yol `%LOCALAPPDATA%\Programs\Segirt\browser-extension`, portatif pakette `Segirt\browser-extension` olur.
4. Uzantı simgesine tıklayın. Segirt penceresindeki bağlantı isteğini onaylayın.

Uzantı kimliği sabittir (`afjdfgobmpjmokondhhiekhkpnniidfa`). Native Messaging kaydı ilk tarayıcı onaylandığında uygulama tarafından `HKCU` altına yazılır. Bu sayede Segirt kapalıyken uzantı onu başlatabilir.

### Firefox

1. `about:debugging#/runtime/this-firefox` sayfasını açın.
2. **Geçici eklenti yükle** ile `browser-extension-firefox\manifest.json` dosyasını seçin.
3. Bağlantı isteğini Segirt'te onaylayın.

Geçici eklenti Firefox kapanınca kaldırılır. Kalıcı kurulum için eklentinin Mozilla tarafından imzalanması gerekir. Segirt'in eklentisi henüz addons.mozilla.org'da yayımlanmadı.

### Mağaza ve imza durumu

| Tarayıcı | Kurulum yolu | Kalıcı dağıtım için gereken |
|---|---|---|
| Chrome | Paketlenmemiş uzantı (geliştirici modu) | Chrome Web Store yayını. Mağaza kendi kimliğini verir, `src-tauri/src/nativehost.rs` içindeki kimlik güncellenmelidir. |
| Edge | Paketlenmemiş uzantı (geliştirici modu) | Microsoft Edge Add-ons yayını, aynı kimlik notu geçerli |
| Firefox | Geçici eklenti | addons.mozilla.org imzası (`segirt@segirt.app`) |

### Uzantı ayarları

Uzantı simgesindeki panelde şunlar bulunur:
- tarayıcı indirmelerini devralma,
- **Devralmayı duraklat** (15 dakika, 1 saat, ben açana kadar),
- **Bu siteden hiç devralma**,
- devralınmayacak alan adları ve dosya türleri,
- en küçük dosya boyutu,
- uygulama portu.

Devralma sırasında tarayıcı indirmesi önce duraklatılır. Segirt görevi kabul ederse iptal edilir. Segirt kapalıysa, bağlantıyı alamazsa veya reddederse indirme tarayıcıda kaldığı yerden sürer. Bu sayede oturum isteyen, POST ile açılan veya `blob:` dosyalar tarayıcıda kalır. Tarayıcıdan gelen çerezler yalnızca o adrese ve kökenine gönderilir. Yönlendirme başka bir alan adına giderse çerez ve `Authorization` başlıkları düşürülür.

## Kaynak koddan derleme

Gereksinimler (Windows 11 x64):

- Rust stable, MSVC hedefi (`rustup default stable`)
- Visual Studio 2022 veya 2026 Build Tools: "C++ ile masaüstü geliştirme" ve Windows 10/11 SDK
- Node.js 22 veya üstü
- Inno Setup 7 (yalnızca kurucu için): `winget install -e --id JRSoftware.InnoSetup.7`

```bash
npm run setup
```

```bash
npm test
```

```bash
npm run dev
```

```bash
npm run build:windows:full
```

- `npm run setup`: kök ve `ui/` bağımlılıklarını kurar.
- `npm test`: uzantının Firefox kopyasını üretir ve Rust testlerini çalıştırır.
- `npm run dev`: arayüzü Vite ile, uygulamayı debug modunda açar.
- `npm run build:windows:full`: optimize release derlemesi, kurucu ve portatif paketi `dist/` klasörüne üretir. `npm run build:windows` daha hızlı ama daha az optimize bir yerel derleme yapar.

Diğer kontroller: `npm --prefix ui run check` (TypeScript) ve `node scripts/ui-i18n-check.mjs` (çevirisi eksik Türkçe metinleri listeler).

Geliştirme derlemesinde kuyruk sonu güç işlemleri gerçekten çalışmaz. Komut yalnızca `power-dryrun.log` dosyasına yazılır. Gerçek komutu debug derlemede denemek için `SEGIRT_POWER_REAL=1` kullanın. Release derlemede simülasyon için `SEGIRT_POWER_DRYRUN=1` kullanın.

### Proje yapısı

| Yol | İçerik |
|---|---|
| `src-tauri/` | Rust: indirme motoru (`engine/`), kuyruk ve kategoriler (`manager*.rs`), tarayıcı köprüsü (`bridge.rs`, `nativehost.rs`), tepsi, ayarlar |
| `ui/` | React + Material UI arayüzü. Tema `ui/src/theme.ts` dosyasında |
| `extension/` | Chrome/Edge uzantısı. Firefox kopyası `scripts/extension-builds.mjs` ile üretilir |
| `lang/` | `tr.ini` ve `en.ini`. Anahtar İngilizce metnin kendisidir |
| `installer/windows/segirt.iss` | Inno Setup kurucusu |
| `scripts/bench/` | Tekrarlanabilir indirme kıyaslaması (Segirt motoru ve aria2) |
| `docs/segirt/` | Başlangıç kaydı, upstream haritası, referans motor incelemesi, ölçümler, test raporu |

## Ölçümler

Aynı Windows makinesinde Segirt motoru ve aria2 1.37 karşılaştırıldı. Yöntem, senaryolar ve tüm sonuçlar [docs/segirt/PERFORMANCE.md](docs/segirt/PERFORMANCE.md) dosyasındadır. IDM bu makinede kurulu olmadığı için ölçülmedi.

## Lisans

GNU General Public License sürüm 3 veya sonrası ([LICENSE](LICENSE)). UnRAR için ek izin: [LICENSE-EXCEPTION.md](LICENSE-EXCEPTION.md). Üçüncü taraf bileşenler: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

"Multron" adı ve logosu Multron Community'ye aittir. Segirt kendi adını ve logosunu kullanır ve Multron Community ile bağlantılı değildir.

---

**English:** Segirt is a Turkish-first download manager for Windows, forked from Multron Download Manager (Rust engine, Tauri shell) with a new React + Material UI interface. Build with `npm run setup` then `npm run build:windows:full`. See the sections above for the browser extension setup (Chrome/Edge: load unpacked `browser-extension`; Firefox: temporary add-on from `browser-extension-firefox`).
