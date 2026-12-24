import { defineConfig } from 'vitest/config';
import { pages } from './scripts/pages.ts';

export default defineConfig({
  base: './',
  build: { target: 'es2023', chunkSizeWarningLimit: 1200 },
  plugins: [pages()],
  test: { include: ['tests/**/*.test.ts'] },
});
