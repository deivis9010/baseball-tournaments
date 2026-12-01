import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The API is served under the web origin (`/api`) in development and preview, like the `/api` proxy
// in production, so the session cookie is first-party and CORS is not involved.
const apiProxy = {
  '/api': { target: 'http://localhost:3000', changeOrigin: false },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
});
