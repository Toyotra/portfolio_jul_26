import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        old: resolve(import.meta.dirname, 'old/index.html'),
        new: resolve(import.meta.dirname, 'new/index.html'),
      },
    },
  },
});
