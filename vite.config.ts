/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// `vite preview` serves the production build with the same security headers as vercel.json,
// so the end-to-end tests run under the real Content-Security-Policy. HSTS and
// upgrade-insecure-requests are dropped locally because preview runs on plain http.
interface VercelHeaders {
  headers: { source: string; headers: { key: string; value: string }[] }[];
}
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as VercelHeaders;
const securityHeaders = Object.fromEntries(
  (vercel.headers.find((h) => h.source === '/(.*)')?.headers ?? [])
    .filter((h) => h.key !== 'Strict-Transport-Security')
    .map((h) => [
      h.key,
      h.value
        .replace('; upgrade-insecure-requests', '')
        // Chrome logs a console warning for these two opt-outs; they stay in production, not in preview.
        .replace(', browsing-topics=(), interest-cohort=()', ''),
    ]),
);

export default defineConfig({
  plugins: [react()],
  server: { port: 5401, strictPort: true },
  preview: { port: 5401, strictPort: true, headers: securityHeaders },
  build: {
    target: 'es2022',
    sourcemap: false,
    // Never inline assets as data: URIs; the CSP allows fonts and images from 'self' only.
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react';
          if (id.includes('node_modules/dexie')) return 'dexie';
          if (id.includes('node_modules/@phosphor-icons')) return 'icons';
          return undefined;
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
