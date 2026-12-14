import { test as base, expect, type Page } from '@playwright/test';

export function album(id: string, title: string, owner = 'me', status = 'collection') {
    return {
        id, title, artist: 'Test Artist', user_id: owner, genre: 'Jazz', status, year: '1991',
        spine_color: '#14283c', cover_url: null, artwork_state: 'ready', added_at: '2020-01-01',
    };
}

function fixtureData() {
    return {
        albums: [
            album('1', 'Blue Sky'), album('2', 'Next Up', 'me', 'wishlist'),
            album('3', 'Far Away', 'friend'), album('4', 'Another World', 'friend'),
            album('5', 'Sample Record', 'demo'),
        ],
        profile: { id: 'me', username: 'collector', is_public: true, pref_shake: true,
            pref_idle_delay: 60, pref_opening_tab: 'TILES', pref_showcase: true, avatar_icon: 'initial' },
        reads: [] as string[],
        failWrite: false,
        failRead: false,
        deletions: 0,
        claims: 0,
        barcodeLookups: 0,
        login: true,
    };
}

export const test = base.extend<{ db: ReturnType<typeof fixtureData> }>({
    db: [async ({ page }, use) => {
        const db = fixtureData();
        const errors: string[] = [];
        page.context().on('weberror', e => errors.push(e.error().message));
        const session = {
            user: { id: 'me', email: 'collector@example.invalid', user_metadata: {} },
            access_token: 'fixture-token', refresh_token: 'fixture-refresh',
            expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer',
        };
        // Exercise the real Supabase client, but never send writes or credentials off-device.
        await page.context().route('**/*', async route => {
            const req = route.request();
            const { pathname, searchParams: params, hostname } = new URL(req.url());
            const json = (value: unknown, status = 200) => route.fulfill({ json: value, status });
            if (hostname === '127.0.0.1') {
                if (pathname.endsWith('/discogs-proxy')) {
                    if (params.has('barcode')) db.barcodeLookups++;
                    return json(params.has('barcode')
                        ? { canonicalArtist: 'Test Artist', canonicalAlbum: 'Scanned Album', year: 1994 }
                        : { results: [] });
                }
                if (pathname.endsWith('/delete-account')) { db.deletions++; return json({}); }
                if (pathname.endsWith('/set-username')) {
                    db.claims++;
                    db.profile.username = req.postDataJSON().username;
                    return json({});
                }
                if (pathname === '/api/gemini') return json([{ title: 'Suggestion', artist: 'A', genre: 'Pop', year: 1981 }]);
                if (pathname === '/' && db.login) {
                    const response = await route.fetch();
                    const seed = `<script>localStorage.setItem('sb-fixture-auth-token', ${JSON.stringify(JSON.stringify(session))})</script>`;
                    return route.fulfill({ response, body: (await response.text()).replace('<head>', '<head>' + seed) });
                }
                return route.continue();
            }
            if (hostname === 'itunes.apple.com') return json({ results: [] });
            if (hostname !== 'fixture.supabase.invalid') return route.abort();
            if (pathname === '/auth/v1/token') return json(session);
            if (pathname === '/auth/v1/user') return json(session.user);
            if (pathname === '/auth/v1/logout') return route.fulfill({ status: 204 });
            const single = req.headers().accept?.includes('vnd.pgrst.object');
            const rows = (list: unknown[]) => json(single ? list[0] : list);
            if (pathname === '/rest/v1/vault_users') {
                if (params.has('link.follower_id')) return json([{ id: 'friend', username: 'friend', link: [{}] }]);
                if (req.method() === 'PATCH') {
                    if (db.failWrite) return json({ message: 'Write failed' }, 400);
                    Object.assign(db.profile, req.postDataJSON());
                }
                return rows([db.profile]);
            }
            if (pathname.endsWith('/rpc/friend_summaries')) {
                return json([{ collector_id: 'friend', records: 2, genres: 1, decades: 1, common: 0 }]);
            }
            if (pathname === '/rest/v1/albums') {
                if (req.method() === 'GET') {
                    const owner = params.get('user_id')?.slice(3) ?? '';
                    db.reads.push(owner);
                    if (db.failRead) return json({ message: 'Read failed' }, 400);
                    const records = db.albums.filter(a => a.user_id === owner);
                    const offset = Number(params.get('offset'));
                    const range = records.slice(offset, offset + Number(params.get('limit')));
                    return route.fulfill({ json: range, headers: {
                        'Access-Control-Expose-Headers': 'Content-Range',
                        'Content-Range': `${offset}-${offset + range.length - 1}/${records.length}`,
                    } });
                }
                if (db.failWrite) return json({ message: 'Write failed' }, 400);
                if (req.method() === 'POST') {
                    const added = req.postDataJSON().map((row: object, i: number) => ({
                        ...album(String(db.albums.length + i + 1), ''), ...row,
                    }));
                    db.albums.push(...added);
                    return rows(added);
                }
                const id = params.get('id')?.slice(3);
                const record = db.albums.find(a => a.id === id);
                if (!record || record.user_id !== 'me') return json({ message: 'Wrong record' }, 400);
                if (req.method() === 'DELETE') db.albums = db.albums.filter(a => a !== record);
                else Object.assign(record, req.postDataJSON());
                return rows([record]);
            }
            return json([]);
        });
        await use(db);
        expect(errors).toEqual([]);
    }, { auto: true }],
});

export { expect };

export function button(page: Page, name: string) {
    return page.getByRole('button', { name, exact: true });
}
