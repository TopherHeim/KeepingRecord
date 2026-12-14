import sharp from 'sharp';
import { button, expect, test } from './fixtures';

// A real EAN-13 (4006381333931), with the parity pattern for leading digit 4.
// Exercise the bundled decoder without stubbing barcode detection.
async function barcode(angle: number) {
    const left = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
    const right = left.map(pattern => pattern.replace(/[01]/g, bit => bit === '1' ? '0' : '1'));
    const bits = '101' + [...'006381'].map((digit, i) => 'LGLLGG'[i] === 'L'
        ? left[+digit] : [...right[+digit]].reverse().join('')).join('')
        + '01010' + [...'333931'].map(digit => right[+digit]).join('') + '101';
    const bars = [...bits].map((bit, i) => bit === '1'
        ? `<rect x="${i * 4}" width="4" height="130"/>` : '').join('');
    return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="380" height="130">${bars}</svg>`))
        .flatten({ background: 'white' }).rotate(angle).png().toBuffer();
}

for (const angle of [0, 90]) {
    test('reads a cropped photo rotated ' + angle + ' degrees without camera access', async ({ page, db }) => {
        await page.addInitScript(() => {
            navigator.mediaDevices.getUserMedia = async () => { throw new Error('No camera'); };
        });
        await page.goto('/');
        await expect(page.getByTitle('Settings')).toBeVisible();
        if (angle) await button(page, 'Wishlist').click();
        await page.getByTitle('Scan Barcode').click();
        const chooser = page.waitForEvent('filechooser');
        await button(page, 'Upload Barcode Photo').click();
        const lookup = page.waitForRequest('**/discogs-proxy?barcode=*');
        await (await chooser).setFiles({ name: 'barcode.png', mimeType: 'image/png', buffer: await barcode(angle) });
        await expect(page.getByText('Scanned Album', { exact: true })).toBeVisible({ timeout: 18000 });
        expect(new URL((await lookup).url()).searchParams.get('barcode')).toBe('4006381333931');
        expect(db.albums.at(-1)?.status).toBe(angle ? 'wishlist' : 'collection');
        expect(db.barcodeLookups).toBe(1);
    });
}

test('unreadable file allows manual entry with leading zeros', async ({ page, db }) => {
    await page.goto('/');
    await page.getByTitle('Scan Barcode').click();
    await page.getByLabel('Barcode image').setInputFiles({
        name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('invalid'),
    });
    await expect(page.getByRole('alert')).toContainText('Couldn’t read');
    const input = page.getByLabel('Or enter the barcode number');
    await input.fill('123');
    await button(page, 'Look Up Record').click();
    await expect(page.getByRole('alert')).toContainText('8, 12 or 13');
    expect(db.barcodeLookups).toBe(0);
    await input.fill('0 12345-67890 5');
    const lookup = page.waitForRequest('**/discogs-proxy?barcode=*');
    await button(page, 'Look Up Record').click();
    await expect(page.getByText('Scanned Album', { exact: true })).toBeVisible();
    expect(new URL((await lookup).url()).searchParams.get('barcode')).toBe('012345678905');
});

test('cancelling while the photo is decoded discards the result', async ({ page, db }) => {
    await page.addInitScript(() => {
        const decode = HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode = async function () {
            await decode.call(this);
            if (!this.src.startsWith('blob:')) return;
            document.documentElement.dataset.decoding = 'yes';
            await new Promise(resolve => window.addEventListener('resumePhoto', resolve, { once: true }));
        };
    });
    await page.goto('/');
    await page.getByTitle('Scan Barcode').click();
    await page.getByLabel('Barcode image').setInputFiles({
        name: 'held.png', mimeType: 'image/png', buffer: await barcode(0),
    });
    await expect(page.locator('html')).toHaveAttribute('data-decoding', 'yes');
    await button(page, 'Cancel').click();
    await page.evaluate(() => window.dispatchEvent(new Event('resumePhoto')));
    await page.getByTitle('Scan Barcode').click();
    await expect(button(page, 'Upload Barcode Photo')).toBeEnabled();
    expect(db.barcodeLookups).toBe(0);
});
