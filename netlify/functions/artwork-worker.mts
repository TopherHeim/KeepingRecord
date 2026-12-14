import type { Config } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { normalizeName } from '../../services/albumKey.ts';
import { SIZE, spineColor } from '../../services/spineColor.ts';

export const config: Config = { schedule: '* * * * *' };

type Job = {
    job_key: string; token: string; artist: string; title: string;
    release_id: number | null; image_url: string | null;
};
type Match = { url: string; year?: string; genre?: string };
class RateLimited extends Error {
    readonly seconds: number;
    constructor(seconds: number) {
        super('Provider rate limit');
        this.seconds = seconds;
    }
}

function check(response: Response) {
    if (response.status === 429) {
        const seconds = Number(response.headers.get('retry-after'));
        throw new RateLimited(Math.min(3600, Math.max(60, Math.ceil(seconds) || 60)));
    }
    if (!response.ok) throw new Error(`Artwork request failed (${response.status})`);
}

const clean = (s: string) => normalizeName(s.replace(/\s*\(\d+\)$/, ''));
const year = (value: unknown) => /^\d{4}$/.test(String(value)) ? String(value) : undefined;

async function lookup(job: Job, signal: AbortSignal): Promise<Match | null> {
    if (job.image_url) return { url: job.image_url };

    const params = new URLSearchParams({ artist: job.artist, release_title: job.title, type: 'release' });
    const endpoint = job.release_id ? `releases/${job.release_id}` : `database/search?${params}`;
    const response = await fetch('https://api.discogs.com/' + endpoint, {
        headers: { Authorization: 'Discogs token=' + process.env.DISCOGS_TOKEN, 'User-Agent': 'KeepingRecord/1.0' },
        signal, redirect: 'error',
    });
    if (response.status === 404) return null;
    check(response);
    const data = await response.json();
    // Never substitute another pressing when the CSV identifies a specific release.
    if (job.release_id) {
        const url = data.images?.[0]?.uri;
        return url ? { url, year: year(data.year), genre: data.genres?.[0] } : null;
    }
    const match = data.results?.find((r: { title: string; cover_image?: string }) => {
        const split = r.title?.indexOf(' - ');
        return split > 0 && r.cover_image && !r.cover_image.includes('spacer.gif')
            && clean(r.title.slice(0, split)) === clean(job.artist)
            && normalizeName(r.title.slice(split + 3)) === normalizeName(job.title);
    });
    if (match) return { url: match.cover_image, year: year(match.year), genre: match.genre?.[0] };

    const search = new URLSearchParams({ term: job.artist + ' ' + job.title, entity: 'album', limit: '10' });
    const apple = await fetch('https://itunes.apple.com/search?' + search, { signal });
    check(apple);
    const album = (await apple.json()).results?.find((a: { artistName: string; collectionName: string }) =>
        clean(a.artistName) === clean(job.artist) && normalizeName(a.collectionName) === normalizeName(job.title));
    return album?.artworkUrl100 ? {
        url: album.artworkUrl100.replace('100x100bb', '600x600bb'),
        year: year(album.releaseDate?.slice(0, 4)), genre: album.primaryGenreName,
    } : null;
}

export async function resolveArtwork(job: Job, signal: AbortSignal) {
    const match = await lookup(job, signal);
    if (!match) return null;
    const url = new URL(match.url);
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        !/(^|\.)(discogs\.com|mzstatic\.com)$/.test(url.hostname)) return null;

    const image = await fetch(url, { signal, redirect: 'error', headers: { 'User-Agent': 'KeepingRecord/1.0' } });
    check(image);
    if (!image.body || !/^image\/(jpeg|png|webp)/i.test(image.headers.get('content-type') ?? '')) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = image.body.getReader();
    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 5 * 1024 * 1024) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
    const pixels = await sharp(Buffer.concat(chunks), { limitInputPixels: 16000000 })
        .resize(SIZE, SIZE, { fit: 'fill' }).toColourspace('srgb').ensureAlpha().raw().toBuffer();
    return { ...match, color: spineColor(pixels) };
}

export default async () => {
    const url = process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key || !process.env.DISCOGS_TOKEN) throw new Error('Missing artwork worker configuration');
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const deadline = Date.now() + 26000;
    const { data, error } = await db.rpc('claim_artwork').abortSignal(AbortSignal.timeout(4000));
    if (error) throw error;
    let paused = false;
    const run = async (job: Job) => {
        let payload = null;
        let cooldown = 0;
        try {
            payload = await resolveArtwork(job, AbortSignal.timeout(6000));
        } catch (err) {
            if (err instanceof RateLimited) {
                paused = true;
                cooldown = err.seconds;
            }
            // A null result schedules a bounded retry. Don't log user metadata.
        }
        const { error } = await db.rpc('finish_artwork', {
            job_key: job.job_key, token: job.token, payload, cooldown,
        }).abortSignal(AbortSignal.timeout(3000));
        if (error) throw error;
    };

    // At most 16 starts per minute, one second apart. Unstarted leases expire.
    const running: Promise<void>[] = [];
    for (const job of data as Job[]) {
        if (running.length) await new Promise(resolve => setTimeout(resolve, 1000));
        if (paused || Date.now() + 9000 > deadline) break;
        running.push(run(job).catch(() => {
            paused = true;
            console.error('Could not save artwork result. Lease will expire.');
        }));
    }
    await Promise.all(running);
    return new Response(null, { status: 204 });
};
