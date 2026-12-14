import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4187';

const previewBuild = process.env.APP_TEST_BUILD === '1';
const flags = '--mode test --host 127.0.0.1 --port 4187 --strictPort';
const output = 'node_modules/.cache/app-test';

export default defineConfig({
    testDir: './tests',
    testMatch: '**/*.spec.ts',
    workers: 2,
    use: {
        baseURL,
        channel: process.env.PLAYWRIGHT_CHANNEL,
        serviceWorkers: 'block',
    },
    projects: [
        { name: 'desktop', use: { viewport: { width: 1366, height: 920 } } },
        { name: 'mobile', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    ],
    webServer: {
        command: previewBuild
            ? `npm run build -- --mode test --outDir ${output} && npm run preview -- --outDir ${output} ${flags}`
            : `npm run dev -- ${flags}`,
        url: baseURL,
        reuseExistingServer: false,
        env: {
            GEMINI_API_KEY: 'test-only',
            VITE_SUPABASE_URL: 'https://fixture.supabase.invalid',
            VITE_SUPABASE_ANON_KEY: 'test-only',
            VITE_DEFAULT_USER_ID: 'demo',
        },
    },
});
