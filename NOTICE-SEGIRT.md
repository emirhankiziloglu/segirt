# Segirt

Segirt, [Multron Download Manager](https://github.com/Multron-Community/Multron-Download-Manager) projesinin değiştirilmiş bir sürümüdür (fork). Başlangıç noktası upstream `main` dalındaki `990cccd823ef11b1df932e6e117e12d9d135cf5f` commit'idir (2026-12-06).

Segirt is a modified version (fork) of Multron Download Manager, started from upstream commit `990cccd823ef11b1df932e6e117e12d9d135cf5f` (2026-12-06).

- Telif hakkı © 2026 Multron Community (özgün kod) ve Segirt katkıcıları (değişiklikler).
- Lisans: GNU General Public License sürüm 3 veya (isteğe bağlı olarak) sonraki bir sürüm. Bkz. [LICENSE](LICENSE).
- UnRAR için GPL-3.0 madde 7 ek izni Segirt'te de korunur. Bkz. [LICENSE-EXCEPTION.md](LICENSE-EXCEPTION.md).
- Üçüncü taraf bileşen bildirimleri: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- "Multron" adı ve logosu Multron Community'ye aittir. Segirt kendi adını ve logosunu kullanır. Segirt, Multron Community tarafından yapılmamıştır ve onunla bağlantılı değildir.
- Kaynak kod: bu depo. GPL gereği, Segirt'in ikili dağıtımları ilgili kaynak koduyla birlikte sunulmalıdır.

## Değişiklikler (özet)

Ayrıntılı liste için git geçmişine ve `docs/segirt/` klasörüne bakın.

- Ürün adı, uygulama kimliği, ayar dizinleri, Native Messaging adı, uzantı kimlikleri, portlar ve kurucu kimliği Segirt'e ait değerlerle değiştirildi.
- Svelte arayüzü yerine React + Material UI arayüzü yazıldı (`ui/`).
- Kuyruk önceliği, yerleşik kategorilerde düzenlenebilir uzantı listeleri ve kuyruk sonu güç işlemi için iptal edilebilir 60 saniyelik geri sayım eklendi. Yeniden başlatma seçeneği eklendi, zorla kapatma kaldırıldı.
- Tarayıcı devri, indirmeyi Segirt kabul edene kadar tarayıcıda bekletecek şekilde değiştirildi. Tarayıcı çerezleri ve yetki başlıkları ilgili kökenle sınırlandı.
- Multron'a ait servisler (bulut tarama, otomatik güncelleme, AMO eklenti indirme) kapatıldı.
