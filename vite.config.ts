import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The site is a GitHub Pages project site, served from this sub-path.
  base: '/rainscope-kl/',
  build: { rollupOptions: { input: ['index.html', 'when-does-it-rain-in-malaysia/index.html', 'ms/index.html', 'ms/bila-musim-hujan-di-malaysia/index.html'] } },
  test: { include: ['tests/unit/**/*.test.ts'] },
});
