import { defineConfig } from '@playwright/test';

/**
 * Three projects:
 *  - e2e:    smoke tests of the full game flow (tests/e2e)
 *  - beauty: hero-shot capture for art review (tests/beauty) → `npm run shots`
 *  - fx:     visual-comfort audit screenshots (tests/fx) → `npm run shots:fx`
 * Headless Chromium renders WebGL with SwiftShader, so FPS numbers from here are not
 * representative of a real GPU; draw calls and triangle counts are.
 */
export default defineConfig({
  timeout: 300_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    viewport: { width: 1280, height: 720 },
    launchOptions: {
      args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'e2e', testDir: 'tests/e2e' },
    { name: 'beauty', testDir: 'tests/beauty' },
    { name: 'fx', testDir: 'tests/fx' },
  ],
});
