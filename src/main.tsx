import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '@fontsource/ibm-plex-sans-thai/thai-400.css';
import '@fontsource/ibm-plex-sans-thai/thai-500.css';
import '@fontsource/ibm-plex-sans-thai/thai-600.css';
import '@fontsource/ibm-plex-sans-thai/thai-700.css';
import '@fontsource/ibm-plex-sans-thai/latin-400.css';
import '@fontsource/ibm-plex-sans-thai/latin-500.css';
import '@fontsource/ibm-plex-sans-thai/latin-600.css';
import '@fontsource/ibm-plex-sans-thai/latin-700.css';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// iOS home-screen apps (iOS 26): 100dvh and fixed bottom:0 stop short of the screen bottom,
// leaving a dead band under the bottom menu. In standalone mode use the real screen height.
function fitScreen() {
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!standalone) return document.documentElement.style.removeProperty('--app-h');
  const portrait = matchMedia('(orientation: portrait)').matches;
  const screenH = portrait ? Math.max(screen.height, screen.width) : Math.min(screen.height, screen.width);
  // at least what the browser reports, at most the physical screen
  document.documentElement.style.setProperty('--app-h', `${Math.max(innerHeight, screenH)}px`);
}
fitScreen();
addEventListener('resize', fitScreen);
addEventListener('orientationchange', () => setTimeout(fitScreen, 300));
// iOS pans the whole page up for the keyboard and sometimes leaves it there
addEventListener('focusout', () => setTimeout(() => !document.activeElement?.matches('input,textarea,select') && window.scrollTo(0, 0), 50));
