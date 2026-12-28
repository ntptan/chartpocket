import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { watchErrors } from './lib/errorLog';
import '@fontsource/ibm-plex-sans-thai/thai-400.css';
import '@fontsource/ibm-plex-sans-thai/thai-500.css';
import '@fontsource/ibm-plex-sans-thai/thai-600.css';
import '@fontsource/ibm-plex-sans-thai/thai-700.css';
import '@fontsource/ibm-plex-sans-thai/latin-400.css';
import '@fontsource/ibm-plex-sans-thai/latin-500.css';
import '@fontsource/ibm-plex-sans-thai/latin-600.css';
import '@fontsource/ibm-plex-sans-thai/latin-700.css';
import './styles/index.css';

watchErrors();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary place="app">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// iOS pans the whole page up for the keyboard and sometimes leaves it there
addEventListener('focusout', () => setTimeout(() => !document.activeElement?.matches('input,textarea,select') && window.scrollTo(0, 0), 50));
