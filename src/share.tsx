import React from 'react';
import { createRoot } from 'react-dom/client';
import { SharedFolder } from './components/SharedFolder';
import { LocaleProvider } from './i18n/LocaleProvider';
import './styles/sharedFolder.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode><LocaleProvider><SharedFolder /></LocaleProvider></React.StrictMode>);
