import type { Config, Context } from '@netlify/functions';
import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { renderSleeves } from '../../services/previewImage.ts';

export const config: Config = { path: ['/v/:username', '/shelf-image/:username'] };
const origin = 'https://keepingrecord.net';

type Shelf = { username: string; records: number; genres: number; decades: number; covers: string[] };

async function publicShelf(name: string, image: boolean): Promise<Shelf | null> {
    const url = process.env.VITE_SUPABASE_URL;
    const key = process.env.VITE_SUPABASE_ANON_KEY;
    // Include older sample handles with hyphens. No PostgREST wildcard patterns.
    if (!url || !key || !/^[a-z0-9_-]{1,40}$/i.test(name)) return null;
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const signal = AbortSignal.timeout(3500);
    const { data: owner, error } = await db.from('vault_users').select('id, username, is_public')
        .ilike('username', name.replaceAll('_', '\\_')).eq('is_public', true)
        .abortSignal(signal).maybeSingle();
    if (error || !owner?.is_public || owner.username.toLowerCase() !== name.toLowerCase()) return null;

    const shelf: Shelf = { username: owner.username, records: 0, genres: 0, decades: 0, covers: [] };
    if (image) {
        const { data, error } = await db.from('albums').select('cover_url')
            .eq('user_id', owner.id).or('status.eq.collection,status.is.null,status.eq.""')
            .not('cover_url', 'is', null).neq('cover_url', '')
            .order('added_at', { ascending: false }).order('id', { ascending: false })
            .limit(12).abortSignal(signal);
        if (error) return null;
        shelf.covers = [...new Set(data.map(row => String(row.cover_url)))].slice(0, 6);
    } else {
        const { data, error } = await db.rpc('friend_summaries', { collector_ids: [owner.id] })
            .abortSignal(signal);
        const stats = data?.[0];
        if (error || stats?.collector_id !== owner.id) return null;
        shelf.records = stats.records;
        shelf.genres = stats.genres;
        shelf.decades = stats.decades;
    }
    return shelf;
}

export function previewHtml(html: string, shelf: Shelf) {
    const { username, records, genres, decades } = shelf;
    const title = username + "'s Vinyl Collection";
    const count = (n: number, label: string) => n + ' ' + label + (n === 1 ? '' : 's');
    const description = [count(records, 'record'), count(genres, 'genre'), count(decades, 'decade')].join(' · ')
        + ' — Explore this shelf on KeepingRecord.';
    const image = origin + '/shelf-image/' + encodeURIComponent(username);
    const meta: Record<string, string> = {
        description, 'og:title': title, 'twitter:title': title,
        'og:description': description, 'twitter:description': description,
        'og:url': origin + '/v/' + encodeURIComponent(username),
        'og:image': image, 'twitter:image': image,
    };
    const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
        .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return html.replace(/<title>.*?<\/title>/, () => '<title>' + escape(title) + ' | KeepingRecord</title>')
        .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
        .replace(/<meta (name|property)="([^"]+)" content="[^"]*"\s*\/?>/g,
            (tag, attr, key) => Object.hasOwn(meta, key)
                ? `<meta ${attr}="${key}" content="${escape(meta[key])}" />` : tag);
}

export default async (req: Request, context: Context) => {
    if (!['GET', 'HEAD'].includes(req.method)) return new Response(null, { status: 405 });
    const image = new URL(req.url).pathname.startsWith('/shelf-image/');
    const headers = {
        'Cache-Control': 'private, no-store',
        'Content-Type': image ? 'image/jpeg' : 'text/html; charset=utf-8',
    };
    // Never rely on referrers, crawler identification or a previous visibility check.
    const shelf = await publicShelf(context.params.username, image).catch(() => null);
    if (image) {
        const jpeg = shelf?.covers.length ? await renderSleeves(shelf.covers).catch(() => null) : null;
        const bytes = jpeg ?? await readFile('public/og-image.jpg');
        return new Response(new Uint8Array(bytes), { headers });
    }
    const html = await readFile('dist/index.html', 'utf8');
    return new Response(shelf ? previewHtml(html, shelf) : html, { headers });
};
