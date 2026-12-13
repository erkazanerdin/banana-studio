import './styles/index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { validateWorkspaceConfig } from './lib/config/runtimeConfig';
import { getStoredLanguage, translateText } from './i18n/LocaleProvider';
import { captureOAuthStartupSnapshot } from './lib/auth/oauthStartupSnapshot';

// Preserve the OAuth return code in memory before the async workspace-config
// bootstrap and Supabase client initialization can inspect or clean the URL.
captureOAuthStartupSnapshot();

// A deployment can replace hashed lazy chunks while an existing tab still has
// the previous entry bundle. Recover once by loading the current HTML instead
// of leaving actions such as video generation stuck on a stale chunk URL.
const PRELOAD_RECOVERY_KEY = 'atomic-studio:preload-recovery';
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  let alreadyReloaded = false;
  try {
    alreadyReloaded = sessionStorage.getItem(PRELOAD_RECOVERY_KEY) === '1';
    if (!alreadyReloaded) sessionStorage.setItem(PRELOAD_RECOVERY_KEY, '1');
  } catch {
    // Storage can be disabled; the reload is still useful even without a loop guard.
  }
  if (!alreadyReloaded) window.location.reload();
});
window.setTimeout(() => {
  try { sessionStorage.removeItem(PRELOAD_RECOVERY_KEY); } catch { /* Ignore unavailable storage. */ }
}, 20_000);

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
const language = getStoredLanguage();
document.documentElement.lang = language;
const t = (text: string) => translateText(text, language);
root.render(<div role="status" style={{ color: '#d1d5db', padding: 48 }}>{t('Opening Atomic Studio…')}</div>);
const start = async () => {
  try {
    const response = await fetch('/api/workspace-config', { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) throw new Error('Workspace setup is required.');
    window.__BANANA_STUDIO_CONFIG__ = Object.freeze(validateWorkspaceConfig(await response.json()));
    const { default: App } = await import('./App');
    root.render(<React.StrictMode><App /></React.StrictMode>);
  } catch {
    root.render(<main style={{ maxWidth: 560, margin: '12vh auto', padding: 32, color: '#e5e7eb', fontFamily: 'system-ui' }}>
      <h1>{t('Welcome to Atomic Studio')}</h1>
      <p>{t('This deployment needs its own workspace configuration. Follow the self-hosting guide to connect your Supabase project and server API keys.')}</p>
      <p>{t('Provider keys belong on your server. Never paste them into a browser console or a public configuration field.')}</p>
      <a href="https://github.com/orkunisitmak/banana-studio#self-hosting" style={{ color: '#b5e92a' }}>{t('Open the setup guide')}</a>
      <div style={{ marginTop: 24 }}>
        <button type="button" onClick={() => void start()} style={{ border: '1px solid #49515d', borderRadius: 8, padding: '10px 16px', color: '#f3f4f6', background: '#161b22', cursor: 'pointer' }}>
          {t('Retry workspace connection')}
        </button>
      </div>
    </main>);
  }
};
void start();
