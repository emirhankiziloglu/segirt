# İzin gerekçeleri ve veri kullanımı beyanı / Permission justifications and data-use disclosure

Kaynak: `extension/manifest.json` ve kodu (`background.js`, `content.js`, `popup.js`). Her gerekçe kodda gerçekten yapılan işe dayanır. Manifest değişirse bu dosya da güncellenmelidir.

## 1. İzinler / Permissions

Chrome "Privacy practices" sekmesinde her izin için ayrı bir gerekçe kutusu vardır. Edge Add-ons ve AMO aynı metni kabul eder (AMO'da "Notes to reviewer" alanına yapıştırın).

### contextMenus

- TR: Sağ tık menüsüne "Segirt ile indir" seçeneklerini (bağlantı, seçili bağlantı, video/ses, sayfadaki video, sayfadaki tüm dosyalar) eklemek için.
- EN: To add the "Download with Segirt" entries (link, selected link, video/audio, video on page, everything on page) to the right-click menu.

### downloads

- TR: Tarayıcıda başlayan indirmeyi yakalamak (`onDeterminingFilename` / `onCreated`), Segirt görevi kabul edene kadar duraklatmak, kabul edince iptal edip listeden silmek, Segirt kapalıysa veya reddederse tarayıcıda devam ettirmek (`pause`, `cancel`, `erase`, `resume`). Segirt'in çalışmadığı durumda bir bağlantıyı tarayıcıya indirtmek için de kullanılır (`downloads.download`). Dosya içeriğine uzantı erişmez, indirmeyi Segirt yapar.
- EN: To catch a download that starts in the browser (`onDeterminingFilename` / `onCreated`), keep it paused until Segirt has accepted the job, then cancel and erase it, or resume it in the browser if Segirt is closed or refuses it (`pause`, `cancel`, `erase`, `resume`). Also used to let the browser download a link itself when Segirt is not running (`downloads.download`). The extension never reads file contents; the Segirt app does the download.

### storage

- TR: Ayarları (uygulama portu, istisna listeleri, en küçük boyut, devralmayı duraklatma, görünüm) ve eşleştirme durumunu saklamak. `storage.session` ile sekme başına algılanan medya akışlarının listesini bellekte tutmak (tarayıcı kapanınca silinir).
- EN: To store settings (app port, exception lists, minimum size, takeover pause, appearance) and the pairing state, and to keep the per-tab list of detected media streams in `storage.session` (cleared when the browser closes).

### cookies

- TR: İndirilecek dosyanın veya videonun sitesine ait çerezleri okuyup (`cookies.getAll({ url })`) yalnızca yerel Segirt uygulamasına iletmek. Oturum isteyen, özel veya yalnızca girişle erişilen dosyalar böyle indirilebilir (Segirt'in kendi isteği tarayıcıdaki oturumla aynı olmak zorundadır). Panelde "Site çerezlerini gönder" kutusu ile kapatılabilir. Çerezler 127.0.0.1 dışına gönderilmez, uzantı bunları saklamaz.
- EN: To read the cookies of the site a file or video comes from (`cookies.getAll({ url })`) and pass them only to the local Segirt app. Files that need a login or are private can only be downloaded when Segirt's request carries the same session as the browser. Can be turned off with the "Send site cookies" checkbox in the panel. Cookies are never sent anywhere except 127.0.0.1, and the extension does not store them.

### tabs

- TR: Etkin sekmenin adresini ve başlığını okumak (panelde "Bu sayfayı indir", site istisnası, referrer), sekmedeki içerik betiğine ileti göndermek (sayfadaki bağlantıları toplamak, algılanan akışları göstermek) ve sekme kapanınca/yönlenince o sekmenin akış listesini silmek (`tabs.query`, `tabs.sendMessage`, `tabs.onUpdated`, `tabs.onRemoved`). Kurulumda panel sayfasını yeni sekmede açmak için `tabs.create`.
- EN: To read the active tab's address and title (panel "Download this page", site exception, referrer), to message the tab's content script (collect page links, show detected streams), and to drop a tab's stream list when it closes or navigates (`tabs.query`, `tabs.sendMessage`, `tabs.onUpdated`, `tabs.onRemoved`). `tabs.create` opens the panel page after installation.

### notifications

- TR: Kısa durum bildirimi için ("Segirt'e gönderildi", "Segirt indirmeyi kabul etmedi", "Tarayıcıyı Segirt penceresinde onaylayın").
- EN: For short status notices ("Sent to Segirt", "Segirt did not accept the download", "Approve this browser in the Segirt window").

### nativeMessaging

- TR: Segirt kapalıyken bir indirme gönderilirse uygulamayı başlatmak. Ana bilgisayar (`com.segirt.downloadmanager`) tek bir komut, `launch`, bilir ve Segirt'i `--minimized` ile başlatır. Veri alışverişi için kullanılmaz, indirme verisi HTTP ile 127.0.0.1'e gider.
- EN: To start the Segirt app when a download is sent while it is closed. The host (`com.segirt.downloadmanager`) understands a single command, `launch`, and starts Segirt with `--minimized`. It is not used to exchange data; download data goes over HTTP to 127.0.0.1.

### alarms

- TR: Her 30 saniyede bir Segirt'in çalışıp çalışmadığını (127.0.0.1) yoklamak ve simge/panel durumunu güncel tutmak; MV3 hizmet işçisi uyurken zamanlayıcı yerine kullanılır.
- EN: To poll every 30 seconds whether Segirt is running (127.0.0.1) and keep the status shown in the panel current. Used instead of timers, which do not survive the MV3 service worker going idle.

### webRequest

- TR: Yalnızca okuma: HTTP(S) yanıt başlıklarına bakarak (`onHeadersReceived`, engelleme yok, `webRequestBlocking` yok) sayfada oynayan video/ses akışlarını (mp4, HLS `.m3u8` vb.) algılamak ve "Bu medyayı Segirt ile indir" düğmesinde göstermek. Başlıklar değiştirilmez, saklanmaz ve kullanıcı bir indirme başlatmadıkça hiçbir yere gönderilmez. Algılanan adresler yalnızca bellekte (sekme başına en çok 15) tutulur.
- EN: Read-only: to look at HTTP(S) response headers (`onHeadersReceived`, no blocking, no `webRequestBlocking`) and detect video/audio streams playing on the page (mp4, HLS `.m3u8`, etc.) so the "Download this media with Segirt" button can offer them. Headers are not modified or stored, and nothing is sent anywhere unless the user starts a download. Detected addresses are kept in memory only (at most 15 per tab).

### Host permission: `<all_urls>` (ve içerik betiği `http://*/*`, `https://*/*`)

- TR: (1) İçerik betiği, kullanıcının açtığı her sitede video sayfasına indirme düğmesini koyar, sayfadaki indirme ve `magnet:` bağlantılarını ve medya öğelerini bulur. (2) `cookies` ve `webRequest` izinleri çalıştıkları adres için konak izni ister. İndirilecek dosya ve videolar önceden bilinmeyen herhangi bir siteden gelebilir, bu yüzden site listesi sabit olamaz. (3) Video sitelerinde başlık göstermek için o sitenin oEmbed adresine çerezsiz istek. Uzantı bu izinle sayfa içeriğini uzak bir sunucuya göndermez. Kullanıcı isterse `chrome.permissions` ile bu erişimi kaldırabilir. Erişim yokken uzantı paneli bunu söyler ve yeniden izin ister.
- EN: (1) The content script puts the download button on video pages, and finds download links, `magnet:` links and media elements on whichever site the user opens. (2) `cookies` and `webRequest` need a host permission for the addresses they act on. Files and videos can come from any site that is not known in advance, so the site list cannot be fixed. (3) On video sites, a cookie-less request to that site's own oEmbed address to show the title. The extension does not send page content to any remote server with this permission. The user can revoke the access through the browser; without it the panel says so and asks again.

### Uzaktan kod / Remote code

- TR: Yok. Tüm kod pakete dahildir, `eval`/`new Function` ve uzaktan betik yoktur, bağımlılık yoktur (düz JavaScript, derleme adımı yok).
- EN: None. All code is in the package, no `eval` / `new Function`, no remote scripts, no dependencies (plain JavaScript, no build step).

### Firefox ek notu / Firefox note

`data_collection_permissions: { required: ["none"] }` beyanı, hiçbir verinin cihaz dışına toplanmadığını belirtir: veriler yalnızca aynı bilgisayardaki Segirt uygulamasına gider. Declares that nothing is collected off the device; data goes only to the Segirt app on the same computer.

## 2. Veri kullanımı beyanı / Data-use disclosure

Segirt'in kendi sunucusu, hesabı, reklamı, analitiği veya telemetrisi yoktur. Uzantı hiçbir veriyi Segirt geliştiricilerine veya üçüncü taraflara göndermez.

### Ne işlenir ve nereye gider

| Veri / Data | Neden / Why | Nereye / Where |
|---|---|---|
| İndirme adresi (URL) / Download URL | İndirmeyi yapmak | Yalnızca `127.0.0.1` üzerindeki Segirt / Only Segirt on `127.0.0.1` |
| O siteye ait çerezler (ayar açıksa) / That site's cookies (if enabled) | Oturum isteyen dosyayı indirmek | Yalnızca `127.0.0.1` üzerindeki Segirt |
| Yönlendiren sayfa adresi (referrer) ve sayfa başlığı / Referrer and page title | Siteler bunu istediği için ve dosya adı için | Yalnızca `127.0.0.1` üzerindeki Segirt |
| Ayarlar / Settings | Tercihleri hatırlamak | Tarayıcının yerel `storage` alanı (eşitlenmez) / local `storage`, not synced |

### Dürüstlük notu: tek dış istek / The one outside request

YouTube, Vimeo, TikTok, SoundCloud, Dailymotion, Reddit ve X adreslerinde uzantı, video başlığını göstermek için (içerik betiği ve panel) o sitenin kendi oEmbed adresine `credentials: 'omit'` ile, yani çerezsiz, bir GET isteği yapar (`background.js`, `lookupTitle`). İstek, kullanıcının zaten açtığı video adresini o sitenin kendisine gönderir. Başka bir sunucuya gitmez. Segirt uygulamasının kendisi de kullanıcının seçtiği dosyayı doğrudan o siteden indirir. "Hiçbir şey bilgisayardan çıkmaz" denmemelidir, doğru ifade: "Segirt'in sunucusuna veya üçüncü taraflara veri gönderilmez."

On YouTube, Vimeo, TikTok, SoundCloud, Dailymotion, Reddit and X addresses the extension makes a cookie-less GET (`credentials: 'omit'`) to that site's own oEmbed endpoint to show the video title (`background.js`, `lookupTitle`). It sends the video address the user already opened to that same site and nowhere else. The Segirt app itself downloads the user's chosen file straight from that site. Do not claim "nothing leaves the computer"; the accurate statement is "no data is sent to Segirt's servers or to third parties".

### Chrome "Privacy practices" sekmesi: önerilen yanıtlar / suggested answers

Chrome, yalnızca cihazda işlenen veriyi toplama saymayabilir, ancak veri uzantıdan başka bir uygulamaya (Segirt) geçtiği için temkinli yol aşağıdakileri işaretlemektir. Hangisinin zorunlu olduğundan emin değilim, fazla beyan etmek güvenlidir.

Chrome may not count data processed only on the device as collected, but because data passes from the extension to another app (Segirt), the cautious route is to tick the following. I am not certain which are mandatory; over-declaring is safe.

- Web history (Web geçmişi): işaretleyin. İndirilen ve görüntülenen sayfa/dosya adresleri.
- Website content (Web sitesi içeriği): işaretleyin. Sayfadaki bağlantılar ve medya adresleri (kullanıcı "Tümünü indir" dediğinde).
- Authentication information (Kimlik doğrulama bilgisi): işaretleyin. Site çerezleri (ayar açıkken).
- Diğer kategoriler (kişisel bilgi, sağlık, finans, konum, kullanıcı etkinliği, vb.): işaretlemeyin.

Üç onay kutusu / three certifications (hepsi doğru, işaretleyin / all true, tick all):

1. Kullanıcı verisini onaylanan kullanım dışında satmıyoruz veya aktarmıyoruz. / We do not sell or transfer user data to third parties outside the approved use cases.
2. Verileri tek amaçla ilgisiz amaçlarla kullanmıyoruz veya aktarmıyoruz. / We do not use or transfer user data for purposes unrelated to the item's single purpose.
3. Verileri kredi değerliliği belirleme veya borç verme amacıyla kullanmıyoruz veya aktarmıyoruz. / We do not use or transfer user data to determine creditworthiness or for lending purposes.

Gizlilik politikası adresi / Privacy policy URL: `https://emirhankiziloglu.com/en/segirt-gizlilik-politikasi` (bkz. [privacy/index.html](privacy/index.html))
