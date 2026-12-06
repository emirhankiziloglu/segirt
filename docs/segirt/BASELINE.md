# Segirt başlangıç noktası

- Upstream: https://github.com/Multron-Community/Multron-Download-Manager (remote adı `upstream`)
- Son kararlı tag: `v1.0.9` (`a634ee435495df8bb762cebf514ec2a256fc380b`)
- Ana dal: `main` @ `990cccd823ef11b1df932e6e117e12d9d135cf5f` (2026-12-06 00:47 +0300), `v1.0.9` üzerine 16 commit
- **Seçilen başlangıç: `main` @ `990cccd`.** Sürüm 1.1.0 commit'i (`57c10ac`, GPL-3.0-or-later'a geçiş dahil) ve sonrasındaki test düzeltmeleri bu commit'te. v1.1.0 tag'i upstream'de henüz yok. `v1.0.9` ile `main` arasındaki fark: lisansın GPL-3.0-or-later'a geçmesi, 1.1.0 motor iyileştirmeleri (uzaktan kontrol, proxy/DNS, güvenli silme), Windows testlerinin yavaş makinelerde düzeltilmesi.
- Segirt dalı: `segirt-main`

## Windows'ta upstream derleme ve test sonucu (değişiklik öncesi)

Makine: Windows 11 Home 10.0.26200 x64, Rust 1.100.1 (stable, MSVC), VS 2026 Build Tools (MSVC 14.51), Windows SDK 10.0.22621, Node 24.19.0.

| Adım | Komut | Sonuç |
|---|---|---|
| Bağımlılıklar | `npm install && npm --prefix frontend install` | Başarılı |
| Rust testleri | `npm test` (uzantı derlemesi + `cargo test`) | **322 geçti, 0 başarısız, 22 atlandı** |
| Svelte frontend | `npm --prefix frontend run build` | Başarılı |

İlk denemede doğrudan `cargo test` çalıştırıldı ve `extension-build/firefox` kaynak klasörü olmadığı için derleme betiği hata verdi. Upstream'in `npm test` betiği önce `scripts/extension-builds.mjs` çalıştırıyor. Testler bu sırayla geçti.
