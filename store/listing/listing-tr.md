# Segirt tarayıcı uzantısı: Türkçe mağaza metni

## Ad
Segirt

## Kısa açıklama (Chrome için en çok 132 karakter)
İndirmeleri, videoları, Google Drive / MEGA dosyalarını ve torrentleri Windows'taki Segirt indirme yöneticisine gönderir.

(121 karakter. Paketteki `extDescription` metni aynı amaçlıdır.)

## Uzun açıklama

Segirt uzantısı, tarayıcıdaki indirmeleri bu bilgisayarda çalışan Segirt uygulamasına devreder. Segirt, çok bağlantılı ve kaldığı yerden devam eden bir Windows indirme yöneticisidir. Uzantı tek başına dosya indirmez, Segirt uygulaması kurulu olmalıdır.

Neler yapar:
- Tarayıcıda başlayan indirmeyi Segirt'e devreder. Segirt görevi kabul edene kadar indirme tarayıcıda duraklatılır. Segirt kapalıysa, görevi alamazsa veya reddederse indirme tarayıcıda kaldığı yerden sürer.
- Sağ tık menüsünde "Segirt ile indir" seçenekleri sunar: bağlantı, seçili metindeki bağlantı, video veya ses, sayfadaki video, sayfadaki tüm dosyalar.
- YouTube, Reddit, Instagram, X, TikTok, Vimeo ve benzeri sitelerde video sayfalarında bir indirme düğmesi gösterir. Kalite ve kapsayıcı (MP4 vb.) seçilebilir, kalite başına tahmini boyut gösterilir.
- Google Drive, MEGA ve benzeri sitelerdeki dosyaları, `magnet:` bağlantılarını ve torrentleri Segirt'e gönderir.
- Oturum isteyen dosyalar için, yalnızca ayar açıksa, o sitenin çerezlerini yerel Segirt uygulamasına iletir. Bu ayar kapatılabilir.
- Alan adı, dosya türü ve en küçük boyut istisnaları. Devralmayı 15 dakika, 1 saat veya elle açana kadar duraklatma.
- Segirt kapalıyken bir indirme gönderildiğinde uygulamayı arka planda başlatır (Native Messaging).

Gizlilik: Uzantı indirme adresini, o siteye ait çerezleri ve yönlendiren sayfa adresini yalnızca bu bilgisayardaki Segirt uygulamasına (127.0.0.1) gönderir. Segirt'in sunucusu, hesabı, reklamı ve analitiği yoktur. Bir tarayıcı ilk kez bağlandığında Segirt penceresinde onayınız istenir. Onaylanmayan tarayıcı indirme ekleyemez.

Gereksinimler: Windows 11 üzerinde Segirt uygulaması. Uygulama https://emirhankiziloglu.com/tr/segirt adresinden veya Microsoft Store'dan kurulur. Segirt GPL-3.0-or-later lisanslı açık kaynak bir projedir (https://github.com/segirt/segirt).

Segirt, Multron Download Manager projesinin bir fork'udur ve Multron Community ile bağlantılı değildir.

## Tek amaç açıklaması (Chrome "Single purpose")
Bu uzantının tek amacı, tarayıcıdaki indirme isteklerini (dosya, video, ses, torrent ve magnet bağlantıları) aynı bilgisayarda çalışan Segirt indirme yöneticisi uygulamasına göndermektir.

## Kategori
- Chrome Web Store: Üretkenlik (Productivity)
- Edge Add-ons: Üretkenlik (Productivity)
- AMO: İndirme yönetimi (Download Management)

## Anahtar kelimeler / etiketler
indirme yöneticisi, indirme, download manager, video indir, torrent, magnet, segirt, Google Drive, MEGA, YouTube indir, çok bağlantılı indirme

AMO etiketleri (en çok 10): download manager, downloads, video downloader, torrent, magnet, segirt, windows

## Test edenler için notlar (Chrome "Test instructions", Edge "Notes for certification", AMO "Notes to reviewer")

Uzantı, bu bilgisayardaki Segirt uygulaması olmadan indirme gönderemez. Test için:

1. Segirt'i Windows 11 x64 üzerinde kurun: https://emirhankiziloglu.com/tr/segirt (Setup.exe, yönetici izni gerekmez. İmzasızsa SmartScreen "Ek bilgi, Yine de çalıştır" gösterebilir). Segirt'i açın.
2. Uzantıyı tarayıcıya kurun. Uzantı simgesine tıklayın ve "Bağlan" düğmesine basın (kurulumdan hemen sonra otomatik de denenir).
3. Segirt penceresinde "Tarayıcı bağlansın mı?" sorusunu onaylayın. Bu tek seferlik eşleştirmedir. Onay verilmeden uzantı indirme ekleyemez.
4. Herhangi bir indirme bağlantısına (örneğin bir .zip veya .pdf) tıklayın ya da bağlantıya sağ tıklayıp "Segirt ile indir"i seçin. İndirme Segirt'in listesinde görünür.
5. Bir video sitesinde (ör. bir YouTube videosu) sayfadaki indirme düğmesini veya uzantı panelini kullanın. Video indirmesi için Segirt ilk kullanımda yt-dlp/ffmpeg bileşenlerini kendisi indirir (Ayarlar, Araçlar).

Uzantının ağ trafiği yalnızca 127.0.0.1:6871 adresine (Segirt) gider. Tek istisna: video sitelerinde başlık göstermek için sitenin kendi oEmbed adresine çerezsiz bir istek (bkz. permissions-and-data.md). Hesap veya şifre gerekmez. Native Messaging ana bilgisayarı (`com.segirt.downloadmanager`) yalnızca kapalı olan Segirt uygulamasını başlatır, başka bir şey yapmaz.
