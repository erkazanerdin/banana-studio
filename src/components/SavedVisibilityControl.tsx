import { useLocale } from '../i18n/LocaleProvider';
import React from 'react';

export const SavedVisibilityControl: React.FC<{ isShared: boolean; disabled?: boolean; onChange: (shared: boolean) => void }> = ({ isShared, disabled, onChange }) => { const { t: __bsT } = useLocale(); return <label className="block text-[11px] text-gray-400">{__bsT("Visibility")}<select aria-label={__bsT("Saved reference visibility")} value={isShared ? 'shared' : 'private'} disabled={disabled} onChange={event => onChange(event.target.value === 'shared')} className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-[#121821] px-2 text-xs text-gray-100 outline-none focus:border-violet-400/60">
    <option value="private">{__bsT("Only this account")}</option><option value="shared">{__bsT("All users")}</option>
  </select>
  <span className="mt-1 block text-[10px] leading-4 text-gray-500">{isShared ? __bsT("All users can use this reference. Only you can edit it.") : __bsT("Visible only in this account.")}</span>
</label>; };
