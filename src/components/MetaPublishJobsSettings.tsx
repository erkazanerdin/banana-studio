import { useLocale } from '../i18n/LocaleProvider';
import React from 'react';
import { ArrowUpRight, CalendarClock } from 'lucide-react';

export function MetaPublishJobsSettings({ onOpenDashboard }: { onOpenDashboard: () => void }) {
  const { t } = useLocale();
  return <section className="space-y-3 border-t border-white/10 pt-5" aria-labelledby="meta-jobs-title">
    <div className="flex items-center gap-2"><CalendarClock size={16} className="text-fuchsia-300" /><h3 id="meta-jobs-title" className="font-semibold">{t('Instagram publishing manager')}</h3></div>
    <p className="text-xs leading-relaxed text-gray-400">{t('See every scheduled, publishing, published, failed and cancelled post in one searchable dashboard.')}</p>
    <button type="button" onClick={onOpenDashboard} className="flex w-full items-center justify-center gap-2 rounded-lg border border-fuchsia-400/20 bg-fuchsia-500/10 px-3 py-2.5 text-sm text-fuchsia-100 hover:bg-fuchsia-500/15">{t('Open publishing dashboard')}<ArrowUpRight size={15} /></button>
  </section>;
}
