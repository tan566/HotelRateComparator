import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@hotel-rate/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/supplierA': 'http://localhost:4000',
      '/supplierB': 'http://localhost:4000',
      '/health': 'http://localhost:4000',
    },
  },
});
