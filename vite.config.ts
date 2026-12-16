/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  base: '/chartpocket/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'ChartPocket',
        short_name: 'ChartPocket',
        description: 'Mobile-first trading charts, alerts and portfolio',
        theme_color: '#0c131e',
        background_color: '#0c131e',
        display: 'standalone',
        // same as ET Works (full screen on iPhone): with 'any', iOS 26 home-screen apps leave
        // a status-bar-high band under the bottom menu
        orientation: 'portrait',
        id: '/chartpocket/',
        lang: 'th',
        start_url: '/chartpocket/',
        scope: '/chartpocket/',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: { globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,woff2}'] },
      devOptions: { enabled: false },
    }),
  ],
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
