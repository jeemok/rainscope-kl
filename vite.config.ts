import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The site is a GitHub Pages project site, served from this sub-path.
  base: '/rainscope-kl/',
  test: { include: ['tests/unit/**/*.test.ts'] },
});
