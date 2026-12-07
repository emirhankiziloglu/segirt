# Microsoft Store (MSIX) yayın rehberi

Bu rehber, Segirt'i Partner Center üzerinden Microsoft Store'a yüklemek için adım adım yapılacakları anlatır. Paketi yerelde üretmek, hesap açmadan yapılabilir. Hesap, ad rezervasyonu, yükleme ve gönderim sizin işinizdir.

İlgili dosyalar:

| Dosya | Ne işe yarar |
|---|---|
| `packaging/msix/AppxManifest.xml` | Paket bildirimi (şablon). Üstündeki yorum, her kararın Microsoft belge bağlantısını verir |
| `packaging/msix/identity.json` | Partner Center'dan gelen kimlik değerleri (şimdilik yer tutucu) |
| `packaging/msix/Assets/` | Kutucuk ve logo PNG'leri (`branding/segirt-mark.svg` kaynaklı, `node scripts/build-msix.mjs --assets` ile yeniden üretilir) |
| `scripts/build-msix.mjs` | `npm run store:msix` |
| `src-tauri/src/packaged.rs` | Paket kimliğini algılar, Windows ile başlatmayı StartupTask ile yönetir |

## 1. Uygulama adını rezerve edin

1. https://partner.microsoft.com/dashboard adresinde geliştirici hesabınızla oturum açın (bireysel veya şirket hesabı, tek seferlik kayıt ücreti vardır).
2. Apps and games > New product > MSIX or PWA app. Adı **Segirt** olarak rezerve edin. Ad başkasında ise farklı bir ad gerekir (Segirt başka bir ad alırsa `displayName` ve listeleme metinleri de değişir).
3. Product management > Product identity sayfasını açın. Üç değer lazım: `Package/Identity/Name`, `Package/Identity/Publisher` (CN=... ile başlar) ve `Package/Properties/PublisherDisplayName`.

## 2. identity.json dosyasını doldurun

`packaging/msix/identity.json` içindeki üç alanı o değerlerle değiştirin:

```json
{
  "identityName": "12345Emirhan.Segirt",
  "publisher": "CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX",
  "publisherDisplayName": "Emirhan Kızıloğlu",
  "displayName": "Segirt"
}
```

Değerler yer tutucuyken `npm run store:msix` anlamlı bir hata verip durur.

## 3. Derleyin

```
export PATH="$USERPROFILE/.cargo/bin:$PATH"
npm run store:msix -- --build
```

`--build`, optimize release derlemesini (`tauri build --no-bundle`) yapar. Yalnızca paketlemek için `npm run store:msix` yeter, ancak `src-tauri/target/release/segirt.exe` güncel olmalıdır (betik, exe kaynak koddan eskiyse uyarır). Çıktı: `dist/store/segirt-<sürüm>-x64.msix`. Sürüm `1.1.0.0` biçimindedir, son hane Store için hep 0 kalır.

