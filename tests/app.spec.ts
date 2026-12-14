import type { Page } from '@playwright/test';
import { album, button, expect, test } from './fixtures';

test('visitor, signup prompt, login, and confirmed logout', async ({ page, db }) => {
    db.login = false;
    await page.goto('/');
    await expect(page.getByText('Sample Record', { exact: true })).toBeVisible();
    await expect(page.getByTitle('Remove Record')).toHaveCount(0);
    await page.getByText(/Start your collection/).click();
    await expect(page.getByPlaceholder('Username')).toBeVisible();
    await button(page, 'Cancel').click();
    await page.getByTitle('Log In', { exact: true }).click();
    await page.getByPlaceholder('Email').fill('collector@example.invalid');
    await page.getByPlaceholder('Password').fill('local-fixture');
    await page.getByPlaceholder('Password').press('Enter');
    await expect(page.getByText('Blue Sky', { exact: true })).toBeVisible();
    await page.getByTitle('Settings').click();
    await button(page, 'Log out').click();
    await button(page, 'Log Out').click();
    await expect(page.getByText('Sample Record', { exact: true })).toBeVisible();
    expect(db.reads).toEqual(['demo', 'me', 'demo']);
});

test('add, reject a duplicate, retain a failed edit, cancel and confirm deletion', async ({ page, db }) => {
    await page.goto('/');
    const title = page.getByPlaceholder('e.g. IV');
    const artist = page.getByPlaceholder('e.g. Led Zeppelin');
    await page.getByTitle('Add Record').click();
    await artist.fill('Test Artist');
    await title.fill('blue sky');
    await button(page, 'Add to Vault').click();
    await expect(page.getByText(/already in your vault/)).toBeVisible();
    await title.fill('B Side');
    await button(page, 'Add to Vault').click();
    const card = page.locator('.record-tile').filter({ hasText: 'B Side' });
    await card.hover();
    await card.getByTitle('Edit Record').click();
    await title.fill('New Title');
    db.failWrite = true;
    await button(page, 'Save Changes').click();
    await expect(page.getByText(/Failed to update record/)).toBeVisible();
    await expect(title).toHaveValue('New Title');
    db.failWrite = false;
    await button(page, 'Save Changes').click();
    const renamed = page.locator('.record-tile').filter({ hasText: 'New Title' });
    await renamed.hover();
    await renamed.getByTitle('Remove Record').click();
    await button(page, 'Cancel').click();
    await renamed.hover();
    await renamed.getByTitle('Remove Record').click();
    await button(page, 'Remove').click();
    await expect(renamed).toHaveCount(0);
    expect(db.albums).toHaveLength(5);
});

test('opening preference, wishlist move, recommendations and statistics', async ({ page, db }) => {
    db.profile.pref_opening_tab = 'WISHLIST';
    await page.goto('/');
    await expect(page.getByText('Your Wishlist')).toBeVisible();
    await page.locator('.record-tile').hover();
    await page.getByTitle('Add to Collection').click();
    await expect(page.getByText('Your wishlist is empty.')).toBeVisible();
    await button(page, 'Get AI Suggestions').click();
    await page.getByTitle('Add to Wishlist').click();
    await expect(page.locator('.record-tile')).toContainText('Suggestion');
    await button(page, 'Stats').click();
    await expect(page.getByText('Total Records')).toBeVisible();
    await button(page, 'Collection').click();
    await expect(page.locator('.record-tile')).toHaveCount(2);
    expect(db.reads).toEqual(['me']);
});

test('friend viewing keeps settings, share and CSV duplicate checks on the owner', async ({ page, db }) => {
    await page.goto('/');
    await expect(page.getByTitle('Settings')).toBeVisible();
    await button(page, 'Friends').click();
    await button(page, 'Compare').click();
    await page.getByText("View friend's shelf").click();
    await expect(page.getByText("friend's Collection")).toBeVisible();
    await expect(page.getByTitle('Edit Record')).toHaveCount(0);
    await page.getByTitle('Settings').click();
    await expect(page.getByText(/@collector · 1 records/)).toBeVisible();
    await button(page, 'Share link').click();
    await expect(page.getByText(/1 records · public/)).toBeVisible();
    await page.getByTitle('Close').click();
    await page.getByText('Import from Discogs').click();
    await page.locator('input[type=file]').setInputFiles({
        name: 'collection.csv', mimeType: 'text/csv',
        buffer: Buffer.from('Artist,Title,Released\nTest Artist,Blue Sky,1991\nTest Artist,Far Away,2001'),
    });
    await button(page, 'Import 1').click();
    await expect(page.getByText(/Imported 1 record!/)).toBeVisible();
    await expect(page.getByText("friend's Collection")).toBeVisible();
    expect(db.albums.filter(a => a.user_id === 'me' && a.title === 'Far Away')).toHaveLength(1);
    await button(page, 'Friends').click();
    await page.getByText('Your Collection', { exact: true }).click();
    await expect(page.locator('.record-tile')).toHaveCount(2);
});

