# Kendi web çalışma alanını kur

[Ana sayfa](../../README.md#self-hosting) · [English](../en/deploy.md) · [Anahtarlar](models.md) · [Geliştirici rehberi](development.md)

Bu rehber, kendi web adresinde **yeni ve boş bir Banana Studio** kurar. Windows, Mac, telefon ve tabletten kullanılabilir. Proje sahibinin galerisine bağlanmaz; başka birinin hesabını, medyasını veya API anahtarını kopyalamaz.

Ana yolu tamamen tarayıcıdan takip edebilirsin. **Deploy**, uygulamayı barındırma servisinde yayımlamak demektir. **Fork**, repoyu kendi GitHub hesabına kopyalamaktır. Aşağıdaki hazır SQL veritabanının yapısını oluşturur; kendin kod yazman gerekmez.

## Başlamadan önce

| Hesap / servis | Ne için? |
| --- | --- |
| [GitHub](https://github.com) | Kaynak kodun sana ait kopyası |
| [Supabase](https://supabase.com/dashboard) | Veritabanı, Google girişi ve özel medya depolama |
| [Vercel](https://vercel.com) | Site, sunucu fonksiyonları ve iş kuyruğu |
| [Google Cloud](https://console.cloud.google.com) | Google ile giriş için OAuth bilgileri |
| Seçtiğin yapay zekâ sağlayıcıları | Üretim ve metin desteği; [anahtar tablosu](models.md) |

**Ücretsiz planla barındırma:** Vercel Hobby günde birden sık çalışan Cron zamanlamalarını reddeder. Bu repo iş kuyruğu tetikleyicisini Vercel'de tutar; dakikalık görsel iş kurtarma ve Meta yayın taramalarını [Supabase Cron](https://supabase.com/docs/guides/cron) ile çalıştırır. Supabase projesinde Cron, `pg_net` ve Vault kullanılabilir olmalıdır. Yapay zekâ API kullanımı, barındırma ve depolama ayrıca ücretlendirme doğurabilir. Kişisel Mac kullanımı için barındırma gerektirmeyen [bağımsız uygulamayı](desktop.md) seçebilirsin.

## 1. Repoyu hesabına kopyala

[banana-studio](https://github.com/orkunisitmak/banana-studio) sayfasında **Fork** düğmesine bas, GitHub hesabını seç ve kopyayı oluştur. Kaynak kodu, `api/`, `supabase/` ve `vercel.json` dosyalarını birlikte koru.

**Kontrol:** artık adres **senin hesabın / banana-studio** gösteriyor. Vercel'e bu kopyayı bağlayacaksın. Bu çalışma alanındaki web klonu `web-first` dalındadır; kendi deponda `main` dalına taşımadıysan Vercel projesinin **Production Branch** ayarını `web-first` seç. Yanlış dalı deploy edersen masaüstü sürümünün kaynakları yayımlanır.

## 2. Yeni Supabase projesi oluştur

[Supabase panelinde](https://supabase.com/dashboard) yeni proje oluştur. Organizasyonunu ve bölgeni seç, güçlü bir veritabanı parolası belirle, özel olarak sakla ve projenin hazırlanmasını bekle.

Bu uygulamaya ayrılmış boş bir proje kullan. Başlangıç SQL'i sabit adlarla tablo ve kurallar oluşturur; başka amaçla kullanılan veritabanına uygulanacak güncelleme değildir.

## 3. Tabloları ve özel medya alanını oluştur

1. [Başlangıç SQL dosyasını](../../supabase/migrations/20261019123903_banana_studio_baseline.sql) aç. GitHub'daki **Raw** veya kopyalama düğmesiyle **dosyanın tamamını** kopyala.
2. Yeni Supabase projen içinde **SQL Editor → New query** aç.
3. SQL'i yapıştır ve **Run** seç. Başlangıç dosyasını yeni projede bir kez çalıştır.
4. **Table Editor** bölümünde `profiles`, `generations`, `folders`, `authorized_emails` gibi tabloları kontrol et.
5. **Storage** bölümünde `media` alanının oluştuğunu ve **private / özel** olduğunu kontrol et. Dosyanın oluşturduğu erişim kurallarını koru.
6. [`20261020170000_openrouter_video_tasks.sql`](../../supabase/migrations/20261020170000_openrouter_video_tasks.sql) migration'ını çalıştır. Bu migration, asenkron tamamlanan video sağlayıcıları için kalıcı görev kayıtları ekler.
7. [`20261028120000_image_job_unbilled_retries.sql`](../../supabase/migrations/20261028120000_image_job_unbilled_retries.sql) migration'ını çalıştır. Sağlayıcıya gönderilmeden önce hata alan görsel işlerini ek ücretli sağlayıcı denemesi oluşturmadan toparlar.
8. Bu iki migration'dan sonra [`20261127190000_user_provider_keys.sql`](../../supabase/migrations/20261127190000_user_provider_keys.sql) dosyasının tamamını ayrı bir SQL Editor sorgusunda çalıştır. Bu adım kullanıcı anahtar kasasını oluşturur.
9. Instagram bağlantısı kullanacaksan [`20261127193000_meta_instagram_accounts.sql`](../../supabase/migrations/20261127193000_meta_instagram_accounts.sql) dosyasını da ayrı bir sorguda çalıştır. Bu şema Meta token'larını özel tabloda şifreli saklar.
10. Zamanlanmış paylaşım için [`20261127200000_meta_publish_jobs.sql`](../../supabase/migrations/20261127200000_meta_publish_jobs.sql) dosyasını ayrıca çalıştır. Bu kuyruk gönderi durumlarını ve yayın denemelerini saklar.
11. Webde sağlayıcı tercihlerini cihazlar arasında eşitlemek için [`20261127203000_user_provider_preferences.sql`](../../supabase/migrations/20261127203000_user_provider_preferences.sql) dosyasını çalıştır. Bu tabloda sadece model/sağlayıcı adları tutulur; anahtarlar ayrı şifreli kasadadır.
12. Üretim tamamlandığında otomatik Instagram kuyruğu için [`20261127210000_meta_publish_automation.sql`](../../supabase/migrations/20261127210000_meta_publish_automation.sql) dosyasını çalıştır. Otomasyon varsayılan olarak kapalıdır.
13. Meta'dan gelen kullanıcı verisi silme taleplerini hesabın bağlantısını ve planlanmış yayınlarını da kaldırarak karşılamak için [`20261127211000_meta_data_deletion.sql`](../../supabase/migrations/20261127211000_meta_data_deletion.sql) dosyasını çalıştır.
14. Her Instagram hesabı için ayrı otomatik yayın kuralı kullanmak üzere [`20261127212000_meta_publish_automation_multi_account.sql`](../../supabase/migrations/20261127212000_meta_publish_automation_multi_account.sql) dosyasını önceki migration'ların ardından çalıştır. Bu güncelleme kural tablosunu ve üretim kuyruğunu bağlı hesap başına otomatik yayın destekleyecek şekilde yükseltir.
15. Aynı gönderiyi, Reels'i veya Hikâye'yi tek işlemde birden fazla hesaba zamanlamak için [`20261127213000_meta_publish_multiple_accounts.sql`](../../supabase/migrations/20261127213000_meta_publish_multiple_accounts.sql) migration'ını çalıştır. Seçilen hesapların yayın işlerini atomik oluşturur.
16. Zamanlama kuyruğunun tamamında sayfalama için [`20261127214000_meta_publish_queue_pagination.sql`](../../supabase/migrations/20261127214000_meta_publish_queue_pagination.sql) migration'ını çalıştır. Önce yayın zamanı en yakın işleri gösterir, daha ileri tarihli işleri gruplar halinde yükler.
17. İşçi kapasitesini bağlı Instagram hesaplarına dengeli dağıtmak için [`20261127215000_meta_publish_fair_account_claim.sql`](../../supabase/migrations/20261127215000_meta_publish_fair_account_claim.sql) migration'ını çalıştır. Her taramada hesap başına en fazla bir hazır iş alır ve etkin yayın kilidi olan hesapları atlar.
18. Hermes sağlayıcı ayarlarını ve yönetici erişimini kurmak için [`20261128110000_hermes_provider_access.sql`](../../supabase/migrations/20261128110000_hermes_provider_access.sql) migration'ını çalıştır.
19. Hem manuel hem otomatik zamanlamada Instagram'ın Reels video boyutu sınırını 300 MB olarak uygulamak için [`20261128130000_meta_reel_video_size_limit.sql`](../../supabase/migrations/20261128130000_meta_reel_video_size_limit.sql) migration'ını çalıştır.
20. Masaüstü arşivi içe aktarılırken eski medyanın otomatik yayın kuyruğuna eklenmesini önlemek için [`20261128140000_meta_skip_workspace_imports.sql`](../../supabase/migrations/20261128140000_meta_skip_workspace_imports.sql) migration'ını çalıştır.
21. Hermes bağlantı ayarlarını saklamak için [`20261128150000_hermes_provider_settings.sql`](../../supabase/migrations/20261128150000_hermes_provider_settings.sql) migration'ını çalıştır.
22. Yayın Cron'unun, gönderi beklemede olmasa da bağlı Instagram token'larını süresi dolmadan yenilemesi için [`20261128150000_meta_instagram_token_refresh_sweep.sql`](../../supabase/migrations/20261128150000_meta_instagram_token_refresh_sweep.sql) migration'ını çalıştır.
23. Meta token yenileme işinin gerekli rol izinlerini kullanması için [`20261128170000_meta_token_refresh_role_claim_compat.sql`](../../supabase/migrations/20261128170000_meta_token_refresh_role_claim_compat.sql) migration'ını çalıştır.
24. Sunucu servis rolü doğrulamasını desteklemek için [`20261128173000_service_role_claim_compat.sql`](../../supabase/migrations/20261128173000_service_role_claim_compat.sql) migration'ını çalıştır.
25. Hermes şifreli ayar kasasının servis rolü erişimini desteklemek için [`20261128180000_hermes_secret_role_claim_compat.sql`](../../supabase/migrations/20261128180000_hermes_secret_role_claim_compat.sql) migration'ını çalıştır.
26. Hermes'i metin modeli sağlayıcısı olarak kullanmak için [`20261128190000_hermes_text_model.sql`](../../supabase/migrations/20261128190000_hermes_text_model.sql) migration'ını çalıştır.
27. İçerik kampanyası taslaklarını kaydetmek, yeniden açmak ve onaylamak için [`20261128230000_campaign_drafts.sql`](../../supabase/migrations/20261128230000_campaign_drafts.sql) migration'ını çalıştır.
28. Instagram gönderi taslaklarını hesaba özel kaydedip cihazlar arasında yeniden açmak için [`20261130110000_meta_instagram_post_drafts.sql`](../../supabase/migrations/20261130110000_meta_instagram_post_drafts.sql) migration'ını çalıştır.
29. Instagram taslak RPC erişimini servis rolü anahtar biçimleriyle uyumlu hale getirmek için [`20261130160000_harden_meta_instagram_post_drafts_rpc.sql`](../../supabase/migrations/20261130160000_harden_meta_instagram_post_drafts_rpc.sql) migration'ını çalıştır.
30. Yayın yönetiminde en yeni işleri önce göstermek ve geçmişi güvenli sayfalamak için [`20261130170000_meta_publish_recent_history.sql`](../../supabase/migrations/20261130170000_meta_publish_recent_history.sql) migration'ını çalıştır.
31. Zamanlanmış Reels gönderilerinde isteğe bağlı Instagram müzik parçasını ve ses düzeylerini saklamak için [`20261201120000_meta_instagram_audio.sql`](../../supabase/migrations/20261201120000_meta_instagram_audio.sql) migration'ını çalıştır. Bu müzik özelliği Facebook Login ile bağlanan hesaplarda kullanılabilir.
32. Instagram'ın ilk video işleme hatasında Reels için tek bir yeni medya kapsayıcısı deneyebilmesi için [`20261201130000_meta_reel_transcode_retry.sql`](../../supabase/migrations/20261201130000_meta_reel_transcode_retry.sql) migration'ını çalıştır.
33. Supabase `sb_secret` anahtarıyla gelen servis rolü claim'ini tüm sunucu RPC'lerinde doğrulamak için [`20261201130000_service_role_claims_compat.sql`](../../supabase/migrations/20261201130000_service_role_claims_compat.sql) migration'ını çalıştır. Bu, müzikli Reels kuyruğu ve yayın işçisinin RPC çağrılarını da kapsar.
34. Yayın geçmişini galeri ve hesap bağlantısından bağımsız saklamak için [`20261202100000_meta_publish_history_archive.sql`](../../supabase/migrations/20261202100000_meta_publish_history_archive.sql) migration'ını çalıştır. Yeni kuyruğa alınan her içeriğin özel medya kopyası tutulur.
35. Arşivleme RPC'lerinin güncel Supabase servis rolü claim biçimiyle çalışması için [`20261202110000_meta_publish_service_role_claim_compat.sql`](../../supabase/migrations/20261202110000_meta_publish_service_role_claim_compat.sql) migration'ını çalıştır.
36. Instagram Insights kimlik bilgilerini mevcut yayın bağlantısını değiştirmeden ayrı ve şifreli saklamak için [`20261203120000_meta_insights_credentials.sql`](../../supabase/migrations/20261203120000_meta_insights_credentials.sql) migration'ını çalıştır.
37. Insights erişim belirteci RPC'lerinin Supabase servis rolü claim biçimleriyle uyumlu çalışması için [`20261203130000_meta_insights_service_role_claim_compat.sql`](../../supabase/migrations/20261203130000_meta_insights_service_role_claim_compat.sql) migration'ını çalıştır.
38. Sessiz kaynak videolara müzik eklenirken özgün ses düzeyinin `0` olmasına izin vermek ve veritabanı doğrulamasını API ile eşleştirmek için [`20261203140000_meta_reel_audio_mute.sql`](../../supabase/migrations/20261203140000_meta_reel_audio_mute.sql) migration'ını çalıştır.
39. Reels müzik arşivleme RPC'lerinin güncel servis rolü claim biçimiyle çalışması için [`20261203150000_meta_reel_audio_service_role_claim_compat.sql`](../../supabase/migrations/20261203150000_meta_reel_audio_service_role_claim_compat.sql) migration'ını çalıştır.
40. Yayın kuyruğunda kaynak gönderi ve Reels ayrıntılarını saklamak için [`20261203160000_meta_publish_job_archive_source.sql`](../../supabase/migrations/20261203160000_meta_publish_job_archive_source.sql) migration'ını çalıştır.
41. Yayın geçmişi arşivleme RPC'lerinin güncel servis rolü claim biçimiyle çalışması için [`20261203170000_meta_publish_history_archive_claim_compat.sql`](../../supabase/migrations/20261203170000_meta_publish_history_archive_claim_compat.sql) migration'ını çalıştır.
42. Yöneticiye özel Facebook Sayfası kimlik bilgilerini Instagram hesaplarından ayrı şifreli saklamak için [`20261203180000_meta_facebook_pages.sql`](../../supabase/migrations/20261203180000_meta_facebook_pages.sql) migration'ını çalıştır.
43. Facebook Sayfası metin/görsel yayın kuyruğunu, zamanlama ve geçmiş kayıtlarını oluşturmak için [`20261204100000_meta_facebook_page_publish_jobs.sql`](../../supabase/migrations/20261204100000_meta_facebook_page_publish_jobs.sql) migration'ını çalıştır.
44. Yayın geçmişi kayıtlarında medya ve gönderi ayrıntılarının anlık görüntüsünü saklamak için [`20261204120000_publication_history_snapshots.sql`](../../supabase/migrations/20261204120000_publication_history_snapshots.sql) migration'ını çalıştır.
45. Facebook Sayfası gönderi taslaklarını kaydedip yeniden düzenlemek için [`20261204153000_meta_facebook_page_post_drafts.sql`](../../supabase/migrations/20261204153000_meta_facebook_page_post_drafts.sql) migration'ını çalıştır.
46. Kampanya inceleme bağlantılarının ve geri bildirimlerinin güvenli biçimde saklanması için [`20261205090000_campaign_reviews.sql`](../../supabase/migrations/20261205090000_campaign_reviews.sql) migration'ını çalıştır.
47. Kullanıcı model-sağlayıcı tercihlerini servis rolü RPC'si üzerinden doğrulayıp kaydetmek için [`20261209120000_fix_provider_preference_save.sql`](../../supabase/migrations/20261209120000_fix_provider_preference_save.sql) migration'ını çalıştır.

**Alternatif: Supabase CLI ile migration'ları uygula.** Repo kökünde CLI oturumunu aç, yeni boş projeye bağlan ve uygulanacak listeyi önce ön izle:

```powershell
supabase login
supabase link
supabase db push --dry-run --remote
supabase db push --remote
```

`supabase link` sırasında yeni Supabase projesini seç. Dry-run listesinin bu repodaki migration'larla eşleştiğini doğruladıktan sonra gerçek push'u çalıştır. Sonra **Table Editor**'da tabloları ve **Storage**'da özel `media` alanını kontrol et. SQL Editor yolunu kullandıysan CLI push yapma; iki yöntemi aynı migration geçmişiyle eşleştirmeden karıştırmak şema hatalarına yol açar. Ayrıntılar için [Supabase migration dağıtım rehberi](https://supabase.com/docs/guides/deployment/database-migrations).

**Kontrol:** migration'lar başarıyla uygulandı, tablolar var ve `media` özel.

## 4. Kopyanı Vercel'e bağla

Vercel'de **Add New → Project** seç, gerekirse GitHub'ı bağla ve **kendi fork'unu** içe aktar. **Production Branch** alanında web klonunu içeren dalı seç (`web-first`; web kodunu kendi `main` dalına aldıysan `main`). Ayarlar:

| Ayar | Değer |
| --- | --- |
| Root directory | Repo kökü |
| Framework | Vite |
| Install command | `npm ci --ignore-scripts` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node.js | 24.x |

Repodaki Functions ve Queue trigger ayarını koru. Yalnızca statik dosya sunan bir host veya tek başına `dist/` yüklemek sunucu tarafını çalıştırmaz. Bir sonraki adımda ücretsiz plan zamanlayıcısını kur.

## 5. Sunucu ortam değişkenlerini gir

Ortam değişkeni, Vercel'in uygulamaya verdiği isimli bir ayardır. Kurulum ekranında veya **Project Settings → Environment Variables** bölümünde, Production ortamı için aşağıdakileri ekle. Değerleri kendi servis panellerinden al; GitHub'daki kaynak dosyaya yazma.

| Değişken | Girilecek değer | Gerekli mi? |
| --- | --- | --- |
| `SUPABASE_URL` | Projenin Connect penceresindeki URL'si | Evet |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable anahtar; eski `anon` anahtarı da kabul edilir | Evet |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase sunucu kimlik bilgisi: server secret veya eski `service_role` anahtarı; uygulamadaki değişken adı budur | Sunucunun iş ve görevleri için evet |
| `BANANA_USER_KEYS_ENCRYPTION_KEY` | 32 rastgele baytın Base64 değeri | Kullanıcı API anahtarları ve Meta belirteçlerini şifrelemek için zorunlu |
| `META_INSTAGRAM_LOGIN_APP_ID` | Meta > Instagram > API setup with Instagram login > Business login settings altındaki Instagram App ID | Yeni/doğrudan Instagram bağlantısı için |
| `META_INSTAGRAM_LOGIN_APP_SECRET` | Aynı ekrandaki Instagram App Secret | Yeni bağlantı ve token yenileme için; yalnızca sunucuda Secret olarak |
| `META_INSTAGRAM_LOGIN_REDIRECT_URI` | `https://<alan-adın>/api/meta/callback` | Instagram Business Login ayarlarına birebir aynı URL olarak eklenmeli; boşsa mevcut redirect değişkeni kullanılır |
| `META_INSTAGRAM_APP_ID` / `META_INSTAGRAM_APP_SECRET` | Önceki Facebook Login akışının kimlik bilgileri | Eski bağlantılar ve doğrudan Instagram giriş ayarı tamamlanana kadarki uyumluluk için koru |
| `META_INSTAGRAM_REDIRECT_URI` | `https://<alan-adın>/api/meta/callback` | Eski Facebook Login callback adresi; ayrıca yeni akış için varsayılan callback olarak kullanılabilir |
| `META_GRAPH_API_VERSION` | `v27.0` | İsteğe bağlı Graph API sürümü |
| `APP_URL` | Uygulamanın kök adresi, ör. `https://<alan-adın>` | OAuth dönüş yönlendirmesi için |
| `CRON_SECRET` | Parola yöneticinle ürettiğin yeni rastgele sır; tercihen en az 32 karakter | Evet |
| `OPENAI_API_KEY` | OpenAI anahtarı | GPT Image 2.5 ve/veya GPT-6.1 Sol için |
| `OPENROUTER_API_KEY` | OpenRouter anahtarı | Başlangıç yaratıcı modeli Opus 5.5 için |
| `ANTHROPIC_API_KEY` | Anthropic anahtarı | Opus 5.5'i doğrudan çalıştırır; ikisi de varsa OpenRouter'dan önce kullanılır |
| `GEMINI_API_KEY` | Google Gemini anahtarı | Gemini metin görevleri ve video analizi için |
| `FAL_KEY` | fal.ai anahtarı | Nano Banana, H3 Max ve desteklenen video ön işlemleri için |
| `EVOLINK_API_KEY` | EvoLink anahtarı | Seedance için |
| `YOUTUBE_API_KEY` | YouTube Data API v3 etkin Google Cloud projesinin anahtarı | YouTube araması için |

Supabase Connect penceresi ve **Settings → API Keys** bölümünden bilgileri al. Server secret/service-role anahtarı yalnızca sunucuda kalır. Uygulama arayüze yalnızca proje adresi ve publishable anahtarını verir. [Supabase anahtar türleri](https://supabase.com/docs/guides/getting-started/api-keys).

`BANANA_USER_KEYS_ENCRYPTION_KEY` için terminalde `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` çalıştırıp değeri Vercel'de **Secret** olarak sakla. Değerin yedeğini güvenli yerde tut; kaybolursa kullanıcıların saklı anahtarları çözülemez. Sağlayıcı anahtarları ve `CRON_SECRET` için de **Secret** kullan. İsimlerin başına `VITE_` ekleme; bu önek değerleri arayüz paketine açar. Workspace sağlayıcı anahtarları isteğe bağlıdır; kullanıcılar kendi anahtarlarını web uygulamasına kaydedebilir. [.env.example](../../.env.example) içindeki isteğe bağlı yönetici faturalama ayarları başlangıç için gerekmez. [Vercel ortam değişkenleri](https://vercel.com/docs/environment-variables).

## 5a. Ücretsiz plan zamanlayıcısını kur

Supabase Cron, korumalı iki Vercel uç noktasını dakikada bir çağırır. Supabase panelinde **Integrations → Cron** bölümünü açıp **pg_cron**, **pg_net** ve **Vault** özelliklerinin açık olduğunu doğrula. Vault'a `banana_studio_app_url` adıyla Vercel production adresini, `banana_studio_cron_secret` adıyla da Vercel'e kaydettiğin aynı `CRON_SECRET` değerini ekle. Ardından aşağıdaki SQL'i **SQL Editor**'da çalıştır. Secret Vault'ta kalır; SQL'e veya GitHub'a eklenmez:

```sql
select cron.schedule('banana-image-job-sweep', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'banana_studio_app_url') || '/api/image-job-sweep',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'banana_studio_cron_secret')),
    body := '{}'::jsonb
  );
$$);

select cron.schedule('banana-meta-publish-sweep', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'banana_studio_app_url') || '/api/meta/publish-sweep',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'banana_studio_cron_secret')),
    body := '{}'::jsonb
  );
$$);
```

Çalıştırmadan önce iki yer tutucuyu kendi değerlerinle değiştir. Kontrol için **Integrations → Cron → Jobs** bölümüne veya `cron.job_run_details` tablosuna bak; HTTP hataları `net._http_response` içinde görünür. `CRON_SECRET` değerini her iki serviste de gizli tut. Supabase, `pg_net` isteği sıradayken başlıkları geçici olarak saklar; veritabanı erişimini buna göre sınırla.

**Deploy** seç. Son adresini not al; örneğin `https://your-workspace.vercel.app`. Daha sonra değişken değiştirirsen yeniden deploy et; yalnızca kaydetmek mevcut yayını değiştirmez. Preview veya Development da kullanacaksan bunlar için ayrı test bilgileri ayarla.

**Kontrol:** Vercel adresinde uygulama açılıyor. **Workspace setup is required** görürsen Supabase URL/public anahtarını kontrol et ve devam etmeden yeniden deploy et. Sonra AI settings → Provider keys içinden hesap anahtarlarını kaydet.

## 6. Google girişini bağla

1. Supabase **Authentication** bölümünde Google sağlayıcısını aç, projenin callback URL'sini kopyala.
2. Google Cloud'da OAuth izin ekranını hazırla; **Web application** türünde OAuth client oluştur.
3. Vercel uygulama adresini JavaScript origin, Supabase callback'ini redirect URI olarak ekle.
4. Client ID ve client secret değerlerini Supabase Google sağlayıcısına gir, etkinleştir.
5. Supabase Auth URL ayarlarında Vercel adresini Site URL yap ve uygulama dönüş adresine izin ver. Girişten sonra uygulama kendi origin adresine döner.
6. Google izin uygulaması test modundaysa giriş yapacak hesabını test kullanıcısı ekle.

Burada **origin**, sayfa yolu olmadan sitenin başlangıç adresidir; örneğin `https://your-workspace.vercel.app`. Örneği aynen kopyalama, kendi adresini kullan:

| Alan | Girilecek değer |
| --- | --- |
| Google: authorized JavaScript origins | Vercel site adresin |
| Google: authorized redirect URIs | Vercel adresin değil, Supabase Google sağlayıcısından kopyaladığın callback |
| Supabase: Site URL | Vercel site adresin |
| Supabase: Redirect URLs | Uygulamanın dönüş için kullandığı Vercel origin adresinin aynısı; sonuna `/` eklenmiş biçimini de ekle |

Güncel panel adımları için [Supabase Google rehberi](https://supabase.com/docs/guides/auth/social-login/auth-google). OAuth bilgileri Gemini/YouTube API anahtarlarından ayrıdır; public arayüz koduna yazılmaz.

**Kontrol:** sitede Google ile giriş yapabiliyorsun. Bu aşamada uygulama erişimi hâlâ reddedilebilir; sıradaki adım ilk sahibini yetkilendirir.

## Instagram hesabını bağla

Yayın Cron'u, gönderi beklemede olmasa da süresi dolmasına yedi gün kala bağlı token'ları yeniler; planlanmış gönderilerin yetkili kalması için Cron açık olmalı.

Meta uygulamasında Instagram ürününü ve **API setup with Instagram login / Business Login settings** bölümünü etkinleştir. Uygulamanın Business türünde olması gerekir; Meta yöneticisinden Instagram App ID ve Instagram App Secret'ı al, yukarıdaki yeni değişkenlere sunucu Secret'ı olarak ekle ve `https://<alan-adın>/api/meta/callback` adresini OAuth redirect URI olarak birebir kaydet. İstenen kapsamlar `instagram_business_basic` ve `instagram_business_content_publish` olur. Üretimde uygulama rolü olmayan kullanıcıların hesapları için gerekli Advanced Access ve App Review onaylarını Meta'dan al; geliştirme/test sırasında kullanıcıyı uygulamaya test kullanıcısı olarak ekle. Bu doğrudan Instagram Login akışında kullanıcı Facebook Sayfası bağlamak zorunda değildir. Eski Facebook Login değişkenlerini, önceden bağlanmış hesaplar ve zamanlanmış işler için silme; hesap bazında doğru token ve Graph API host'u kullanılacaktır. Yeni kimlik bilgileri yoksa bağlantı düğmesi mevcut Facebook Login akışına geri döner. Meta uygulama ayarlarında gizlilik politikası URL'si ve **Data Deletion Request URL** olarak `https://<alan-adın>/api/meta/data-deletion` kaydet. Tüm migration'ları sırasıyla uygula; iki çoklu hesap migration'ını da dahil et ve Supabase Cron işlerini etkin bırak. Galeride bir görseli açıp **Schedule Instagram** ile gönderi, Reels veya Hikâye'yi seçtiğin bir veya birden fazla hesaba zamanlayabilirsin. **Automatic publishing** her bağlı hesap için ayrı ayarlanır ve başlangıçta kapalıdır. Kuyruktaki işi yayın öncesinde iptal edebilirsin. Web uygulaması yayın zamanında işi başlatır, Meta medyayı işleyene kadar durumu kontrol eder; özel galeri dosyası için zaman sınırlı imzalı erişim kullanır.

## 7. Yönetici hesabını etkinleştir

1. Kendi Google hesabınla siteye **bir kez giriş yap**; Supabase kullanıcıyı ve profilini oluştursun.
2. Supabase **Authentication → Users** bölümünde hesabın bulunduğunu kontrol et.
3. [bootstrap-owner.sql](../../scripts/bootstrap-owner.sql) dosyasını **yeni SQL Editor sorgusuna** kopyala. Yalnızca `replace-me@example.invalid` yerine doğrulanmış, küçük harfli kendi e-posta adresini yaz.
4. **Kendi** Supabase projenin SQL Editor'ünde çalıştır. E-postanı içeren değiştirilmiş dosyayı repoya kaydetme.
5. Sayfayı yenile/yeniden giriş yap. Yönetici erişimin açılmış olmalı. Diğer kullanıcıları uygulamanın yönetim kontrollerinden davet et.

Script, örnek adresi ve doğrulanmamış/bulunmayan hesapları özellikle reddeder. Kayıt olmak tek başına kimseyi yönetici yapmaz.

**Kontrol:** galeri ve yönetim kontrolleri açılır. Davet edilmemiş hesap hâlâ uygulamaya erişemez.

## 8. Uçtan uca kontrol et

1. **AI settings** bölümünde anahtarını girdiğin metin sağlayıcısını seç. Başlangıçtaki Opus 5.5 / Medium, Anthropic ya da OpenRouter ister.
2. Ayarladığın görsel modelini seç; örneğin OpenAI anahtarıyla GPT Image 2.5.
3. Kendi promptunla tek bir test görseli gönder. Bu gerçek sağlayıcı isteğidir, bakiyenden kullanım yapar.
4. Sonucun tamamlandığını, sayfayı yenileyince galeride kaldığını ve indirildiğini doğrula.
5. Vercel'de `banana-image-jobs` kuyruk tetikleyicisinin göründüğünü kontrol et. Supabase Cron'da `banana-image-job-sweep` ve `banana-meta-publish-sweep` işlerinin başarıyla çalıştığını doğrula.
6. YouTube kullanacaksan [özellik tablosundaki](models.md#video-ve-youtube) tüm anahtarları ekle; arama ve analizi ayrı dene.

Web alanın artık adresinden Windows, Mac ve mobil tarayıcılarla kullanılabilir. Bağımsız masaüstü veritabanından ayrıdır. Alan sahibi olarak servis kullanımını, depolamayı, yedekleri ve barındırma limitlerini takip et.

## Sorun giderme

| Gördüğün durum | Kontrol / sonraki adım |
| --- | --- |
| Zamanlanmış işler çalışmıyor | İki Supabase Cron işini, Vault secret adlarını, Vercel'deki `CRON_SECRET` değişkenini ve HTTP hataları için `net._http_response` tablosunu kontrol et. |
| “Workspace setup is required” | Supabase değişken adlarını, URL'yi ve publishable anahtarını kontrol et; yeniden deploy et. |
| Google redirect mismatch | Google'daki redirect URI ile Supabase callback'ini; uygulama adresi ile Supabase URL ayarlarını eşleştir. |
| Google girişi oluyor ama erişim reddediliyor | Bir kez girişten sonra doğrulanmış e-postanla owner bootstrap çalıştır. Diğer kullanıcılar için davet gerekir. |
| “Set your verified, lowercase owner email” | SQL Editor kopyasında örnek adresi değiştir; küçük harf ve boşluksuz doğru e-posta kullan. |
| Eksik sağlayıcı / reddedilen model | [Tablodan](models.md) modelin servisini bul; bakiye ve model erişimini kontrol et. |
| İş kuyrukta kalıyor veya kaydedilemiyor | Vercel kuyruk tetikleyicisini, Supabase Cron'u, service-role/sunucu sırrını ve Vercel fonksiyon hatalarını kontrol et. `media` özel kalsın, migration erişim kuralları korunsun. |
| Provider keys kaydı hata veriyor | Son migration'ın uygulandığını ve `BANANA_USER_KEYS_ENCRYPTION_KEY` ile `SUPABASE_SERVICE_ROLE_KEY` Vercel'de tanımlı olduğunu doğrula. Kişisel anahtar kaydı yeni deploy gerektirmez. |

Kod, log ve şema geliştirme için [geliştirici rehberine](development.md) devam et. Log/ekran görüntüsü paylaşmadan önce [SECURITY.md](../../SECURITY.md) dosyasını oku. Gereken ayarların doğruluk kaynağı uygulamanın sunucu kodu ve [başlangıç şemasıdır](../../supabase/migrations/20261019123903_banana_studio_baseline.sql).
