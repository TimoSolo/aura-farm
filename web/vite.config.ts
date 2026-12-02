import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { androidAssets, buildStamp, poseAssets, serviceWorker } from './build/plugins.ts';

const root = resolve(import.meta.dirname, 'app');
const sw = resolve(root, 'sw.ts');
const stamp = buildStamp();

export default defineConfig({
  root,
  publicDir: resolve(root, 'public'),
  plugins: [preact(), androidAssets(), poseAssets(), serviceWorker(sw)],
  define: {
    __AF_BUILD__: JSON.stringify(stamp),
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: { index: resolve(root, 'index.html'), sw },
    },
  },
  server: { host: true },
});
