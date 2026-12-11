import { readFileSync } from 'node:fs';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { headersForPattern, parseHeadersFile } from './config/security-headers.ts';

// The API is served under the web origin (`/api`) in development and preview, like the `/api` proxy
// in production, so the session cookie is first-party and CORS is not involved.
const apiProxy = {
  '/api': { target: 'http://localhost:3000', changeOrigin: false },
};

// `npm run preview` sends the same `/*` security headers as Cloudflare Pages (public/_headers), so a
// CSP violation shows up locally before a deploy. Dev keeps Vite's defaults: its HMR client needs
// inline styles and a websocket that the production policy blocks.
const productionHeaders = headersForPattern(
  parseHeadersFile(readFileSync(new URL('./public/_headers', import.meta.url), 'utf8')),
  '/*',
);

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
    headers: productionHeaders,
  },
});
