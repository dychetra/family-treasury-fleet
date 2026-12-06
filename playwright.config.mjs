// Screen tests (tests/e2e). The app runs against the LOCAL emulators with a
// "demo-" project id, so these tests can never touch the real family data.
// Run with: npm run test:e2e  (scripts/e2e.mjs starts the emulators).
import { defineConfig } from '@playwright/test';

const PORT = 5299;
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: /.*\.spec\.mjs/,
  timeout: 60000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  use: {
    baseURL: `http://localhost:${PORT}`, viewport: { width: 390, height: 844 }, trace: 'retain-on-failure',
    // calls: a pretend camera and microphone, already allowed
    permissions: ['microphone', 'camera'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }
  },
  webServer: {
    command: `npx vite --mode emulators --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120000,
    // a demo project for the emulators; values here win over .env files
    env: {
      VITE_FIREBASE_API_KEY: 'fake-api-key', VITE_FIREBASE_AUTH_DOMAIN: 'demo-family-e2e.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'demo-family-e2e', VITE_FIREBASE_STORAGE_BUCKET: 'demo-family-e2e.appspot.com',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '0', VITE_FIREBASE_APP_ID: '1:0:web:0', VITE_USE_EMULATORS: '1', VITE_RECEIPT_RELAY_URL: 'http://relay.test',
      // a stand-in web push key, so the notification switch shows (the test browser blocks notifications, nothing is sent)
      VITE_FIREBASE_VAPID_KEY: 'test-key'
    }
  }
});