test('a failed page can be retried without losing the rest of a large collection', async ({ page, db }) => {
    db.albums = Array.from({ length: 1001 }, (_, i) => album(String(i), 'Album ' + i));
    db.failRead = true;
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText("Couldn't load");
    db.failRead = false;
    await button(page, 'Try again').click();
    await expect(page.getByText(/1001 records/)).toBeVisible({ timeout: 15000 });
    await page.getByPlaceholder('Search your collection...').fill('Album 1000');
    await expect(page.locator('.record-tile')).toHaveCount(1);
    expect(db.reads).toHaveLength(4);
});

test('settings, sharing, password and deletion confirmation', async ({ page, db }) => {
    await page.goto('/');
    await page.getByTitle('Settings').click();
    await button(page, 'Edit').click();
    await page.getByPlaceholder('Type anything...').fill('orange');
    await button(page, 'Save').click();
    await page.getByText('Username', { exact: true }).click();
    await page.locator('input[maxlength="20"]').fill('recordfan');
    await button(page, 'Save').click();
    await expect(page.getByText(/@recordfan/)).toBeVisible();
    await page.getByText('Opening tab', { exact: true }).click();
    await button(page, 'Share link').click();
    await page.getByRole('switch', { name: 'Link is live' }).click();
    await expect(page.getByText(/1 records · private/)).toBeVisible();
    await page.getByTitle('Close').click();
    await button(page, 'Change password').click();
    await expect(page.getByText('Set a new password')).toBeVisible();
    await button(page, 'Cancel').click();
    await page.getByText('Delete account', { exact: true }).click();
    await button(page, 'Cancel').click();
    expect(db.deletions).toBe(0);
    expect(db.profile).toMatchObject({ is_public: false, avatar_icon: 'orange', pref_opening_tab: 'WISHLIST' });
    await page.getByText('Delete account', { exact: true }).click();
    await button(page, 'Delete Forever').click();
    await expect(page.getByText('Sample Record', { exact: true })).toBeVisible();
    expect(db.deletions).toBe(1);
});

async function fakeCamera(page: Page, holdFrame = false) {
    await page.addInitScript(hold => {
        let frames = 0;
        Object.defineProperty(window, 'BarcodeDetector', { value: class {
            static async getSupportedFormats() { return ['ean_13']; }
            async detect() {
                if (hold && ++frames >= 2) {
                    document.documentElement.dataset.held = 'yes';
                    await new Promise(resolve => window.addEventListener('releaseFrame', resolve, { once: true }));
                    hold = false;
                }
                return [{ rawValue: '1234567890123' }];
            }
        } });
        navigator.mediaDevices.getUserMedia = async () => new MediaStream();
        HTMLMediaElement.prototype.play = async () => {};
    }, holdFrame);
}

test('scanner saves to the requested shelf using simulated camera frames', async ({ page, db }) => {
    await fakeCamera(page);
    await page.goto('/');
    await expect(page.getByText('Your Collection')).toBeVisible();
    await button(page, 'Wishlist').click();
    await page.getByTitle('Scan Barcode').click();
    await button(page, 'Scan with Camera').click();
    await expect(page.getByText('Scanned Album', { exact: true })).toBeVisible();
    expect(db.albums.find(a => a.title === 'Scanned Album')).toMatchObject({ status: 'wishlist', user_id: 'me' });
    await button(page, 'Collection').click();
    await page.getByTitle('Scan Barcode').click();
    await button(page, 'Scan with Camera').click();
    await expect(page.getByText(/already in your vault/)).toBeVisible();
    await expect(page.getByText('Align Barcode in Box')).toHaveCount(0);
    expect(db.albums.filter(a => a.title === 'Scanned Album')).toHaveLength(1);
});

test('settings suspend the idle timer and the showcase can be exited', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    await page.getByTitle('Settings').click();
    await page.clock.fastForward(61000);
    await button(page, 'Back').click();
    await expect(page.getByText('Your Collection')).toBeVisible();
    await page.clock.fastForward(61000);
    await page.getByRole('button', { name: /Exit/ }).click();
    await expect(page.getByText('Your Collection')).toBeVisible();
});

