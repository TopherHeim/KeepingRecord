import { supabase } from '../supabaseClient';
import { API_BASE } from './apiBase';

// Loose text match: lowercase, strip accents and punctuation
const norm = (s: string) =>
    s.toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

async function fetchCoverFromDiscogs(artist: string, title: string, signal?: AbortSignal): Promise<string | null> {
    try {
        // Fielded artist/release_title search — far more precise than the
        // free-text q search, which can return a different artist's album
        const res = await fetch(
            `${API_BASE}/.netlify/functions/discogs-proxy?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(title)}`,
            { signal }
        );

        if (!res.ok) return null;

        const data = await res.json();

        // The proxy returns a single release object at the top level on
        // success, and { results: [] } only when nothing matched
        if (Array.isArray(data.results)) return null;

        // Sanity check: don't attach art from a release whose artist doesn't
        // resemble the one we asked for
        const a = norm(data.canonicalArtist || '');
        const wanted = norm(artist);
        if (a && wanted && !(a.includes(wanted) || wanted.includes(a))) return null;

        return data.cover_image && !data.cover_image.includes('spacer.gif')
            ? data.cover_image
            : null;
    } catch {
        return null;
    }
}

export async function getCoverUrl(
    albumId: string,
    artist: string,
    title: string,
    existingCoverUrl?: string | null,
    signal?: AbortSignal
): Promise<string | null> {
    if (existingCoverUrl) return existingCoverUrl;

    const url = await fetchCoverFromDiscogs(artist, title, signal);

    if (url && !signal?.aborted) {
        await supabase
            .from('albums')
            .update({ cover_url: url })
            .eq('id', albumId);
    }

    return url;
}

export async function saveSpineColor(albumId: string, spineColor: string): Promise<void> {
    await supabase
        .from('albums')
        .update({ spine_color: spineColor })
        .eq('id', albumId);
}

export async function batchFetchCovers(
    albums: { id: string; artist: string; title: string; coverUrl?: string | null }[],
    onUpdate: (id: string, url: string) => Promise<void>,
    signal: AbortSignal
): Promise<void> {
    const missing = albums.filter((a) => !a.coverUrl);

    for (const album of missing) {
        if (signal.aborted) return;
        const url = await getCoverUrl(album.id, album.artist, album.title, album.coverUrl, signal);
        if (signal.aborted) return;
        if (url) void onUpdate(album.id, url).catch(console.error);
        // Discogs allows 60 req/min and each lookup can cost two calls
        // (search + master) — pace for large post-import backfills
        await new Promise((r) => setTimeout(r, 2000));
    }
}
