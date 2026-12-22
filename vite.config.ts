import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

let gitSha = 'dev';
try {
  gitSha = execSync('git rev-parse --short HEAD').toString().trim();
} catch {
  // fallback if git is unavailable
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __GIT_SHA__: JSON.stringify(gitSha),
  },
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