test('shake opens the current collection and leaves an open review alone', async ({ page, db }) => {
    db.albums.push(album('6', 'Other Record'));
    await page.clock.install();
    await page.addInitScript(() => {
        Object.defineProperty(window, 'DeviceMotionEvent', { value: class {} });
    });
    await page.goto('/');
    await expect(page.getByTitle('Settings')).toBeVisible();
    await expect(page.getByText('Your Collection')).toBeVisible();
    const shake = (choice: number) => page.evaluate(random => {
        const original = Math.random;
        Math.random = () => random;
        const motion = Object.assign(new Event('devicemotion'), { acceleration: { x: 40, y: 0, z: 0 } });
        window.dispatchEvent(motion);
        Math.random = original;
    }, choice);
    await shake(0);
    await expect(page.getByRole('dialog')).toHaveAccessibleName('Blue Sky by Test Artist');
    const draft = page.getByLabel('Short review');
    await draft.fill('Still writing');
    await page.clock.fastForward(3000);
    await shake(0.95);
    await expect(draft).toHaveValue('Still writing');
    await draft.blur();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('cancel during a barcode lookup discards the result and allows another scan', async ({ page, db }) => {
    await fakeCamera(page);
    const lookup = '**/.netlify/functions/discogs-proxy?barcode=*';
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(lookup, async route => {
        await held;
        await route.fulfill({ json: { canonicalArtist: 'Artist', canonicalAlbum: 'Cancelled' } });
    }, { times: 1 });
    await page.goto('/');
    const requested = page.waitForRequest(lookup);
    await page.getByTitle('Scan Barcode').click();
    await button(page, 'Scan with Camera').click();
    await requested;
    const aborted = page.waitForEvent('requestfailed', req => req.url().includes('?barcode='));
    await button(page, 'Cancel').click();
    release();
    await aborted;
    await page.getByTitle('Scan Barcode').click();
    await button(page, 'Scan with Camera').click();
    await expect(page.getByText('Scanned Album', { exact: true })).toBeVisible();
    expect(db.albums.some(row => row.title === 'Cancelled')).toBe(false);
});

test('password recovery opens without settings and accepts a matching password', async ({ page, db }) => {
    db.login = false;
    await page.goto('/#access_token=fixture-token&refresh_token=fixture-refresh&expires_in=3600&token_type=bearer&type=recovery');
    await expect(page.getByText('Set a new password')).toBeVisible();
    await page.getByPlaceholder('New password', { exact: true }).fill('local-fixture');
    await page.getByPlaceholder('Confirm new password').fill('local-fixture');
    await button(page, 'Save password').click();
    await expect(page.getByText('Password updated!')).toBeVisible();
    await expect(page.getByText('Blue Sky', { exact: true })).toBeVisible();
    await expect(button(page, 'Back')).toHaveCount(0);
});

test('rejected preferences revert to the saved values', async ({ page, db }) => {
    await page.goto('/');
    await page.getByTitle('Settings').click();
    const toggle = page.getByRole('switch', { name: 'Showcase mode' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    db.failWrite = true;
    await toggle.click();
    await expect(page.getByText('Failed to save settings.')).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(db.profile.pref_showcase).toBe(true);
});

test('logout in a second tab clears a pending delete and the private shelf', async ({ page, db }) => {
    await page.goto('/');
    await page.locator('.record-tile').hover();
    await page.getByTitle('Remove Record').click();
    await expect(button(page, 'Remove')).toBeVisible();
    const other = await page.context().newPage();
    await other.goto('/');
    await other.getByTitle('Settings').click();
    await button(other, 'Log out').click();
    await button(other, 'Log Out').click();
    for (const tab of [other, page]) {
        await expect(tab.getByText('Sample Record', { exact: true })).toBeVisible();
        await expect(tab.getByTitle('Settings')).toHaveCount(0);
        await expect(button(tab, 'Remove')).toHaveCount(0);
    }
    expect(db.albums).toHaveLength(5);
});

test('profile read failures never trigger a new username claim', async ({ page, db }) => {
    await page.route('**/rest/v1/vault_users*', route => route.fulfill({
        status: 400, json: { message: 'Profile unavailable' },
    }));
    const failed = page.waitForEvent('console', entry => entry.text().includes('Could not load profile'));
    await page.goto('/');
    await failed;
    await expect(page.getByText('Blue Sky', { exact: true })).toBeVisible();
    expect(db.claims).toBe(0);
});

test('camera frames arriving after cancellation cannot save an album', async ({ page, db }) => {
    await fakeCamera(page, true);
    await page.goto('/');
    await page.getByTitle('Scan Barcode').click();
    await button(page, 'Scan with Camera').click();
    await expect(page.locator('html')).toHaveAttribute('data-held', 'yes');
    await button(page, 'Cancel').click();
    await expect(page.getByText('Align Barcode in Box')).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event('releaseFrame')));
    await page.getByTitle('Scan Barcode').click();
    await button(page, 'Scan with Camera').click();
    await expect(page.getByText('Scanned Album', { exact: true })).toBeVisible();
    await expect(page.getByText('Align Barcode in Box')).toHaveCount(0);
    expect(db.barcodeLookups).toBe(1);
});

test('failed remove and move leave the wishlist intact', async ({ page, db, hasTouch }) => {
    await page.goto('/');
    await expect(page.getByTitle('Settings')).toBeVisible();
    await button(page, 'Wishlist').click();
    const actions = page.locator('.record-actions');
    if (!hasTouch) await page.locator('.record-tile').hover();
    await expect(actions).toHaveCSS('opacity', '1');
    if (hasTouch) {
        await expect(actions.getByTitle('Remove Record')).toHaveCSS('height', '44px');
        await expect(actions.getByTitle('Edit Record')).toHaveCSS('height', '44px');
    }
    db.failWrite = true;
    await actions.getByTitle('Remove Record').click();
    await button(page, 'Remove').click();
    await expect(page.getByText('Failed to delete record.')).toBeVisible();
    if (!hasTouch) await page.locator('.record-tile').hover();
    await actions.getByTitle('Add to Collection').click();
    await expect(page.getByText('Failed to move record to collection.')).toBeVisible();
    await expect(page.locator('.record-tile')).toContainText('Next Up');
    expect(db.albums.find(row => row.id === '2')?.status).toBe('wishlist');
});

test('a slow profile cannot override a tab the user already chose', async ({ page, db }) => {
    db.profile.pref_opening_tab = 'WISHLIST';
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/rest/v1/vault_users*', async route => {
        await held;
        await route.fallback();
    });
    await page.goto('/');
    await expect(page.getByText('Your Collection')).toBeVisible();
    await button(page, 'Stats').click();
    await expect(page.getByText('Total Records')).toBeVisible();
    release();
    await expect(page.getByTitle('Settings')).toBeVisible();
    await expect(page.getByText('Total Records')).toBeVisible();
});

