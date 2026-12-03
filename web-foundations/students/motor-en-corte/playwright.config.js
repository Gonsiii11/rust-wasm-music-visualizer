import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/e2e',
  // GitHub Pages CI can run Chromium with software WebGL; allow stateful audio tests
  // to finish without changing the behavior or the assertions.
  timeout: 60000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4173/rust-wasm-music-visualizer/',
    browserName: 'chromium',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    // Opt-in for local evidence captures: PW_GPU=1 renders on the real GPU instead of SwiftShader.
    launchOptions: { args: process.env.PW_GPU ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [] },
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/rust-wasm-music-visualizer/',
    env: { GITHUB_ACTIONS: 'true' },
    reuseExistingServer: false,
    timeout: 60000,
  },
});
