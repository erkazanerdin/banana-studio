import React from 'react';
import { createRoot } from 'react-dom/client';
import { LocaleProvider } from './i18n/LocaleProvider';
import { CampaignReviewPage } from './components/CampaignReviewPage';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode><LocaleProvider><CampaignReviewPage /></LocaleProvider></React.StrictMode>);
