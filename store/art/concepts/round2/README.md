# Segirt — ikinci tur

## Round 2: ne değişti?

İlk turdaki tek renkli, küçük kalan işaretlerin yerine **beyaz #FFFFFF + teal #2DD4BF** kullanıldı. Plaka yine tam olarak `x=48 y=48 width=928 height=928 rx=232`, renk **#18181B**; bütün SVG'ler `1024 × 1024`, `viewBox="0 0 1024 1024"` ve elle yazılmış tam sayı koordinatları içerir. İşaretlerde gradyan, font, metin çizimi veya gömülü raster bulunmaz.

Teal rengin plaka üzerindeki düz renk kontrastı **9,52:1**; önceki turdaki orta teal yerine mevcut markanın güçlü beyaz–teal ayrımı geri getirildi. İşaretlerin yatay kapladığı alan aşağıdaki gibidir; oran **1024 tuvale değil, 928 birimlik plakaya** göredir ve çizgi kalınlığı hesaba katılmıştır.

| Kavram | Ana işaret genişliği | Plaka oranı | Optik işaret genişliği | Plaka oranı |
| --- | ---: | ---: | ---: | ---: |
| Sekme v2 | 690 | %74,4 | 696 | %75,0 |
| Sıçrayış S | yaklaşık 655 | %70,6 | yaklaşık 657 | %70,8 |
| Paralel sekme | 696 | %75,0 | 696 | %75,0 |
| Atılım | 670 | %72,2 | 672 | %72,4 |

İlk turdaki dosyalara ve README'ye dokunulmadı. Bu belge, ikinci turun değerlendirmesidir; önceki değerlendirme [üst klasörde](../README.md) durur.

## Kavramlar

### 1. Sekme v2 — önerilen yön

İlk büyük sıçramayı izleyen daha küçük sıçrama, kısa dik iniş ve beyaz tepsi, “sekme, sekme, indir” dizisini kurar; ilk yayın üzerinde duran dolu teal daire taşın kendisidir. İki yay farklı yüksekliklerde ve aralarında kısa bir boşlukla çizildi: bu boşluk ilk renderdaki bitişik “m” görüntüsünü azaltır, aynı zamanda yörüngenin havada kesilmesini anlatır. **256, 64 ve 32 px'te** taş ve iki sıçrama açık; **24 px optikte** bu ayrım sürer, **16 px optikte** siluet ve tepsi seçilirken taş ve ok ucu küçük renk/yön ipuçlarına dönüşür.

### 2. Sıçrayış S

S'nin üst ve alt kavisleri, aralarındaki çapraz boşluk üzerinden birbirine atlar; alt kavsin beyaz gövdesi, ortak sınırdan kesintisiz biçimde teal terminale ve aşağı bakan uca geçer. Bu turdaki fark, okun S'ye eklenmesinden çok iki ayrı hareketin harfi tamamlamasıdır; yine de S–ok ailesine yakınlığı nedeniyle isimden doğan özgünlükte Sekme'nin gerisindedir. **256, 64 ve 32 px'te** çapraz kesinti açıkça görünür, **24 ve 16 px optikte** S okunur; 16 px'te alt kavisin iç açıklığı üst kavis kadar ferah değildir.

### 3. Paralel sekme

Üç kısa beyaz yay, sağa doğru alçalan bir merdiven oluşturur; son yayın teal inişi ve beyaz tabanı, ayrı bağlantılardan gelen parçaların varışını anlatır. **256, 64 ve 32 px'te** üç yay sayılabilir; **24 ve 16 px optikte** son küçük yay kaldırılıp tek dolu teal iniş ucuna indirgenmiştir, dolayısıyla optik sürüm bilinçli olarak iki beyaz yay ve bir varış işareti gösterir. Bu sadeleştirme küçük boyutu temizler ama üç bağlantı metaforunu zayıflatır; bu nedenle ana uygulama ikonu olarak dördüncü sıradadır.

### 4. Atılım — serbest yön

Beyaz kalkış rampası, ondan ayrılmış eğik teal taş ve ilerideki kısa beyaz iniş yüzeyi, “seğirtmek”teki atılma ve havada kalma anını gösterir; ok, hayvan veya böcek çizimi kullanılmaz. Üç geniş parçadan oluştuğu için **256, 64, 32, 24 ve 16 px'te** ayrışır; optik sürümde rampanın eğrileri sadeleştirilmiş, taş ve beyaz yüzeyler kalınlaştırılmıştır. Sadelik güçlüdür fakat “J” ya da rampa çağrışımı, sıçrama anlamından önce gelebilir; daha soyut bir marka yönü olarak üçüncü sıradadır.

## Sıralama ve karar

| Sıra | Kavram | Gerekçe |
| --- | --- | --- |
| **1** | **Sekme v2** | İsmin anlamı, taş ve indirme eylemi aynı hikâyede buluşuyor. Geliştirmeye devam etmek için önerim. |
| **2** | **Sıçrayış S** | Harf tanınırlığı ve küçük boyut başarısı iyi; S–ok geleneğine yakın kalıyor. |
| **3** | **Atılım** | En sade ve oksuz seçenek; anlamı daha fazla yorum gerektiriyor. |
| **4** | **Paralel sekme** | Çoklu bağlantı fikri açık; 16/24 px için en büyük sadeleştirme burada gerekiyor. |

## Optik boyut ailesi

`*-16.svg` dosyaları **16 ve 24 px** içindir; ayrı piksel ölçülü bir tuval değil, aynı 1024 koordinat sisteminde yeniden çizilmiş işaretlerdir. Ana çizimler 32 px ve üzeri için kullanılır. Karşılaştırma betiği 16/24 hücrelerinde bu dosyaları otomatik seçer; ilk tur Sekirtke ve mevcut işaret, referans olarak kendi özgün SVG'leriyle gösterilir.

