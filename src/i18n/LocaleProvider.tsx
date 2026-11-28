import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type Language = 'tr' | 'en';
const STORAGE_KEY = 'banana-studio-language';
const tr: Record<string, string> = {
  'Opening your workspace…': 'Çalışma alanınız açılıyor…',
  'AI settings': 'Yapay zekâ ayarları', 'Close AI settings': 'Yapay zekâ ayarlarını kapat',
  'Loading AI settings…': 'Yapay zekâ ayarları yükleniyor…', 'Provider keys': 'Sağlayıcı anahtarları',
  'Workspace admin': 'Çalışma alanı yönetimi', 'Sign out': 'Çıkış yap',
  'Interface language': 'Arayüz dili', 'Türkçe': 'Türkçe', 'English': 'İngilizce',
  'Help & prompt guide': 'Yardım ve prompt rehberi', 'Prompt Coach': 'Prompt Koçu',
  'Start here': 'Buradan başlayın', 'Build prompt': 'Prompt oluştur', 'Copy prompt': 'Promptu kopyala',
  'Use this prompt': 'Bu promptu kullan', 'Copied': 'Kopyalandı', 'Close guide': 'Rehberi kapat',
  'What do you want to create?': 'Ne oluşturmak istiyorsunuz?', 'Subject': 'Konu / ana öğe',
  'Describe the scene': 'Sahneyi ve arka planı anlatın', 'Visual style': 'Görsel stil',
  'Camera and framing (optional)': 'Kamera ve kadraj (isteğe bağlı)',
  'Details to preserve (optional)': 'Korunması gerekenler (isteğe bağlı)',
  'Things to avoid (optional)': 'Kaçınılması gerekenler (isteğe bağlı)',
  'A clear subject, a specific scene, and a few visual details make a strong prompt.': 'Net bir ana öğe, belirgin bir sahne ve birkaç görsel ayrıntı güçlü bir prompt oluşturur.',
  'Enter a subject to build your prompt.': 'Prompt oluşturmak için bir ana öğe girin.',
  'Write your prompt in Turkish or English. The selected AI model may follow English visual terms more consistently.': 'Promptunuzu Türkçe veya İngilizce yazabilirsiniz. Seçtiğiniz yapay zekâ modeli İngilizce görsel terimleri daha tutarlı yorumlayabilir.',
  'No specific style': 'Belirli bir stil yok', 'Create an image': 'Bir görsel oluşturun',
  'Create a short video': 'Kısa bir video oluşturun', 'Edit an existing image': 'Mevcut bir görseli düzenleyin',
  'Create a social media post': 'Sosyal medya gönderisi oluşturun',
  'Choose a mode, select a model, describe the result, add references if useful, then select Generate.': 'Bir mod seçin, modelinizi belirleyin, istediğiniz sonucu anlatın, gerekiyorsa referans ekleyin ve Oluştur’u seçin.',
  'Use Generate for a direct result. Use Enhance to expand a short idea into a more detailed visual prompt.': 'Doğrudan sonuç için Oluştur’u kullanın. Kısa bir fikri ayrıntılı bir görsel prompta dönüştürmek için Promptu geliştir’i seçin.',
  'Image mode': 'Görsel modu', 'Video mode': 'Video modu', 'Generate': 'Oluştur', 'Enhance': 'Promptu geliştir',
  'Quick start': 'Hızlı başlangıç', 'Reference images': 'Referans görseller', 'Image generation': 'Görsel üretimi',
  'Video generation': 'Video üretimi', 'Choosing a model': 'Model seçimi', 'Prompt tips': 'Prompt ipuçları',
  'Troubleshooting': 'Sorun giderme', 'Loading dialog…': 'Pencere yükleniyor…',
  'Your workspace': 'Çalışma alanınız', 'This computer': 'Bu bilgisayar', 'Local workspace': 'Yerel çalışma alanı',
  'Welcome to Banana Studio': 'Banana Studio’ya hoş geldiniz',
  'Retry workspace connection': 'Çalışma alanı bağlantısını yeniden dene',
  'AI-powered image generation studio': 'Yapay zekâ destekli görsel üretim stüdyosu', 'Welcome back': 'Tekrar hoş geldiniz',
  'Sign in to access your personal gallery and start creating': 'Kişisel galeriniz ve içerik üretimi için giriş yapın',
  'Continue with Google': 'Google ile devam et', 'Redirecting...': 'Yönlendiriliyorsunuz…',
  'Access Denied': 'Erişim reddedildi', 'Your account is not authorized. Please contact an administrator to get access.': 'Hesabınız yetkili değil. Erişim için yöneticinizle iletişime geçin.',
  "Can't verify access": 'Erişim doğrulanamıyor', "The server could not be reached. Check your connection; we'll retry automatically.": 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin; yeniden denenecek.',
  'Retry now': 'Şimdi yeniden dene', 'Sign-out failed': 'Çıkış yapılamadı',
  'Your workspace is closed, but the server did not confirm the sign-out. Reload to continue.': 'Çalışma alanınız kapatıldı ancak sunucu çıkışı doğrulamadı. Devam etmek için sayfayı yenileyin.',
  'Reload': 'Sayfayı yenile', 'Your gallery is accessible only to you and authorized admins': 'Galerinizi yalnızca siz ve yetkili yöneticiler görebilir.',
  'Sign-in failed. Please try again.': 'Giriş yapılamadı. Lütfen tekrar deneyin.',
  'Generation prompt': 'Üretim promptu', 'Resize prompt field': 'Prompt alanını yeniden boyutlandır',
  'Drag up or down to resize the prompt': 'Prompt alanını yeniden boyutlandırmak için yukarı veya aşağı sürükleyin',
  'Describe the video...': 'Videoyu anlatın…', 'Describe the image you want to generate... Use @ to reference an image': 'Oluşturmak istediğiniz görseli anlatın… Görsele referans vermek için @ kullanın',
  'Describe the video you want to generate... Use @ to reference an image': 'Oluşturmak istediğiniz videoyu anlatın… Görsele referans vermek için @ kullanın',
  'Enhance prompt': 'Promptu geliştir', 'Revert': 'Geri al', 'Generate image': 'Görsel oluştur',
  'Model': 'Model', 'Aspect Ratio': 'En-boy oranı', 'Resolution': 'Çözünürlük',
  'Loading references...': 'Referanslar yükleniyor…', 'Uploading video...': 'Video yükleniyor…',
  'Re-enhance required': 'Yeniden geliştirme gerekli', 'Brainstorm Ideas': 'Brainstorm fikirleri',
  'Close Brainstorm': 'Brainstorm’u kapat', 'Simple': 'Basit', 'Brainstorm & generate': 'Fikir üret ve görsel oluştur',
  'Selected': 'Seçildi', 'Select': 'Seç', 'New Folder': 'Yeni klasör', 'Search gallery': 'Galeride ara',
  'Search': 'Ara', 'Open Help Center': 'Yardım merkezini aç', 'Help Center': 'Yardım merkezi',
  'Notifications': 'Bildirimler', 'Favorite': 'Favorilere ekle', 'Download': 'İndir', 'Delete': 'Sil',
  'Create Folder': 'Klasör oluştur', 'Cancel': 'İptal', 'Close': 'Kapat', 'History': 'Geçmiş',
  'All': 'Tümü', 'Images': 'Görseller', 'Videos': 'Videolar', 'No results': 'Sonuç bulunamadı',
  'Loading…': 'Yükleniyor…', 'Clear history': 'Geçmişi temizle', 'Folder': 'Klasör',
};

type LocaleContextValue = { language: Language; setLanguage: (language: Language) => void; t: (text: string) => string };
const LocaleContext = createContext<LocaleContextValue>({ language: 'tr', setLanguage: () => {}, t: text => tr[text] || text });

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    try { return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'tr'; } catch { return 'tr'; }
  });
  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* storage may be unavailable */ }
  }, []);
  const t = useCallback((text: string) => language === 'tr' ? (tr[text] || text) : text, [language]);
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() { return useContext(LocaleContext); }
