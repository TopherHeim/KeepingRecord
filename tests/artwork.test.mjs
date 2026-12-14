// Node 22.15+ · node --experimental-strip-types --test tests/artwork.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { resolveArtwork } from '../netlify/functions/artwork-worker.mts';

const job = { artist: 'An Artist', title: 'Test Album', release_id: null, image_url: null };
const url = 'https://i.discogs.com/fixture.jpg';
const signal = new AbortController().signal;

async function image() {
    const pixels = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#14283c' } })
        .png().toBuffer();
    return new Response(pixels, { headers: { 'Content-Type': 'image/png' } });
}

test('imports use the specified release and extract a quantized spine color', async t => {
    const requests = [];
    t.mock.method(globalThis, 'fetch', async input => {
        requests.push(String(input));
        return String(input) === url ? image() :
            Response.json({ images: [{ uri: url }], year: 1992, genres: ['Soul'] });
    });
    const result = await resolveArtwork({ ...job, release_id: 42 }, signal);
    assert.deepEqual(requests, ['https://api.discogs.com/releases/42', url]);
    assert.deepEqual(result, { url, year: '1992', genre: 'Soul', color: '#14283c' });
});

test('a missing pressing never picks artwork from another release', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
    assert.equal(await resolveArtwork({ ...job, release_id: 42 }, signal), null);
    assert.equal(fetch.mock.callCount(), 1);
});

test('unmatched search results fall back to a matching iTunes album', async t => {
    t.mock.method(globalThis, 'fetch', async input => {
        if (String(input).startsWith('https://api.discogs.com/')) {
            return Response.json({ results: [{ title: 'Someone Else - Test Album', cover_image: url }] });
        }
        if (String(input).startsWith('https://itunes.apple.com/')) {
            return Response.json({ results: [{ artistName: 'An Artist', collectionName: 'Test Album',
                artworkUrl100: 'https://is1.mzstatic.com/100x100bb.jpg' }] });
        }
        return image();
    });
    assert.equal((await resolveArtwork(job, signal)).url, 'https://is1.mzstatic.com/600x600bb.jpg');
});

test('existing artwork only needs color extraction', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', image);
    assert.equal((await resolveArtwork({ ...job, image_url: url }, signal)).color, '#14283c');
    assert.equal(fetch.mock.callCount(), 1);
});

test('provider throttling pauses the worker instead of caching a miss', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(null, {
        status: 429, headers: { 'Retry-After': '120' },
    }));
    await assert.rejects(resolveArtwork(job, signal), { seconds: 120 });
});
