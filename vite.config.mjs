import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Evita que o HMR tente observar artefatos de build (arquivos temporários
    // travados pelo electron-builder derrubavam o servidor com EBUSY).
    watch: {
      ignored: [
        '**/dist/**',
        '**/release/**',
        '**/updates/**',
        '**/.build-out/**',
        '**/.icon-test*/**',
      ],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome114',
  },
});
