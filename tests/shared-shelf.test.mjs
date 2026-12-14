// Run after npm run build so the function uses the real production HTML.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import handler from '../netlify/functions/shared-shelf.mts';

const site = 'https://keepingrecord.net';
const owner = { id: 'test', username: 'Alex_W', is_public: true };
const call = (image = false, username = 'alex_w') => handler(
    new Request(site + (image ? '/shelf-image/' : '/v/') + username), { params: { username } });
const generic = await readFile('public/og-image.jpg');
process.env.VITE_SUPABASE_URL = 'https://preview.supabase.invalid';
process.env.VITE_SUPABASE_ANON_KEY = 'test-only';

function fixture(t, profile, covers = []) {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async input => {
        const url = new URL(input.url ?? input);
        calls.push(url);
        if (url.hostname === 'i.discogs.com') return new Response(generic, { headers: { 'Content-Type': 'image/jpeg' } });
        if (url.pathname.endsWith('/vault_users')) return Response.json(profile ? [profile] : []);
        if (url.pathname.endsWith('/friend_summaries')) return Response.json([
            { collector_id: 'test', records: 1234, genres: 13, decades: 5 },
        ]);
        if (url.pathname.endsWith('/albums')) return Response.json(covers.map(cover_url => ({ cover_url })));
        throw new Error('Unexpected request');
    });
    return calls;
}

test('public link has static metadata and the production app entry point', async t => {
    const calls = fixture(t, owner);
    const res = await call();
    const html = await res.text();
    assert.equal(calls[0].searchParams.get('username'), 'ilike.alex\\_w');
    assert.equal(calls[0].searchParams.get('is_public'), 'eq.true');
    assert.ok(html.includes(`property="og:title" content="Alex_W's Vinyl Collection"`));
    assert.ok(html.includes('1234 records · 13 genres · 5 decades'));
    assert.ok(html.includes('property="og:url" content="' + site + '/v/Alex_W"'));
    assert.equal(html.split(site + '/shelf-image/Alex_W').length - 1, 2);
    assert.match(html, /src="\/assets\/index-.*?\.js"/);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(calls.length, 2);
});

test('visibility is checked again for images after the user makes a shelf private', async t => {
    const profile = { ...owner };
    const calls = fixture(t, profile, ['https://i.discogs.com/1.jpg', 'https://other.invalid/image']);
    const res = await call(true);
    const image = Buffer.from(await res.arrayBuffer());
    const { width, height, format } = await sharp(image).metadata();
    assert.deepEqual([width, height, format], [1200, 630, 'jpeg']);
    assert.notDeepEqual(image, generic);
    assert.equal(calls[1].searchParams.get('user_id'), 'eq.test');
    assert.match(calls[1].searchParams.get('or'), /status.eq.collection/);
    assert.ok(!calls.some(url => url.hostname === 'other.invalid'));
    profile.is_public = false;
    const before = calls.length;
    assert.deepEqual(Buffer.from(await (await call(true)).arrayBuffer()), generic);
    assert.ok(!(await (await call()).text()).includes('Alex_W'));
    assert.equal(calls.length, before + 2);
});

test('missing, mismatched and wildcard names never expose another shelf', async t => {
    const calls = fixture(t, { ...owner, username: 'AlexZW' });
    for (const name of ['alex_w', '*', '%', '']) {
        assert.ok(!(await (await call(false, name)).text()).includes('AlexZW'));
    }
    assert.equal(calls.length, 1);
});

test('unknown users and missing art use the site image', async t => {
    fixture(t, null);
    assert.deepEqual(Buffer.from(await (await call(true)).arrayBuffer()), generic);
    t.mock.restoreAll();
    fixture(t, owner, []);
    assert.deepEqual(Buffer.from(await (await call(true)).arrayBuffer()), generic);
});
