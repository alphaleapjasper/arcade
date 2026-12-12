import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Static multi-page site. base './' keeps every URL relative, so the build works at
// https://<user>.github.io/<repo>/ or any other folder.
export default defineConfig({
  base: './',
  server: { fs: { allow: ['..'] } },   // the Charge rules and levels live in ../game
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: {
        gallery: resolve(import.meta.dirname, 'index.html'),
        pulse: resolve(import.meta.dirname, 'pulse/index.html'),
        charge: resolve(import.meta.dirname, 'charge/index.html'),
      },
    },
  },
});
