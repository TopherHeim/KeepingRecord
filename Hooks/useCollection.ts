import { useEffect, useState } from 'react';
import type { Album } from '../types';
import { supabase } from '../supabaseClient';
import { loadCollection } from '../services/collection';
import { batchFetchCovers, saveSpineColor } from '../services/discogsService';
import { getDominantColor } from '../services/dominantColor';

type ArtworkPatch = Pick<Album, 'id' | 'artist' | 'title' | 'genre' | 'year'> & {
    artwork_state: 'ready' | 'unavailable';
    cover_url: string | null;
    spine_color: string;
};

type Snapshot = {
    ownerId: string;
    revision: number;
    records: Album[];
    failed: boolean;
};

export function useCollection(ownerId: string | null, maintainArtwork = false) {
    const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
    const [revision, setRevision] = useState(0);

    // An old mutation or artwork lookup must never update another owner's list.
    const setRecords = (update: (records: Album[]) => Album[]) => {
        setSnapshot(prev => prev && prev.ownerId === ownerId && prev.revision === revision
            ? { ...prev, records: update(prev.records) } : prev);
    };

    useEffect(() => {
        if (!ownerId) {
            setSnapshot(null);
            return;
        }
        const controller = new AbortController();
        const { signal } = controller;

        const updateArt = async (id: string, url: string) => {
            const color = await getDominantColor(url);
            if (signal.aborted) return;
            setRecords(prev => prev.map(record => record.id === id
                ? { ...record, coverUrl: url, spineColor: color } : record));
            if (color !== '#222222') await saveSpineColor(id, color);
        };

        const load = async () => {
            try {
                const records = await loadCollection(ownerId, signal);
                if (signal.aborted) return;
                setSnapshot({ ownerId, revision, records, failed: false });
                if (!maintainArtwork) return;

                // Only older databases need the browser backfill. Never race the worker.
                const legacy = records.filter(record => record.artworkState === undefined);
                if (!legacy.length) return;
                void batchFetchCovers(legacy, updateArt, signal).catch(console.error);
                for (const record of legacy) {
                    if (signal.aborted) return;
                    if (record.coverUrl && (!record.spineColor || record.spineColor === '#222222')) {
                        await updateArt(record.id, record.coverUrl).catch(console.error);
                    }
                }
            } catch (error) {
                if (signal.aborted) return;
                console.error(error);
                setSnapshot({ ownerId, revision, records: [], failed: true });
            }
        };
        void load();
        return () => controller.abort();
    }, [ownerId, revision, maintainArtwork]);

    const current = snapshot?.ownerId === ownerId && snapshot?.revision === revision ? snapshot : null;
    const pending = current?.records.filter(r => r.artworkState === 'pending') ?? [];
    const pendingIds = pending.map(r => r.id).join(',');
    useEffect(() => {
        if (!maintainArtwork || !ownerId || !pendingIds) return;
        const controller = new AbortController();
        const { signal } = controller;
        let timer: ReturnType<typeof setTimeout>;
        const poll = async () => {
            try {
                if (document.hidden) return;
                const { data, error } = await supabase.rpc('my_artwork_updates', {
                    pending_ids: pendingIds.split(','),
                }).abortSignal(signal);
                if (error) throw error;
                if (!data?.length || signal.aborted) return;
                const patches = new Map((data as ArtworkPatch[]).map(item => [item.id, item]));
                setRecords(prev => prev.map(record => {
                    const patch = patches.get(record.id);
                    if (!patch || record.artworkState !== 'pending' ||
                        record.artist !== patch.artist || record.title !== patch.title) return record;
                    return {
                        ...record, artworkState: patch.artwork_state, coverUrl: patch.cover_url,
                        spineColor: patch.spine_color, genre: patch.genre, year: patch.year,
                    };
                }));
            } catch (error) {
                if (!signal.aborted) console.error('Artwork refresh failed', error);
            } finally {
                if (!signal.aborted) timer = setTimeout(poll, 30000);
            }
        };
        timer = setTimeout(poll, 30000);
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [ownerId, revision, maintainArtwork, pendingIds]);

    return {
        records: current?.records ?? [],
        isLoading: !!ownerId && !current,
        failed: !!current?.failed,
        reload: () => setRevision(value => value + 1),
        setRecords,
    };
}
