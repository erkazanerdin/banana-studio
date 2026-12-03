# Atomic Studio ürün yol haritası

Bu yol haritası, mevcut web stüdyosunu ekiplerin içerik hazırlayıp yayınlarını takip edebildiği ücretli bir ürüne dönüştürürken masaüstü sürümünü korumayı ve mobil kullanım eklemeyi hedefler.

## 1. Hesap bağlantısı ve ilk kullanım

- Instagram Business/Creator hesabını bağlamak için üç adımlı kurulum rehberi.
- Bağlantı yöntemi seçimi, gerekli koşullar, izin açıklaması ve bağlantı sonrası otomatik hazırlık kontrolü.
- Yetkisi eksik veya süresi dolan hesaplar için anlaşılır yeniden bağlanma adımları.
- Standart kullanıcılar için Instagram Login; Facebook Login/Page bağlantısı yönetici veya uygun özellik paketleri için ayrı seçenek olarak kalır.

## 2. Yayın planı ve güvenilirlik

- Taslak, zamanlanmış, kuyruktaki, yayımlanmış ve başarısız içerikleri bir takvimde gösterme.
- Kampanya günlerini Instagram yayın kuyruğuna aktarma, tarihleri toplu değiştirme ve tek tek yeniden planlama.
- Medya uygunluk kontrolü, hesap izin kontrolü, gecikme uyarıları ve hata nedenine göre güvenli yeniden deneme.
- Her yayın için değişmez medya, açıklama, hesap ve zaman anlık görüntüsünü saklama.

## 3. Instagram performans analizi

- Gönderi ve profesyonel hesap ölçümlerini, Meta'nın sağladığı kapsam ve izinler dahilinde eşitleme.
- Erişim, görüntülenme/oynatma, etkileşim ve içerik biçimine uygun ölçümleri yayın geçmişinde gösterme.
- Kampanya, konu ve format karşılaştırmaları; verisi yeterli olduğunda en iyi performans gösteren içerikleri öne çıkarma.
- Meta App Review ve gerekli izinleri, bu fazın teknik ön koşulu olarak doğrulama.

İlk teslimat, yayın yönetimindeki Analiz görünümünde seçilen profesyonel hesap için 7/30/90 günlük erişim, görüntülenme ve etkileşim toplamlarını ve yakın dönem yayımlanmış içeriklerin ölçümlerini gösterir. Insights izni ayrı ve isteğe bağlı OAuth yeniden bağlantısıyla istenir; başka kullanıcılar için kullanıma açılmadan önce Meta Advanced Access incelemesi gerekebilir. Kampanya/format karşılaştırmaları ve performansa göre sıralama bu fazın sonraki adımlarıdır.

## 4. İçerik üretiminde geri besleme

- Ölçüm verilerine dayanarak yeni konu ve format önerileri üretme.
- Başarılı bir gönderiden kampanya veya varyasyon taslağı oluşturma.
- Yapay zekâ önerilerini inceleme ve kullanıcı onayı olmadan sıraya almama.

## 5. Çok kanallı yayın

- Facebook Sayfası: yöneticiye özel sayfa bağlantısı ve metin/görsel yayın kuyruğu eklendi; gerçek hesapta Meta izinleriyle uçtan uca yayın denemesi bekliyor.
- WhatsApp Business: resmi Cloud API müşteri mesajlaşması içindir; durum paylaşımı için belgelenmiş yayın uç noktası bulunmadığından otomatik durum paylaşımı desteklenmiyor. İleride içerik hazırlama ve telefondan elle paylaşma akışı eklenebilir.
- Kanala göre format, medya sınırları, izinler, bağlantı yöntemi ve yayın durumu.
- Önce Instagram altyapısındaki iş kuyruğu, medya arşivi ve geçmiş kayıtlarını kanaldan bağımsız hale getirme.

## 6. Satın alan kullanıcılar ve abonelik

- Google ile giriş, ürüne otomatik erişim anlamına gelmemeli; ürün erişimi satın alma/lisans hakkına bağlanmalı.
- Kimlik doğrulama ile abonelik hakkını ayrı tutan `entitlements`/lisans modeli.
- Yönetici panelinde kullanıcı, plan, lisans durumu, kullanım sınırı ve erişimi durdurma yönetimi.
- Ödeme sağlayıcısı, fatura/iptal akışı, deneme süresi, webhook ve erişim yenilemeyi uygulamadan önce seçme.
- Admin, müşteri destek ve çalışma alanı sahibi rollerini ayırma; hesap ve medya verilerinin güvenli izolasyonu.

## 7. Mobil ürün

- Önce mevcut web uygulamasının telefon ekranlarında yayın takvimi, medya seçimi, önizleme ve onay akışlarını tamamlamak.
- Paylaşılan kimlik doğrulama ve API ile yüklenebilir PWA deneyimi; uygulama mağazası ihtiyacı netleşince yerel iOS/Android istemcisi.
- Bildirimler, mobil dosya seçimi/kamera, güvenli oturum, derin bağlantılar ve arka plan iş durumları.

## Sıralama ve karar kapıları

1. Instagram bağlantı sihirbazı ve hazırlık kontrolü.
2. Yayın takvimi ile yayın hatası yönetimi.
3. Meta ölçüm erişimi ve analiz ekranı.
4. Analiz verisine dayalı içerik önerileri.
5. Facebook ve WhatsApp kanalları için ayrı izin/API doğrulaması ve yayın MVP'leri.
6. Lisans/abonelik ve kullanıcı yönetimi.
7. Mobil PWA, ardından ihtiyaç doğrulanırsa mağaza uygulaması.

Facebook sayfalarında yayınlama için Meta'nın sayfa erişimi ve yayın izinleri gerekir. WhatsApp durum yayınlama ise ayrı bir teknik doğrulama kapısıdır; dokümante edilmiş ve onaylı bir API yolu doğrulanmadan destekleniyor gibi sunulmayacaktır.
