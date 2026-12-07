import { API_BASE } from './apiBase';
import { albumKey, normalizeName } from './albumKey';

export interface Track {
    position: string; // "A1" from Discogs, "1" from iTunes
    title: string;
    duration: string; // "4:05", or '' when unknown
}

const cache = new Map<string, Track[]>();

// Discogs lists the vinyl sides (A1, B2…), so it goes first
async function fromDiscogs(artist: string, title: string): Promise<Track[]> {
    const res = await fetch(
        `${API_BASE}/.netlify/functions/discogs-proxy?tracklist=1&artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(title)}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.tracks) ? data.tracks : [];
}

const formatMs = (ms?: number): string => {
    if (!ms) return '';
    const total = Math.round(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

// "Zombie (Remastered)" and "Zombie [Deluxe Edition]" are still "Zombie"
const withoutEdition = (s: string) => normalizeName(s.replace(/\s*[([][^)\]]*[)\]]\s*$/, ''));

async function fromItunes(artist: string, title: string): Promise<Track[]> {
    const search = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(`${artist} ${title}`)}&entity=album&limit=15`
    );
    if (!search.ok) return [];
    const albums: any[] = (await search.json()).results ?? [];

    const wantedArtist = normalizeName(artist);
    const sameArtist = albums.filter(a => {
        const found = normalizeName(a.artistName ?? '');
        return found && (found.includes(wantedArtist) || wantedArtist.includes(found));
    });
    // Exact title first; only then a re-release. A near miss is worse than none
    const match =
        sameArtist.find(a => normalizeName(a.collectionName ?? '') === normalizeName(title)) ??
        sameArtist.find(a => withoutEdition(a.collectionName ?? '') === withoutEdition(title));
    if (!match) return [];

    const lookup = await fetch(`https://itunes.apple.com/lookup?id=${match.collectionId}&entity=song&limit=200`);
    if (!lookup.ok) return [];
    const songs: any[] = ((await lookup.json()).results ?? []).filter((r: any) => r.wrapperType === 'track');

    const multiDisc = songs.some(s => s.discNumber > 1);
    return songs
        .sort((a, b) => a.discNumber - b.discNumber || a.trackNumber - b.trackNumber)
        .map(s => ({
            position: multiDisc ? `${s.discNumber}-${s.trackNumber}` : String(s.trackNumber),
            title: s.trackName,
            duration: formatMs(s.trackTimeMillis),
        }));
}

export async function getTracklist(artist: string, title: string): Promise<Track[]> {
    const key = albumKey(artist, title);
    const cached = cache.get(key);
    if (cached) return cached;

    let tracks = await fromDiscogs(artist, title).catch(() => []);
    if (!tracks.length) tracks = await fromItunes(artist, title).catch(() => []);
    // Only remember hits, so a network hiccup can be retried
    if (tracks.length) cache.set(key, tracks);
    return tracks;
}
