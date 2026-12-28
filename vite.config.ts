import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0 },
  server: { proxy: { '/v1': 'http://127.0.0.1:8106', '/mcp': 'http://127.0.0.1:8106' } },
  test: { root: '.', include: ['test/**/*.test.ts'] },
});
