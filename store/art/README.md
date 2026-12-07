# Segirt mağaza görselleri

Son görseller aşağıdadır; hiçbir dosya yüklenmedi veya yayımlanmadı. Ölçüler PNG dosyalarının IHDR başlıklarından doğrulandı. SVG ölçüleri doğal tuval boyutudur; vektörler kayıpsız ölçeklenir.

| Dosya | Boyut (piksel) | Yükleneceği / kullanılacağı yer |
|---|---:|---|
| `promo-small-440x280.png` | 440 × 280 | Chrome Web Store / Edge Add-ons küçük tanıtım görseli |
| `promo-marquee-1400x560.png` | 1400 × 560 | Chrome Web Store / Edge Add-ons geniş tanıtım görseli |
| `logo-300x300.png` | 300 × 300 | Edge Add-ons mağaza logosu; dış alan saydam |
| `msstore-hero-1920x1080.png` | 1920 × 1080 | Microsoft Store yatay tanıtım görseli |
| `msstore-tile-1080x1080.png` | 1080 × 1080 | Microsoft Store kare tanıtım görseli; MSIX paket simgesi değildir |
| `segirt-mark.svg` | 1024 × 1024 | Marka kaynağı; koyu yuvarlatılmış kare dâhil |
| `segirt-mark-bare.svg` | 1024 × 1024 | Yalnızca beyaz S ve turkuaz ok; koyu arka plan gerektirir |
| `segirt-lockup.svg` | 900 × 256 | emirhankiziloglu.com/segirt; koyu zeminde beyaz yazı |
| `segirt-lockup-light.svg` | 900 × 256 | Aynı web sitesi; açık zeminde koyu yazı |
| `mark-render-1024.png` | 1024 × 1024 | Kontrol: SVG'nin saydam PNG çıktısı; yüklenmez |
| `mark-overlay-1024.png` | 1024 × 1024 | Kontrol: özgün PNG ve SVG çıktısının %50/%50 örtüşmesi; yüklenmez |
| `mark-comparison-1536x512.png` | 1536 × 512 | Kontrol: solda özgün PNG, ortada SVG, sağda 8 kat güçlendirilmiş fark; yüklenmez |
| `lockup-preview-900x560.png` | 900 × 560 | Kontrol: koyu/açık zemin logo önizlemesi; yüklenmez |
| `render.mjs` | — | SVG/HTML üretimi, Edge ile PNG render ve doğrulama; yüklenmez |
| `README.md` | — | Bu envanter; yüklenmez |

## Kaynak dosyaları

Tüm kaynaklar `src/` altındadır ve mağazalara yüklenmez. Aynı satırdaki SVG ve HTML dosyaları aynı tuval ölçüsüne sahiptir. HTML, SVG'yi Edge'de tam boyutta açan sarmalayıcıdır.

| `src/` içindeki dosyalar | Tuval (piksel) / görev |
|---|---|
| `promo-small-440x280.svg`, `promo-small-440x280.html` | 440 × 280 |
| `promo-marquee-1400x560.svg`, `promo-marquee-1400x560.html` | 1400 × 560 |
| `logo-300x300.svg`, `logo-300x300.html` | 300 × 300 |
| `msstore-hero-1920x1080.svg`, `msstore-hero-1920x1080.html` | 1920 × 1080 |
| `msstore-tile-1080x1080.svg`, `msstore-tile-1080x1080.html` | 1080 × 1080 |
| `segirt-mark.svg`, `segirt-mark.html` | 1024 × 1024 |
| `segirt-mark-bare.svg` | 1024 × 1024 |
| `segirt-lockup.svg`, `segirt-lockup-light.svg` | 900 × 256 |
| `lockup-preview-900x560.svg`, `lockup-preview-900x560.html` | 900 × 560 |
| `outline-wordmark.ps1` | —; Segoe UI Semibold yazısını vektör yola dönüştürür |
| `wordmark-path.json` | —; fonttan bağımsız “Segirt” yol verisi ve sınırları |
| `verify-art.ps1` | —; piksel karşılaştırması, örtüşme görseli ve PNG boyut kontrolü |
| `manifest.json` | —; render kaynakları, çıktı adları ve hedef ölçüleri |
| `mark-verification.json` | —; özgün ikonla sayısal karşılaştırma sonucu |

