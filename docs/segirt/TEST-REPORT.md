# Segirt test raporu

Tarih: 2026-12-06. Makine: Windows 11 Home 10.0.26200 x64, AMD Ryzen 7 9800X3D, Rust 1.100.1 (MSVC), Node 24.19.0, WebView2 (sistemde kurulu).

Bu rapor üç tür testi birbirinden ayırır:

- **Gerçek:** gerçek Windows üzerinde, gerçek Segirt ikilisiyle, gerçek bir bileşene karşı yapılan test (örneğin Windows kayıt defteri, gerçek dosya sistemi, internetteki bir sunucu).
- **Kontrollü:** gerçek Segirt kodu, ama yerel ve kontrollü bir karşı tarafla (yerel test sunucusu, birim testi sunucusu).
- **Simüle:** gerçek bir tarayıcının veya kullanıcının yerine, onun gönderdiği isteklerin taklit edilmesi.

## Özet

| Alan | Durum | Tür |
|---|---|---|
| Rust testleri (`npm test`) | 334 geçti, 0 başarısız, 24 atlandı (ağ/uzun süreli testler, upstream'de de atlanıyor) | Kontrollü |
| Arayüz tip kontrolü (`npm --prefix ui run check`) ve derleme | Hatasız | — |
| Türkçe metin kontrolü (`scripts/ui-i18n-check.mjs`) | 265 arayüz metninin hepsi `tr.ini`'de | — |
| Release derleme, Inno Setup kurucu, portatif ZIP | Üretildi (`dist/`) | Gerçek |
| Portatif paketin açılması, ayarların `data` klasörüne yazılması | Doğrulandı | Gerçek |
| Tarayıcı köprüsü HTTP akışı (eşleştirme, köken reddi, kabul, tarayıcıya geri bırakma) | 9/9 kontrol geçti | Simüle (uzantının istekleri), gerçek uygulama |
| Native Messaging ile kapalı uygulamayı başlatma | Ana bilgisayar `{"ok":true}` döndü, Segirt açıldı, köprü yanıt verdi | Simüle (tarayıcının çağrısı), gerçek kayıt defteri ve uygulama |
| Multron eşitliği: tüm sayfalar ve 33 ayar bölümü konsol hatası olmadan açılıyor | Geçti (ayrıntı: [PARITY.md](PARITY.md)) | Kontrollü (tarayıcıda, sahte arka uç ve gerçek varsayılan ayarlarla) |
| Kurucunun sessiz kurulumu ve kurulu uygulamanın açılması | Kuruldu (çıkış kodu 0), uygulama açık ve yanıt veriyor, köprü `/api/ping`'e cevap verdi | Gerçek |
| Gerçek Chrome / Edge / Firefox ile uzantı | **Test edilmedi** | — |
| Kurucunun kaldırılması | **Test edilmedi** | — |
| Kuyruk sonu gerçek kapatma / yeniden başlatma | **Test edilmedi** (sahte komutla birim testi var) | — |
| Arayüzün gerçek pencerede tıklanarak denenmesi | **Yapılmadı** (ekran kontrolü izni verilmedi). Arayüz tarayıcıda örnek verilerle görsel olarak kontrol edildi. | — |

## Gerçek Windows testleri

1. **Release derlemesi ve paketleme:** `npm run build:windows:full` ile `segirt.exe`, `Segirt-1.1.0-x64-Setup.exe` (11,3 MB) ve `Segirt-1.1.0-x64-portable.zip` (15,5 MB) üretildi. Inno Setup 7, Türkçe ve İngilizce dil dosyalarıyla derledi.
2. **Portatif çalışma:** ZIP boş bir klasöre açıldı ve `segirt.exe` çalıştırıldı. Ayarlar, indirme listesi ve Native Messaging manifestleri programın yanındaki `Segirt\data` klasörüne yazıldı. `%APPDATA%` klasörüne yazılmadı.
3. **Bozuk ayar dosyası:** debug derlemesine geçersiz JSON içeren `settings.json` verildi. Uygulama dosyayı `settings.json.broken-<zaman>` olarak sakladı ve varsayılan ayarlarla açıldı.
4. **Pencereyi kapatınca tepside kalma:** çalışan uygulamaya pencere kapatma sinyali gönderildi (`taskkill` zorlamasız). İşlem kapanmadı ve sistem tepsisinde kaldı. Çıkış yalnızca zorla sonlandırmayla oldu. Tepsi menüsünden **Segirt'ten çık** tıklanarak denenmedi.
5. **Native Messaging kaydı:** ilk onaylı uzantıdan sonra uygulama şu anahtarları HKCU altına yazdı:
   - `Software\Google\Chrome\NativeMessagingHosts\com.segirt.downloadmanager`
   - `Software\Microsoft\Edge\NativeMessagingHosts\com.segirt.downloadmanager`
   - `Software\Mozilla\NativeMessagingHosts\com.segirt.downloadmanager`

   Manifest yalnızca `chrome-extension://afjdfgobmpjmokondhhiekhkpnniidfa/` kökenine izin veriyor. Ad ve kimlik Multron'la çakışmıyor.
6. **Kategori ve ad çakışması:** köprüden gelen `.bin` dosyası `Diğer` klasörüne indi. Aynı adla ikinci indirme `bridge-test (1).bin` olarak kaydedildi, ilk dosya korundu. Bu test sırasında Multron'dan gelen "kategori klasörlerine ayır" varsayılanının kapalı olduğu fark edildi. Segirt'te varsayılan açık yapıldı ve bir birim testiyle sabitlendi.
7. **İnternet indirmesi:** Hetzner hız testi sunucusundan 100 MB dosya Segirt motoru ve aria2 ile indirildi, SHA-256 karşılaştırıldı. Sonuçlar [PERFORMANCE.md](PERFORMANCE.md) dosyasında.

## Simüle tarayıcı testleri (`scripts/test-bridge.mjs`)

Gerçek release uygulamasına (portatif paket), uzantının gönderdiği HTTP isteklerinin aynısı gönderildi. Uzantının JavaScript kodu bu testte çalışmadı.

| Kontrol | Sonuç |
|---|---|
| `/api/ping` Segirt olarak yanıt veriyor | Geçti |
| Onaylı uzantı eşleşmiş görünüyor | Geçti |
| Web sayfası kökeni (`https://…`) reddediliyor | Geçti (HTTP 403) |
| Onaylanmamış uzantı indirme ekleyemiyor | Geçti (HTTP 401 `pairing_required`) |
| Onaylı uzantının devri kabul ediliyor | Geçti (`{"ok":true,"id":…}`) |
| Segirt'in alamayacağı bağlantı (HTML yanıt) tarayıcıya geri bırakılıyor | Geçti (`{"browser":true}`) |
| 404 bağlantısı tarayıcıya geri bırakılıyor | Geçti (`{"browser":true}`) |
| Devralınan dosya kategori klasörüne iniyor | Geçti (`Diğer\bridge-test.bin`) |
| Devralınan dosyanın SHA-256'sı kaynakla aynı | Geçti |

**Native Messaging başlatma:** Segirt kapalıyken `segirt.exe chrome-extension://afjdfgobmpjmokondhhiekhkpnniidfa/` çalıştırıldı ve standart girişten tarayıcının gönderdiği biçimde (4 bayt uzunluk + JSON) `{"action":"launch"}` gönderildi. Ana bilgisayar `{"ok":true}` döndü, Segirt simge durumunda açıldı ve köprü yanıt verdi.

Bu test bir sorun da gösterdi: başlatılan uygulama, ana bilgisayarın standart giriş/çıkış borularını devralıyordu. Bu durumda tarayıcı tarafında boru, Segirt kapanana kadar açık kalabilir. Başlatmadan önce bu handle'lar kalıtılamaz yapıldı (`src-tauri/src/nativehost.rs`). Yeni paketle tekrarlanan testte ana bilgisayarın çıkış borusu 16 ms'de kapandı, Segirt açıldı ve köprü yanıt verdi. Ardından köprü testi varsayılan ayarlarla (kategori ayarı verilmeden) tekrar 9/9 geçti ve dosya `Diğer` klasörüne indi.

## Kontrollü testler

- **Kuyruk sonu güç işlemi:** durum makinesi birim testleriyle doğrulandı:
  - kuyruk bitince 60 sn geri sayım,
  - izlenen indirme başarısız olur veya duraklatılırsa iptal,
  - geri sayımda yeni indirme gelirse bekleme,
  - kapatma ve iptal.

  Güç komutlarında `/f` olmadığı ve `/t` değerinin 0 olduğu testle sabitlendi. Sahte modda komutun yalnızca `power-dryrun.log` dosyasına yazıldığı da doğrulandı. Gerçek kapatma çalıştırılmadı.
- **Motor:** uzaktaki dosya değişince parçaların yeniden kullanılmaması (`engine::can_resume`), yoklama önbelleğinin kimlik bilgisine göre ayrılması ve tek kullanımlık olması, başka kökene yönlendirmede çerez ve `Authorization` başlığının düşürülmesi, kategori uzantı kurallarının varsayılanların yerine geçmesi, Segirt varsayılanları.
- **Kesinti ve sürdürme, istek sınırlı sunucu, ilk byte süresi:** yerel test sunucusuyla (`scripts/bench/`). Sonuçlar [PERFORMANCE.md](PERFORMANCE.md) dosyasında.

## Gerçek tarayıcıyla yapılması gereken testler

Bu testler henüz yapılmadı. Uzantıyı geliştirici modunda kullanıcının yüklemesi gerekir. Her tarayıcı için sonuç ayrı kaydedilmelidir.

| Test | Chrome | Edge | Firefox |
|---|---|---|---|
| Paketlenmemiş / geçici yükleme, eşleştirme onayı | Test edilmedi | Test edilmedi | Test edilmedi |
| Sağ tıklama → **Segirt ile indir** | Test edilmedi | Test edilmedi | Test edilmedi |
| Doğrudan HTTPS dosyasında otomatik devralma, tarayıcı indirmesinin kabulden sonra silinmesi | Test edilmedi | Test edilmedi | Test edilmedi |
| Segirt kapalıyken devralma (Native Messaging ile başlatma) | Test edilmedi | Test edilmedi | Test edilmedi |
| Segirt reddedince tarayıcı indirmesinin kaldığı yerden sürmesi | Test edilmedi | Test edilmedi | Test edilmedi |
| Oturum isteyen dosya (çerezle) | Test edilmedi | Test edilmedi | Test edilmedi |
| Süresi dolan imzalı bağlantı | Test edilmedi | Test edilmedi | Test edilmedi |
| `blob:` dosya | Test edilmedi. Uzantı `http(s)` dışını devralmadığı için tarayıcıda kalması beklenir | Test edilmedi | Test edilmedi |
| POST ile açılan indirme | Test edilmedi. Segirt yalnızca GET yapabildiği için sunucu dosya vermezse `browser:true` ile tarayıcıya geri bırakılması beklenir | Test edilmedi | Test edilmedi |
| Segmentli medya akışı (HLS/DASH) | Test edilmedi. Medya düğmesi yt-dlp ile ayrı akıştan iner | Test edilmedi | Test edilmedi |
| Devralmayı duraklatma, site istisnası | Test edilmedi | Test edilmedi | Test edilmedi |

## Bilinen eksikler

- Kurucu ve uzantı imzasız. Chrome Web Store, Edge Add-ons ve addons.mozilla.org yayını yok. Firefox'ta kalıcı kurulum Mozilla imzası gerektirir.
- Upstream'deki şu ekranlar React arayüzüne henüz taşınmadı (motor tarafı duruyor):
  - RSS ve podcast,
  - torrent arama ve torrent oluşturma,
  - bağlantı toplayıcı,
  - istatistik ve geçmiş,
  - uzak arşiv tarayıcısı,
  - oynatma,
  - proxy, DNS, medya araçları ve torrent ayrıntı ayarları.
- İstek hızı sınırlayan sunucularda paralel indirme aria2'den yavaş. Bkz. [PERFORMANCE.md](PERFORMANCE.md) bölüm 4.
- Kendi kendini güncelleme kapalı: Segirt'in imzalı bir sürüm kanalı yok.
