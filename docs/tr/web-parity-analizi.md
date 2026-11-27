# Banana Studio web sürümü: kapsam ve parite denetimi

Bu belge, `web-first` dalındaki kaynak kod ve ürün rehberlerine göre web sürümünün masaüstü uygulamayla ortak işlevlerini, platform farklarını ve tamamlanması gereken doğrulamaları kaydeder. Özelliklerin kodda bulunması, canlı servislerle doğrulandığı anlamına gelmez.

## Uygulama ne yapıyor?

Banana Studio; görsel ve video üretimini, yapay zekâ destekli istem geliştirmeyi ve üretilen medyanın düzenlenip tekrar kullanılmasını tek bir yaratıcı çalışma alanında toplar.

| Alan | Kullanıcıya sunduğu işlevler | Web karşılığı |
| --- | --- | --- |
| Görsel üretimi | GPT Image 2.5, Nano Banana Pro ve 2.1; en-boy oranı, boyut, kalite ve modelin desteklediği görsel sayısı | Aynı ortak React arayüzü ve sağlayıcı yönlendirmesi; kullanıcı anahtarı şifreli sunucu kasasında veya yönetici anahtarıyla |
| Referanslar ve edit | Görsel yükleme/kopyalama, `@` ile referans çağırma, People kimliği ve ürün/nesne/stil/sahne referansları; maske ile seçili alan düzenleme; canvas genişletme | Ortak çalışma akışları; kaynaklar bulut Storage ve kullanıcı kayıtlarında |
| İstem yardımı | Enhance ile istemi geliştirme, Brainstorm ile konsept/istem üretme | Aynı işlevler; ilgili metin sağlayıcısının anahtarı gerekir |
| Video | Seedance 2.0/2.5; MiniMax H3 Max için metinden/görselden/referanstan video, Extend, Lip Sync ve Recast; desteklenen ses/video referansları | Ortak arayüz ve servis yönlendirmesi; model, sağlayıcı ve giriş türüne göre API anahtarı gerekir |
| YouTube araştırması | Kanal/video arama, görüntü analizi, yaratıcı brief ve YouTube sayfası önizlemesi | Aynı iş akışı; YouTube Data API ve analiz sağlayıcısı gerekir |
| Library ve galeri | People, referans kitaplığı, şablonlar, klasörler, favoriler, arama/filtre, toplu seçim/taşıma, indirme, yakınlaştırma ve karşılaştırma | Ortak arayüz; veriler kullanıcı hesabındaki Supabase ve özel Storage alanında |
| Yeniden kullanım | Sonucu yeniden üretme, varyasyon alma, düzenlenmiş sonucu kaynakla kıyaslama ve geçmiş ayrıntılarını inceleme | Ortak akışlar; masaüstü verisi web hesabına otomatik aktarılmaz |
| İş ve maliyet takibi | Üretim ilerlemesi, bildirimler, tamamlanan işler ve saklanan sağlayıcı/maliyet bilgileri | Ortak görünüm; OpenAI görsel işleri için dayanıklı hosted kuyruk, diğer sağlayıcıların görev durumları/polling akışları |
| Instagram yayınlama | — | Profesyonel hesap bağlama; bir veya daha fazla hesaba görsel gönderi/Hikâye ve video Reels/Hikâye zamanlama; hesap başına ayrı otomatik yayın kuralı, gecikme ve açıklama şablonu; en yakın işleri öne alan sayfalı, iptal edilebilir kuyruk |
| Paylaşım ve yönetim | Yerel çalışma alanı | Süreli klasör bağlantıları, çok kullanıcılı erişim ve yönetici kontrolleri |

## Masaüstü ile web arasındaki gerçek farklar

- **Arayüz ve yaratıcı akışlar ortaktır.** Web, masaüstü ikilisini tarayıcıda çalıştırmaz; aynı React uygulaması farklı bir çalışma alanı adaptörü kullanır.
- **Veri deposu farklıdır.** Masaüstü SQLite ve yerel dosyaları, web Supabase Postgres/Auth/özel Storage'ı kullanır. Otomatik cihazlar arası eşitleme yoktur; tamamlanmış galeri, klasör, şablon, referans, People kaydı ve desteklenen sağlayıcı tercihleri masaüstündeki Workspace transfer arşiviyle web alanına taşınabilir.
- **Kimlik bilgileri farklı saklanır.** Masaüstü anahtarları macOS Keychain veya Windows Credential Manager'da; web kullanıcı anahtarları sunucu tarafında şifreli kasada tutulur.
- **GPT Image 2.5 için ChatGPT planı masaüstünde Codex CLI ile kullanılabilir.** Webde bu yol yoktur; aynı görsel modeline OpenAI API anahtarı veya mevcut diğer sağlayıcı rotalarıyla erişilir.
- **Yerel kabuk işlevleri webde yoktur.** Native menü, işletim sistemi anahtar kasası, imzalı masaüstü güncellemesi ve yerel dosya/SQLite çalışma alanı browser karşılığı değildir.
- **Instagram yayınlama masaüstü yerel çalışma alanında yoktur.** Zamanlayıcı ve cron web sunucusunda çalışır; tarayıcının açık kalması gerekmez.

