import { supabase } from '../supabaseClient';
import type { Album } from '../types';

const PAGE_SIZE = 500;
const columns = 'id, title, artist, genre, year, spine_color, added_at, status, user_id, cover_url';
let legacySchema = false;

type AlbumRow = Pick<Album, 'id' | 'artist' | 'title' | 'genre' | 'year' | 'status'> & {
    user_id: string;
    spine_color: string;
    cover_url: string | null;
    added_at: string;
    artwork_state?: Album['artworkState'] | null;
};

export async function loadCollection(ownerId: string, signal: AbortSignal): Promise<Album[]> {
    const records: Album[] = [];
    let total: number | null = null;
    do {
        signal.throwIfAborted();
        const offset = records.length;
        // Count once so a server cap below PAGE_SIZE doesn't look like the last page.
        // Discogs imports can give many albums the same timestamp.
        const page = () => supabase
            .from('albums')
            .select(legacySchema ? columns : columns + ', artwork_state',
                offset === 0 ? { count: 'exact' } : {})
            .eq('user_id', ownerId)
            .order('added_at', { ascending: false })
            .order('id', { ascending: false })
            .range(offset, offset + PAGE_SIZE - 1)
            .abortSignal(signal);

        let result = await page();
        if (result.error?.code === '42703' && result.error.message.includes('artwork_state')) {
            legacySchema = true;
            signal.throwIfAborted();
            result = await page();
        }
        const { data, error, count } = result;
        signal.throwIfAborted();
        if (error) throw error;
        if (offset === 0) total = count;
        if (!data.length) {
            if (total !== null && offset < total) throw new Error('Collection changed while loading');
            break;
        }
        for (const item of data as unknown as AlbumRow[]) {
            records.push({
                id: item.id,
                title: item.title,
                artist: item.artist,
                genre: item.genre,
                year: item.year,
                spineColor: item.spine_color,
                addedAt: item.added_at,
                status: item.status,
                userId: item.user_id,
                coverUrl: item.cover_url ?? null,
                // Missing column means the pre-migration browser pipeline is still active.
                artworkState: item.artwork_state === null ? 'ready' : item.artwork_state,
            });
        }
    } while (total === null || records.length < total);

    if (new Set(records.map(record => record.id)).size !== records.length) {
        throw new Error('Collection changed while loading');
    }
    return records;
}
