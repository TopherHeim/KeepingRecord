import { expect, test } from '@playwright/test';

test.use({ javaScriptEnabled: false, serviceWorkers: 'block' });

test('homepage and discovery files work without JavaScript', async ({ page, request }) => {
    await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
        ? route.continue() : route.abort());
    await page.goto('/');
    await expect(page).toHaveTitle(/KeepingRecord.*Vinyl Collection Tracker/);
    await expect(page.getByRole('heading', { name: 'Track your vinyl collection for free' })).toBeVisible();
    const website = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText());
    expect(website).toMatchObject({ '@type': 'WebSite', name: 'KeepingRecord', url: 'https://keepingrecord.net/' });
    const robots = await request.get('/robots.txt');
    expect(await robots.text()).toContain('Sitemap: ' + website.url + 'sitemap.xml');
    const sitemap = await request.get('/sitemap.xml');
    expect(await sitemap.text()).toContain('<loc>' + website.url + '</loc>');
});
