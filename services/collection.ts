import { supabase } from '../supabaseClient';
import type { Album } from '../types';

const PAGE_SIZE = 500;

export async function loadCollection(ownerId: string, signal: AbortSignal): Promise<Album[]> {
    const records: Album[] = [];
    let total: number | null = null;
    do {
        signal.throwIfAborted();
        const offset = records.length;
        // Count once so a server cap below PAGE_SIZE doesn't look like the last page.
        // Discogs imports can give many albums the same timestamp.
        const { data, error, count } = await supabase
            .from('albums')
            .select('id, title, artist, genre, year, spine_color, added_at, status, user_id, cover_url',
                offset === 0 ? { count: 'exact' } : {})
            .eq('user_id', ownerId)
            .order('added_at', { ascending: false })
            .order('id', { ascending: false })
            .range(offset, offset + PAGE_SIZE - 1)
            .abortSignal(signal);

        signal.throwIfAborted();
        if (error) throw error;
        if (offset === 0) total = count;
        if (!data.length) {
            if (total !== null && offset < total) throw new Error('Collection changed while loading');
            break;
        }
        for (const item of data) {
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
            });
        }
    } while (total === null || records.length < total);

    if (new Set(records.map(record => record.id)).size !== records.length) {
        throw new Error('Collection changed while loading');
    }
    return records;
}
