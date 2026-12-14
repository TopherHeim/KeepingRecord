import { button, expect, test } from './fixtures';

const match = {
    artistName: 'AURORA', collectionName: 'The Gods We Can Touch',
    releaseDate: '2022-01-21', primaryGenreName: 'Indie Pop',
    artworkUrl100: 'https://is1.mzstatic.com/test/100x100bb.jpg',
};

test('correct an existing misspelled album with missing art', async ({ page, db }) => {
    Object.assign(db.albums[0], { title: 'In the gods we touch', artist: 'Aroura ', year: 'Unknown', genre: '' });
    await page.route('https://itunes.apple.com/search*', route =>
        route.fulfill({ json: { results: [match, match] } }));
    await page.goto('/');
    await page.locator('.record-tile').hover();
    await page.getByTitle('Edit Record').click();
    const suggestion = page.getByRole('button', { name: /The Gods We Can Touch/ });
    await expect(suggestion).toBeVisible();
    await expect(page.getByPlaceholder('e.g. IV')).toHaveValue('In the gods we touch');
    await suggestion.click();
    await expect(page.getByPlaceholder('Year')).toHaveValue('2022');
    await button(page, 'Save Changes').click();
    await expect(page.locator('.record-tile')).toContainText(match.collectionName);
    expect(db.albums[0]).toMatchObject({ artist: 'AURORA', genre: 'Indie Pop',
        cover_url: match.artworkUrl100.replace('100x100bb', '600x600bb') });
});

test('artist-only autocomplete preserves custom fields and drops stale cover art', async ({ page }) => {
    await page.route('https://itunes.apple.com/search*', route => route.fulfill({ json: { results: [match] } }));
    await page.goto('/');
    await page.getByTitle('Add Record').click();
    await page.getByPlaceholder('Genre').fill('Art Pop');
    await page.getByPlaceholder('e.g. Led Zeppelin').fill('Aroura');
    await page.getByRole('button', { name: /The Gods We Can Touch/ }).click();
    await expect(page.getByPlaceholder('Genre')).toHaveValue('Art Pop');
    await expect(page.getByAltText('Cover preview')).toHaveCount(1);
    await page.getByPlaceholder('e.g. IV').fill('Other album');
    await expect(page.getByAltText('Cover preview')).toHaveCount(0);
    await expect(page.getByPlaceholder('Year')).toHaveValue('');
    await expect(page.getByPlaceholder('Genre')).toHaveValue('Art Pop');
});

test('manual entries survive unavailable suggestions and unrelated Discogs results', async ({ page, db }) => {
    await page.route('https://itunes.apple.com/search*', route => route.abort());
    await page.route('**/discogs-proxy?artist=*', route => route.fulfill({ json: {
        canonicalArtist: 'Different Artist', canonicalAlbum: 'Different Title', year: 1999,
    } }));
    await page.goto('/');
    await page.getByTitle('Add Record').click();
    await page.getByPlaceholder('e.g. Led Zeppelin').fill('Test Artist ');
    await page.getByPlaceholder('e.g. IV').fill('New album');
    await expect(page.getByText(/Suggestions unavailable/)).toBeVisible();
    await button(page, 'Add to Vault').click();
    await expect(page.getByText('New album', { exact: true })).toBeVisible();
    expect(db.albums.at(-1)).toMatchObject({ artist: 'Test Artist', year: 'Unknown' });
});
