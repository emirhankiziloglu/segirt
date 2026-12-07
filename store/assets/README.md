# Mağaza görselleri / Store images

Bu klasördeki PNG dosyaları `npm run store:assets` ile yeniden üretilir (`scripts/store-assets.mjs`). Elle düzenlemeyin, `src/` altındaki HTML dosyalarını değiştirip komutu yeniden çalıştırın.

| Dosya | Boyut | Nerede kullanılır |
|---|---|---|
| `screenshot-1-uygulama-1280x800.png` | 1280x800 | Gerçek Segirt arayüzü (Vite geliştirme sunucusu + yerleşik Tauri mock'u). Chrome, Edge, Microsoft Store |
| `screenshot-2-video-paneli-1280x800.png` | 1280x800 | Uzantı paneli, gerçek `popup.html/css/js` ile (sahte sayfa üzerinde) |
| `screenshot-3-sag-tik-1280x800.png` | 1280x800 | Sağ tık menüsü ve bildirim kompozisyonu |
| `promo-small-440x280.png` | 440x280 | Chrome ve Edge "küçük tanıtım kutucuğu" (yazısız, Chrome öyle istiyor) |
| `promo-marquee-1400x560.png` | 1400x560 | Chrome ve Edge "marquee" (isteğe bağlı) |
| `logo-300x300.png` | 300x300 | Edge Add-ons mağaza logosu (saydam). 128x128 simge pakettedir (`extension/icons/icon128.png`) |

Chrome Web Store: en az 1, en çok 5 ekran görüntüsü; 1280x800 (tercih edilen) veya 640x400, köşeler kare, kenar boşluğu yok. Küçük tanıtım 440x280. Kaynak: https://developer.chrome.com/docs/webstore/images

## Yer tutucular ve son görseller

`promo-*.png` ve `logo-300x300.png` basit yer tutuculardır (marka işareti + çubuklar). Asıl görseller ayrıca hazırlanacak. Dosyaların yeri ve boyutları:

| Görsel | Boyut | Nereye |
|---|---|---|
| Küçük tanıtım kutucuğu | 440x280 | Chrome Web Store ve Edge Add-ons listeleme |
| Marquee (isteğe bağlı) | 1400x560 | Chrome Web Store ve Edge Add-ons |
| Mağaza logosu | 300x300 | Edge Add-ons |
| Ekran görüntüleri | 1280x800 (en çok 5) | Chrome, Edge, Microsoft Store |
| Uzantı simgesi | 128x128 | Zaten pakette: `extension/icons/icon128.png` |
| MSIX kutucuk/logo PNG'leri | bkz. `packaging/msix/Assets` | Microsoft Store paketi |

## Nasıl üretilir

```
npm run store:assets            # hepsi
npm run store:assets -- --no-ui # gerçek arayüz ekranı olmadan (sunucu başlatmaz)
```

- Tarayıcı: `CHROME` ortam değişkeni (Chrome/Edge/Chromium yolu) veya sırayla Edge, Chrome, Playwright Chromium. Headless (`--headless=new --screenshot`) kullanılır, ek npm paketi gerekmez.
- Gerçek arayüz ekranı için betik `npm --prefix ui run dev` (port 5173) sunucusunu başlatır, fotoğraflar ve sunucuyu kapatır. 5173'te zaten bir sunucu çalışıyorsa onu kullanır ve açık bırakır. Mock verileri `ui/src/dev/mock.ts` içindedir ve Türkçe arayüzü gösterir (İngilizce ekran görüntüsü için mock'ta dil değiştirilmelidir).
- Uzantı paneli ekranı için `src/popup-stub.html` üretilir: gerçek `extension/popup.html`, içine `chrome.*` için küçük bir sahte katman (gerçek Türkçe `messages.json` metinleriyle) eklenmiş hâlidir. Bu dosya üretilmiştir, elle değiştirmeyin.
- Sahte sayfalar (`example` alan adları) hiçbir gerçek site markası kullanmaz.
- Boyutlar üretimden sonra PNG başlığından doğrulanır, farklıysa betik hata verir.

Arayüz başka bir çalışmada değişiyorsa `screenshot-1` dosyasını yayından hemen önce yeniden üretin.
