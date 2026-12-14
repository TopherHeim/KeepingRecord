import { supabase } from '../supabaseClient';
import type { Album, User } from '../types';
import { loadCollection } from './collection';

export const PAGE_SIZE = 24;

export interface UserStats {
    records: number;
    genres: number;
    decades: number;
    top_genre?: string | null;
    common: number;
}

export type Collector = User & { following: boolean; stats?: UserStats };

let missingFunction = false;

async function summaries(ids: string[], signal: AbortSignal, viewer: string | null = null) {
    if (missingFunction) return null;
    const { data, error } = await supabase.rpc('friend_summaries', {
        collector_ids: ids, compare_with: viewer,
    }).abortSignal(signal);
    // A preview can run before the database migration has been deployed.
    if (error?.code === 'PGRST202') {
        missingFunction = true;
        return null;
    }
    if (error) throw error;
    const rows: (UserStats & { collector_id: string })[] = data;
    return new Map(rows.map(row => [row.collector_id, row]));
}

export async function loadRoster(userId: string | undefined, segment: 'friends' | 'discover',
    search: string, page: number, signal: AbortSignal) {
    if ((!userId && !search && segment === 'friends') || search.includes('*')) return { users: [], more: false };

    // Join only the viewer's follows. Search spans both tabs.
    const join = !search && segment === 'friends' ? '!inner' : '';
    let request = supabase.from('vault_users')
        .select(`id, username, avatar_icon, link:follows!followee_id${join}(followee_id)`);
    if (userId) request = request.neq('id', userId).eq('link.follower_id', userId);
    if (search) {
        const literal = search.replace(/[\\%_]/g, '\\$&');
        request = request.ilike('username', `%${literal}%`);
    } else if (segment === 'discover' && userId) {
        request = request.is('link', null);
    }
    const start = page * PAGE_SIZE;
    const { data, error } = await request.order('username').order('id')
        .range(start, start + PAGE_SIZE).abortSignal(signal);
    if (error) throw error;
    const profiles = data.slice(0, PAGE_SIZE) as unknown as (User & { link: unknown[] })[];
    const stats = profiles.length ? await summaries(profiles.map(p => p.id), signal) : null;
    const users: Collector[] = profiles.map(({ link, ...profile }) => ({
        ...profile, following: !!link?.length, stats: stats?.get(profile.id),
    }));
    return { users, more: data.length > PAGE_SIZE };
}

const albumKey = (a: Album) => JSON.stringify([a.artist.trim().toLowerCase(), a.title.trim().toLowerCase()]);

// The owner's records are already in memory. Also used for the selected shelf
// during rollout, never for all collectors in the directory.
export function localStats(records: Album[], mine?: Album[]): UserStats {
    const keys = new Set(mine?.map(albumKey));
    const genres = new Map<string, number>();
    const decades = new Set<number>();
    let common = 0;
    for (const record of records) {
        if (record.genre) genres.set(record.genre, (genres.get(record.genre) ?? 0) + 1);
        const year = Number(record.year);
        if (Number.isInteger(year) && year >= 1900 && year <= 2100) decades.add(Math.floor(year / 10));
        if (keys.has(albumKey(record))) common++;
    }
    return {
        records: records.length, genres: genres.size, decades: decades.size, common,
        top_genre: [...genres].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0],
    };
}

export async function compareCollector(id: string, viewer: string, mine: Album[], signal: AbortSignal) {
    const stats = await summaries([id], signal, viewer);
    if (stats) {
        const result = stats.get(id);
        if (!result) throw new Error('Missing collector summary');
        return result;
    }
    if (id === viewer) return localStats(mine);
    const albums = await loadCollection(id, signal);
    return localStats(albums.filter(a => !a.status || a.status === 'collection'), mine);
}
