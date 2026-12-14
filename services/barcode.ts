import type { NewAlbumInput } from '../types';
import { API_BASE } from './apiBase';
import { getDominantColor } from './dominantColor';

// Loose text match for validating search results: lowercase, strip
// accents and punctuation
const norm = (s: string) =>
    s.toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

const getHighResCover = async (artist: string, title: string, signal: AbortSignal): Promise<string | null> => {
    try {
        const searchTerm = encodeURIComponent(`${artist} ${title}`);
        const url = `https://itunes.apple.com/search?term=${searchTerm}&entity=album&limit=10`;
        const response = await fetch(url, { signal });
        const data = await response.json();
        const nArtist = norm(artist);
        const nTitle = norm(title);
        // iTunes fuzzy search happily returns a different artist's
        // album as the top hit (e.g. "The Hits 2" by Prince matched
        // "The Hits" by Jagged Edge) — only accept a result whose
        // artist AND title actually correspond to what we asked for
        const match = (data.results ?? []).find((r: any) => {
            const a = norm(r.artistName ?? '');
            const t = norm(r.collectionName ?? '');
            if (!a || !t) return false;
            const artistOk = a.includes(nArtist) || nArtist.includes(a);
            const titleOk = t.includes(nTitle) || nTitle.includes(t);
            return artistOk && titleOk;
        });
        return match
            ? match.artworkUrl100.replace('100x100bb.jpg', '600x600bb.jpg')
            : null;
    } catch (err) {
        if (!signal.aborted) console.error("iTunes fetch failed:", err);
        return null;
    }
};

export class DiscogsLookupError extends Error {}

export async function lookupBarcode(
    barcode: string, status: NewAlbumInput['status'], signal: AbortSignal
): Promise<NewAlbumInput | null> {
    const url = `${API_BASE}/.netlify/functions/discogs-proxy?barcode=${encodeURIComponent(barcode)}`;
    const response = await fetch(url, { signal });
    if (!response.ok) throw new DiscogsLookupError('Error connecting to Discogs API.');

    const data = await response.json();
    // Unmatched scans return { results: [] }, matches return the release itself.
    if (Array.isArray(data.results)) return null;

    const artist = (data.canonicalArtist || 'Unknown').trim();
    const title = (data.canonicalAlbum || data.title || 'Unknown').trim();
    const highRes = await getHighResCover(artist, title, signal);
    signal.throwIfAborted();
    const coverUrl = highRes || (data.cover_image && !data.cover_image.includes('spacer.gif')
        ? data.cover_image : null);

    return {
        title,
        artist,
        genre: (Array.isArray(data.genre) ? data.genre[0] : data.genre) || '',
        year: data.year ? data.year.toString() : 'Unknown',
        spineColor: coverUrl ? await getDominantColor(coverUrl) : '#222222',
        status,
        coverUrl,
    };
}