| Kavram | Küçük boyut müdahalesi |
| --- | --- |
| Sekme | Çizgi 96'dan 112 birime, taş yarıçapı 70'ten 80'e çıkarıldı; iki yay arası açıldı, ayrı kısa dik sap komutu kaldırılıp iniş doğrudan uca bağlandı, tepsi aşağı alındı. |
| Sıçrayış S | Beyaz kavisler kalınlaştırıldı, çapraz boşluk açıldı; teal dönüş daha az eğri kontrolüyle sadeleştirildi ve ok genişletildi. |
| Paralel sekme | Çizgiler 112 birime çıkarıldı; üçüncü küçük beyaz yay kaldırılıp daha belirgin teal inişe dönüştürüldü. |
| Atılım | Rampa daha az kontrol noktasına indirildi; beyaz taban kalınlığı 112'den 136 birime, teal taşın kalınlığı da yukarı taşındı. |

`-bare.svg` sürümleri yalnızca plakayı çıkarır; konum, renk ve ölçek korunur. Beyaz ana form nedeniyle çıplak sürümler **koyu zemin içindir**; açık görev çubuğu ve açık tarayıcı araç çubuğunda plakalı sürüm kullanılmalıdır. Açık zemindeki çıplak örnekler bu sınırı gizlememek için kavram sayfalarında da gösterilir.

## Render ve görsel kontrol

```powershell
node store/art/concepts/round2/render-concepts.mjs
```

Betik yalnızca Node yerleşik modüllerini ve Microsoft Edge'i kullanır; npm bağımlılığı yoktur. `store/art/render.mjs` örüntüsündeki başsız Edge, ayrı geçici profil, `--default-background-color=00000000`, `--screenshot`, `--window-size` ve **1× cihaz piksel oranı** kullanılır; `EDGE` ortam değişkeni yürütülebilir dosyayı değiştirebilir. Kaynak referanslar salt okunur, çıktılar yalnızca bu klasöre yazılır; PNG imzaları ve ölçüleri doğrulanır.

İlk renderdan sonra geometri revizyonu yapıldı; ardından küçük boyutlar için ikinci bir düzeltme ve son render gerçekleştirildi:

- Sekme'nin birleşik yayları hâlâ “m”ye yaklaşıyordu: iki sıçrama ayrıldı, ilk yayın iniş ucu kısaltıldı ve optik sürümde boşluk büyütüldü.
- S'nin ilk teal terminalinde beyaz bir çıkıntı oluşuyordu: alt kavis ve teal uç, aynı sınırı paylaşan iki dolu kontur olarak yeniden çizildi.
- Paralel sekmenin yayları birbirine değiyordu: basamak aralıkları açıldı; 16 px rasterda kalabalık kalan son yay optik sürümden çıkarıldı, ana sürümde ok altından taşan beyaz uç kısaltıldı.
- Atılım'ın ana ve optik sürümleri gözden geçirildi; büyük üç parçalı düzeni korundu.

Her kavramın **256, 64, 32, 24 ve 16 px** örnekleri iki zeminde incelendi. Ayrıca `optical-check-sheet.png`, SVG'yi büyük çizmek yerine önce gerçek **16/24 px** boyutunda rasterleştirir, sonra pikselleri **7×** büyütür: solda ana, sağda optik sürüm vardır. Bu kontrol, yalnızca büyük boyutta güzel görünen ayrıntıları değerlendirme dışı bırakmak için kullanıldı; küçük boyutların kalan sınırları kavram açıklamalarında belirtilmiştir.

## Dosya listesi

| Kavram | Ana SVG | Çıplak | Optik SVG | Optik çıplak | Kontrol PNG |
| --- | --- | --- | --- | --- | --- |
| Sekme | [sekme.svg](sekme.svg) | [sekme-bare.svg](sekme-bare.svg) | [sekme-16.svg](sekme-16.svg) | [sekme-16-bare.svg](sekme-16-bare.svg) | [sekme-sheet.png](sekme-sheet.png) |
| Sıçrayış S | [segirt.svg](segirt.svg) | [segirt-bare.svg](segirt-bare.svg) | [segirt-16.svg](segirt-16.svg) | [segirt-16-bare.svg](segirt-16-bare.svg) | [segirt-sheet.png](segirt-sheet.png) |
| Paralel sekme | [paralel.svg](paralel.svg) | [paralel-bare.svg](paralel-bare.svg) | [paralel-16.svg](paralel-16.svg) | [paralel-16-bare.svg](paralel-16-bare.svg) | [paralel-sheet.png](paralel-sheet.png) |
| Atılım | [atilim.svg](atilim.svg) | [atilim-bare.svg](atilim-bare.svg) | [atilim-16.svg](atilim-16.svg) | [atilim-16-bare.svg](atilim-16-bare.svg) | [atilim-sheet.png](atilim-sheet.png) |

- [comparison-sheet.png](comparison-sheet.png): dört yeni kavram + ilk tur Sekirtke + mevcut işaret, beş boyut, iki zemin.
- [small-sizes-sheet.png](small-sizes-sheet.png): aynı altı adayın 64/32/24/16 px karşılaştırması.
- [optical-check-sheet.png](optical-check-sheet.png): gerçek küçük rasterların ana/optik karşılaştırması.
- [render-concepts.mjs](render-concepts.mjs): yeniden üretim betiği.
- [README.md](README.md): bu Türkçe ikinci tur değerlendirmesi.
