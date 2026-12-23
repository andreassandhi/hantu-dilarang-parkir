import { defineConfig } from 'vite';

export default defineConfig({
  // Path relatif: hasil build berjalan di subfolder GitHub Pages maupun di root domain.
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900, // Three.js saja sudah di atas batas bawaan 500 kB
  },
});
