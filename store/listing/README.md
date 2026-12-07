# Mağaza listeleme metinleri / Store listing texts

Bu klasördeki metinler Chrome Web Store, Microsoft Edge Add-ons ve addons.mozilla.org (AMO) formlarına kopyalanmak içindir. Microsoft Store (MSIX) metinleri [../microsoft/README.md](../microsoft/README.md) içindedir ve aynı açıklamaları kullanır.

| Dosya | İçerik |
|---|---|
| [listing-tr.md](listing-tr.md) | Türkçe: kısa/uzun açıklama, tek amaç, kategori, anahtar kelimeler, test notları |
| [listing-en.md](listing-en.md) | English: same, for the English listing |
| [permissions-and-data.md](permissions-and-data.md) | Her izin için gerekçe (TR/EN) ve veri kullanımı beyanı (Chrome "Privacy practices" sekmesi) |
| [privacy/index.html](privacy/index.html) | Barındırılabilir gizlilik politikası (TR + EN, tek dosya, bağımlılık yok) |

Adresler (kullanıcının sitesi):

- Ana sayfa / destek: https://emirhankiziloglu.com/en/segirt (uygulama indirme bağlantısı da burada olmalı)
- Gizlilik politikası: https://emirhankiziloglu.com/en/segirt-gizlilik-politikasi. Metin bu depoda `privacy/index.html` olarak durur. Sitedeki sayfa: `emirhankiziloglu.com` deposunda `src/app/[locale]/segirt-gizlilik-politikasi/page.tsx`.
- İletişim e-postası: emirhanwhy@gmail.com (sitedeki diğer uygulama sayfalarıyla aynı).

Paketler: `npm run store:extensions` komutu `dist/store/` içine `segirt-extension-chrome.zip` (Chrome + Edge) ve `segirt-extension-firefox.zip` (AMO) yazar. Mağaza ilk yüklemeden sonra bir uzantı kimliği verir. Bu kimlik `src-tauri/src/nativehost.rs` içindeki `CHROME_STORE_ID` / `EDGE_STORE_ID` sabitlerine yazılmalı ve uygulama yeni sürümle yayımlanmalıdır. Aksi halde mağazadan kurulan uzantı, Segirt kapalıyken uygulamayı başlatamaz (indirme göndermek yine çalışır).

Kategori önerileri: Chrome Web Store "Productivity" (Üretkenlik), Edge Add-ons "Productivity", AMO "Download Management" (İndirme yönetimi).