test('an email-confirmed account claims its missing profile exactly once', async ({ page, db }) => {
    await page.route('**/rest/v1/vault_users*', route => route.fulfill({ json: [] }), { times: 1 });
    await page.goto('/');
    await page.getByTitle('Settings').click();
    await expect(page.getByText(/@collector · 1 records/)).toBeVisible();
    expect(db.claims).toBe(1);
});

test('the fallback scanner releases its listener on cancel and successfully reopens', async ({ page, db }) => {
    await page.addInitScript(() => Object.defineProperty(window, 'BarcodeDetector', { value: undefined }));
    // Simulate Quagga's public callbacks without fetching a remote script or using a camera.
    await page.route('**/quagga.min.js', route => route.fulfill({
        contentType: 'application/javascript',
        body: `
            window.Quagga = {
                init(options, done) { queueMicrotask(() => done(null)); },
                start() { document.documentElement.dataset.scanning = 'yes'; },
                stop() { document.documentElement.dataset.scanning = 'no'; },
                onDetected(callback) {
                    this.handler = () => callback({ codeResult: { code: '1234567890123', decodedCodes: [{error: 0.01}] } });
                    window.addEventListener('testScan', this.handler);
                },
                offDetected() { window.removeEventListener('testScan', this.handler); }
            };
        `,
    }));
    await page.goto('/');
    const scan = page.getByTitle('Scan Barcode');
    const html = page.locator('html');
    await scan.click();
    await button(page, 'Scan with Camera').click();
    await expect(html).toHaveAttribute('data-scanning', 'yes');
    await button(page, 'Cancel').click();
    await expect(html).toHaveAttribute('data-scanning', 'no');
    await scan.click();
    await button(page, 'Scan with Camera').click();
    await expect(html).toHaveAttribute('data-scanning', 'yes');
    await page.evaluate(() => window.dispatchEvent(new Event('testScan')));
    await expect(page.getByText('Scanned Album', { exact: true })).toBeVisible();
    await expect(html).toHaveAttribute('data-scanning', 'no');
    expect(db.barcodeLookups).toBe(1);
});
