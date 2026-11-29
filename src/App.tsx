import { useLocale } from './i18n/LocaleProvider';
import React from 'react';
import { AuthBoundary } from './components/AuthBoundary';
import { LocaleProvider } from './i18n/LocaleProvider';

const AuthorizedWorkspace = React.lazy(() => import('./AuthorizedWorkspace').then(module => ({ default: module.AuthorizedWorkspace })));

export default function App() {
  const { t: __bsT } = useLocale();
  return <LocaleProvider><AuthBoundary>{({ userId, profile }, onSignOut) => (
    <React.Suspense fallback={<div role="status" className="grid h-screen place-items-center bg-[#0d1117] text-sm text-gray-300">{__bsT("Opening your workspace…")}</div>}>
      <AuthorizedWorkspace key={userId} userId={userId} userProfile={profile} onSignOut={onSignOut} />
    </React.Suspense>
  )}</AuthBoundary></LocaleProvider>;
}
