import 'bootstrap/dist/css/bootstrap.min.css';
// Theme overrides must come right after Bootstrap, so they win by order.
import './core/layout/theme.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app/App';
import { I18nProvider } from './core/i18n/i18n-context';
import { messages } from './i18n/messages';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element "#root" not found in index.html.');
}

createRoot(rootElement).render(
  <StrictMode>
    <I18nProvider messages={messages}>
      <App />
    </I18nProvider>
  </StrictMode>,
);