Paketi imzalamanız gerekmez, Store gönderimde kendisi imzalar (https://learn.microsoft.com/en-us/windows/msix/package/signing-package-overview, "Microsoft Store distribution" satırı).

Uzantı paketleri için ayrıca `npm run store:extensions` (bkz. `store/listing/README.md`).

## 4. Yükleyin

1. Ürün sayfasında Start your submission.
2. Pricing and availability: ücretsiz, pazarlar (Türkiye ve istediğiniz diğerleri).
3. Properties: kategori **Utilities & tools** (Yardımcı programlar), gizlilik politikası adresi (bölüm 8).
4. Age ratings: bölüm 7.
5. Packages: `segirt-<sürüm>-x64.msix` dosyasını sürükleyin. Partner Center, kimliğin rezervasyonla eşleştiğini denetler (eşleşmezse hata verir: identity.json yanlış).
6. Store listings: Türkçe ve İngilizce, bölüm 6'daki metinler ve ekran görüntüleri.
7. Submission options: kısıtlı yetenek gerekçeleri (bölüm 5) ve test notları (bölüm 9).
8. Submit to the Store. Sertifikasyon genellikle 1 ila 3 iş günü sürer, kısıtlı yetenekler süreyi uzatabilir.

## 5. Kısıtlı yetenek gerekçeleri (Submission options > Restricted capabilities)

Paket iki kısıtlı yetenek bildirir. Partner Center, paketi yüklediğinizde bunları algılar ve her biri için açıklama ister (https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/app-capability-declarations#restricted-capability-approval-process). İngilizce kopyalanacak metinler:

**runFullTrust**

> Segirt is a desktop download manager written in Rust (a Win32 executable with a WebView2 user interface). It is packaged as a full-trust desktop app because it needs normal Win32 access: it writes downloaded files to the user's chosen folders, opens files and folders in Explorer, shows a tray icon, shuts down or suspends the PC only when the user explicitly enables the "after queue" action, and starts helper tools (yt-dlp, ffmpeg) that the user chooses to download. It does not run elevated.

**unvirtualizedResources**

> Segirt works with a companion browser extension (Chrome Web Store, Microsoft Edge Add-ons, Firefox Add-ons). The extension can start the Segirt app through Native Messaging. Browsers locate a native messaging host only through a registry key under HKEY_CURRENT_USER\Software\<browser vendor>\NativeMessagingHosts\com.segirt.downloadmanager, which points to a JSON manifest file. That registration must be visible to other processes (the browsers) and the JSON file must be readable by them, which package virtualization of HKCU and AppData would prevent. We therefore use the narrow Windows 11 declarations: only those six registry keys (Chrome, Chromium, Edge, Brave, Vivaldi, Mozilla) and only the folder %APPDATA%\com.segirt.downloadmanager\native-host are excluded from virtualization. All other registry and file writes of the app stay virtualized and are removed on uninstall. The app writes only this registration, only after the user has approved a browser extension in Segirt, and removes it when the user disconnects the extension.

Uyarı (dürüstlük): Microsoft belgeleri bu yeteneğin "bazı Microsoft ve ortak PC oyunları için tasarlandığını, başka senaryolar için amaçlanmadığını" yazar (aynı sayfadaki Restricted capability list). Native Messaging gibi "başka uygulamalar aynı kayıt defteri girdisini okuyacak" durumu belgedeki gerekçeyle uyumludur, ama onaylanacağının garantisi yoktur. Reddedilirse sertifikasyon raporundaki gerekçeye bakın. Yedek yol: yeteneği ve `Properties` içindeki `virtualization:` bloklarını kaldırıp, Store sürümünde Native Messaging'i (uygulamayı uzantıdan başlatma) devre dışı bırakmak. Uzantı yine indirme gönderir, yalnızca uygulama kapalıyken kendiliğinden açılmaz.

## 6. Listeleme metni

Aynı açıklamalar tarayıcı uzantısıyla ortaktır: `store/listing/listing-tr.md` ve `store/listing/listing-en.md`. Microsoft Store için:

- **Ad**: Segirt
- **Kısa açıklama** (Store "short description", en çok 1000 karakter ama kısa tutun): `listing-tr.md` ve `listing-en.md` içindeki kısa açıklamayı kullanın. Uzantıya özgü cümleleri çıkarıp uygulamayı anlatın: çok bağlantılı ve kaldığı yerden devam eden indirme, kategori klasörleri, kuyruk ve zamanlayıcı, video ve torrent, SHA-256 doğrulama, Chrome/Edge/Firefox uzantısı. Özellik listesi için `README.md` "Neler var" bölümü ve `docs/segirt/PARITY.md` kaynaktır.
- **Telif bildirimi**: "© 2026 Emirhan Kızıloğlu". Mağaza metinlerinde Multron geçmez (kullanıcı kararı, 2026-12-07); lisans ve atıf uygulamanın içindeki lisans dosyasında durur.
- **Metinler**: `store/microsoft/listing.md` (Partner Center'a girilen hâli).
- **Web sitesi / destek adresi**: https://emirhankiziloglu.com/en/segirt
- **Ekran görüntüleri**: `store/assets/` (1280x800 yeterli). Microsoft Store en az bir ekran görüntüsü ister (PC için 1366x768 ve üstü). Mağaza logoları (1:1 300x300 ve 2:3 poster 720x1080, isteğe bağlı) ayrıca hazırlanacak, Store yüklemesinde "Store logos" alanına girer.
- **Arama anahtar kelimeleri**: indirme yöneticisi, download manager, video indir, torrent, magnet, segirt.

## 7. Yaş derecelendirmesi

Partner Center'daki IARC anketini doldurun. Segirt'in içeriği yoktur, kullanıcının seçtiği dosyaları indirir. Dürüst yanıtlar: şiddet, cinsellik, kumar yok. "Kullanıcılar kısıtsız internete erişebilir / kullanıcı tarafından üretilen içeriğe erişim" sorusuna **evet** deyin (uygulama herhangi bir adresten indirir). Sonuçta genellikle 12+ ve benzeri bir derece çıkar, bu normaldir.

## 8. Gizlilik politikası adresi

Gizlilik politikası adresi zorunludur, çünkü uygulama ağa erişir ve kullanıcının verdiği adresleri işler. Adres: **https://emirhankiziloglu.com/en/segirt-gizlilik-politikasi**. Metin depoda `store/listing/privacy/index.html` olarak durur (TR + EN). Sayfanın siteye yüklenmesi gerekir ve gönderimden önce açık olmalıdır, aksi halde sertifikasyon başarısız olur. Properties sayfasındaki "Privacy policy URL" alanına bu adresi yazın.

## 9. Sertifikasyon için notlar ("Notes for certification")

> Segirt is a download manager. Test: start Segirt, press Ctrl+N, paste any direct file URL (any small file on a public HTTPS server) and press Add; the download appears in the list. Browser integration needs the separate Segirt extension from the Chrome Web Store / Edge Add-ons / Firefox Add-ons and a one-time approval in the Segirt window. The restricted capability unvirtualizedResources is used only for the Native Messaging registration described in the capability justification. The app uses the Evergreen WebView2 Runtime (preinstalled on Windows 11). There is no self-update; updates come from the Store. Optional components (yt-dlp, ffmpeg) are downloaded only when the user starts a media download.

Not (belirsizlik): Store ilkeleri, başkalarının telifli içeriğini indirmeyi kolaylaştıran uygulamalara sınırlama koyabilir. Video indirme (yt-dlp) ve torrent özellikleri bu açıdan incelenebilir ve sertifikasyonda soru çıkabilir. Bunun nasıl sonuçlanacağını önceden bilmiyorum. Gerekirse Store sürümünde bu özellikler kapatılabilir.

## 10. Yerelde deneme (hiçbir şey kurulmadan üretilir)

```
npm run store:msix -- --local-test
```

`dist/store/segirt-local-test-x64.msix` üretir (kimlik `Segirt.LocalTest`, **imzasız**). Betik `makepri` ile `resources.pri` oluşturur, `makeappx pack` ile paketler ve `makeappx unpack` ile dosya listesini doğrular. Paket hiçbir sertifika kurmadan, sistemde hiçbir şeyi değiştirmeden üretilir.

İmzasız MSIX çift tıklayarak kurulmaz. Kendi makinenizde denemek isterseniz (bu adımları ben çalıştırmadım, sistem güven ayarlarını değiştirirler):

- Geliştirici Modu açıksa dosya olarak kaydedin: `Add-AppxPackage -Register dist\msix\layout\AppxManifest.xml`. Bu, yalnızca `dist/msix/layout` klasörünü kullanır ve imza istemez.
- Veya `signtool` ile kendi kendine imzalı bir sertifikayla imzalayıp sertifikayı güvenilen kişilere eklemek gerekir. Bu sistem güvenini değiştirdiği için ayrıca karar verin.

Denerken kontrol edilecekler: Segirt açılıyor mu, Ayarlar'dan "Windows ile başlat" Windows Ayarları > Uygulamalar > Başlangıç'ta görünüyor mu, bir tarayıcıyı onaylayınca `%LOCALAPPDATA%\Microsoft\WindowsApps\segirt.exe` takma adının var olup `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.segirt.downloadmanager` anahtarının gerçekten yazıldığı (`reg query` ile, paket dışından bakın) ve uygulama kapalıyken uzantıdan indirme göndermenin Segirt'i başlattığı.

## 11. Bilinen sınırlar ve belirsizlikler

- Native Messaging'in takma ad (App Execution Alias) üzerinden stdin/stdout ile çalışması burada denenmedi. Takma ad bir GUI alt sistemi uygulamasını başlatır. Tarayıcı boruları devrediliyorsa çalışır. Çalışmazsa uzantı, uygulamayı başlatamaz ama indirme göndermek (HTTP, 127.0.0.1:6871) etkilenmez.
- Mağaza paketi ile Inno Setup kurucusunu aynı makinede birlikte kullanmayın: ikisi de aynı portu ve Native Messaging adını kullanır.
- Paketteki `browser-extension` klasörleri `WindowsApps` altında olduğundan kullanıcı "paketlenmemiş uzantı yükle" için erişemez. Store kullanıcıları uzantıyı mağazalardan kurmalıdır. Uygulama içindeki "Uzantılar sayfasını aç" düğmesi mağaza bağlantılarına yönlendirilmelidir (uzantı kimlikleri belli olunca).
- Mağazadan kurulan uzantının kimliği farklıdır. Yayınlanan kimlikleri `src-tauri/src/nativehost.rs` içindeki `CHROME_STORE_ID` ve `EDGE_STORE_ID` sabitlerine yazın ve uygulamayı yeni sürümle yayımlayın.
- Minimum Windows sürümü bildirimde 10.0.22000 (Windows 11), çünkü ayrıntılı sanallaştırma dışlamaları Windows 11'de vardır.
- WebView2: paket Evergreen çalışma zamanını kullanır, pakete gömülmez. Windows 11'de hazır gelir.
- Otomatik güncelleme yoktur (kaldırılmıştır), güncellemeyi Store yapar.
