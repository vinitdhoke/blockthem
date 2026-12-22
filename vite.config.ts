import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/ws': {
        target: 'ws://localhost:8787',
        ws: true,
      },
      '/health': {
        target: 'http://localhost:8787',
      },
      '/leaderboard': {
        target: 'http://localhost:8787',
      },
      '/api': {
        target: 'http://localhost:8787',
      },
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
});