## Tasarım ve doğrulama

Önce `src-tauri/icons/app-icon.png` incelendi. Piksel örnekleri ve mevcut `branding/segirt-mark.svg` kaynağıyla kesin geometri doğrulandı: kare `#18181B`, x/y 48, genişlik/yükseklik 928, köşe yarıçapı 232; beyaz S kalınlığı 104; `#2DD4BF` ok kalınlığı 72. Yaklaşık ölçüler yerine bu özgün değerler korundu. Kontrol görüntüsünde farklar kenar yumuşatmasıyla sınırlıdır: piksellerin %99,622440'ında en büyük kanal farkı en fazla 2/255; alfa ile çarpılmış kanalların ortalama mutlak farkı 0,030905/255.

Koyu sakin zemin `#0D1110`, beyaz yazı ve ikonun özgün turkuazı kullanıldı. Tanıtım görsellerindeki ana ikon ve koyu zemin yatay logosunun karesi, ilk inceleme düzeltmesi doğrultusunda `#1B1B1D` dolgulu ve `#2C3533` renkli 2 piksel konturludur; yatay SVG ölçeklenirken kontur da ölçeklenir. Bağımsız `segirt-mark.svg`, `logo-300x300.png` ve açık zemin yatay logosu özgün `#18181B` karesini kontursuz korur. Bütün kullanımlarda kare, S ve okun geometrisi ile birbirlerine oranı aynıdır; yalnızca tekdüze ölçek uygulanır.

Küçük kutucukta ikon %22 büyütüldü; görünür grup yaklaşık 350 piksel (%80) genişliğinde ve optik olarak ortalıdır. Hero'da sol marka/metin bloğu ve pencere aynı düşey merkezde (y ≈ 540) buluşur; “Windows için” kaldırıldı. Kare tanıtımda görünür ikon karesi yaklaşık 616 piksel (%57) genişliğindedir; yazıyla arası yaklaşık 39 pikseldir. İki yatay SVG'nin doğal boyutu 900 × 256 olarak korundu; `viewBox="8 8 848 240"` ile içerik çevresindeki boşluk 3–4 vektör birimine indirildi. S ve ok, bağımsız işaretle aynı yol verisini kullanır.

Küçük kutucuk ve kare görsel yalnızca marka taşır. Geniş görsellerde kısa Türkçe metin ve örnek dosyalardan oluşan stilize indirme penceresi vardır; gerçek uygulama ekran görüntüsü değildir. Degrade, parlama ve üçüncü taraf marka görseli yoktur. Yatay logolardaki “Segirt” yazısı tamamen yollara çevrilmiştir; SVG dosyaları font veya dış dosya gerektirmez. Tanıtım metinleri render sırasında yerel Segoe UI kullanır. `segirt-mark-bare.svg` arka plansızdır; beyaz S'nin okunabilmesi için mutlaka koyu zemin üzerinde kullanılmalıdır.

## Yeniden üretim

Proje kökünden:

```powershell
node store/art/render.mjs
```

Node.js, Windows PowerShell/System.Drawing, Segoe UI Semibold ve yerel Edge gerekir; npm bağımlılığı yoktur. Gerekirse `EDGE` ortam değişkeniyle tarayıcı yolu verilebilir. Betik yerel HTML dosyalarını geçici profille headless Edge'de açar; bu kısıtlı Windows ortamında çalışması için tarayıcı sandbox'ı kapalıdır. Uzak sayfa açmaz. Kaynak kompozisyonlar `render.mjs` içindedir; üretilen SVG/HTML dosyalarının elle düzenlenmesi bir sonraki çalıştırmada üzerine yazılır.

Bu çalışma yalnızca `store/art/` dosyalarını üretir. `store/assets/` ve `scripts/store-*.mjs` değiştirilmez.
