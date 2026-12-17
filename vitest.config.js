import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    globals: false,
    environment: 'jsdom',
    setupFiles: ['tests/setup.js'],
    environmentOptions: {
      jsdom: {
        url: 'http://localhost:3000/',
      },
    },
  },
});