## Tamamlanma ve kabul ölçütleri

| Aşama | Geçme ölçütü | Mevcut kanıt / açık iş |
| --- | --- | --- |
| Ortak işlev paritesi | Görsel, alan editi, video, Enhance, Brainstorm, YouTube, Library, galeri ve yeniden kullanım webde aynı kullanıcı akışlarını sunar | README ve `desktop-parity.md` ortak arayüzü kaydediyor; bu doküman tek başına her akışın etkileşimli kabul testi değildir |
| Bulut çalışma alanı | Yeni kurulum Google girişi, yetkilendirme, özel medya, hesap anahtarları ve kalıcı kayıtlarıyla çalışır | Banana Studio için ayrılmış `novasocial` Supabase projesinde 16 migration kronolojik sırayla uygulandı; son üç migration'ın SQL Editor sonuçları da `Success. No rows returned`. Üretim derlemesi başarılı. Yerel `.env.local` Supabase URL/publishable key, rastgele üretilmiş anahtar-kasası şifresi ve Cron sırrıyla yapılandırıldı. Google OAuth ve canlı üretim akışları ayrıca doğrulanmalı |
| Meta hesap bağlantısı | Instagram Login profesyonel hesabı bağlar, yeniler, listeler ve güvenli şekilde ayırır | API ve migration kodu mevcut; Meta uygulama kimlik bilgileri ve test hesabıyla canlı OAuth doğrulaması bekliyor |
| Zamanlanmış yayın | Görsel gönderi, Reels ve Hikâye uygun medyayı kuyruğa alır; worker zamanı geldiğinde yayınlar, durumu saklar ve iptali uygular | API, 16 migration ve dakikalık cron kodu mevcut. Gerçek Meta token'ı, hesap ve Vercel cron/queue olmadan uçtan uca doğrulanmadı |
| Otomatik yayın | Etkin her hesaba yeni tamamlanan üretim için en fazla bir otomatik iş girer; gecikme/biçim kuralı hesaba özel, kayıt atomik olur | Çoklu hesap migration'ı ve API kodu mevcut ve Supabase şemasına uygulandı; canlı Meta hesabıyla doğrulama bekliyor |
| Meta üretim kabulü | İzin incelemesi, test kullanıcısı, medya biçimi/süre sınırları, quota, token yenileme ve hata toparlama test edilir | Meta App Review/Advanced Access, test hesabı ve canlı ortam ayarları kullanıcı hesabında tamamlanmalı |

## Sonraki teknik sıra

1. **Tamamlandı:** `novasocial` üzerinde 16 migration kronolojik uygulandı; son migration `20261128150000_meta_instagram_token_refresh_sweep.sql` SQL Editor'da başarıyla tamamlandı.
2. Vercel projesini kur; sunucuda `SUPABASE_SERVICE_ROLE_KEY`, `BANANA_USER_KEYS_ENCRYPTION_KEY`, `CRON_SECRET`, `APP_URL` ve gerekli Meta/AI sağlayıcı sırlarını yapılandır. Google OAuth, sahip/yönetici erişimi, kullanıcı anahtar kasası, özel Storage ve istemci/worker erişim sınırlarını kurulum rehberindeki kontrollerle doğrula.
3. Webde bir görsel üretimi, korumalı alan editi, bir video üretimi, YouTube araştırması ve Library/galeri tekrar açma akışını gerçek hesapla doğrula.
4. Meta geliştirme uygulamasına kendi test hesabını ekle; tek ve birden çok hesapla OAuth, manuel zamanlama, iptal, gecikmeli otomatik kuyruk, Reel/Hikâye ve token yenilemeyi ayrı ayrı doğrula.
5. Vercel Cron/Queue logları ve Supabase kuyruk durumlarıyla yeniden deneme, mükerrer iş önleme, kota aşımı ve işlev yeniden başlatma senaryolarını kontrol et.
6. Masaüstünden arşiv dışa aktarma ve webde içe aktarma akışını örnek bir galeriyle doğrula; bu akış tek seferlik arşiv aktarımıdır, SQLite verisini kendiliğinden eşitlemez.

## Kaynak dosyalar

- Ürün kapsamı ve sağlayıcılar: [`README.md`](../../README.md), [`models.md`](models.md), [`guide.md`](guide.md)
- Masaüstü/web farkları: [`desktop-parity.md`](desktop-parity.md)
- Web kurulumu: [`deploy.md`](deploy.md)
- Cloud çalışma alanı ve auth: `api/workspace-config.ts`, `src/lib/config/runtimeConfig.ts`, `src/services/authService.ts`
- Meta OAuth ve işleme: `api/meta/`, `api/_lib/metaPublisher.ts`, `supabase/migrations/20261127193000_meta_instagram_accounts.sql` ve son yayın migration'ları
