import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Inline JS + CSS into one self-contained dist/index.html.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: {
    outDir: 'dist',
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 100_000,
  },
});
