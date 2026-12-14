import { useEffect, useState } from 'react';
import type { Album } from '../types';
import { loadCollection } from '../services/collection';
import { batchFetchCovers, saveSpineColor } from '../services/discogsService';
import { getDominantColor } from '../services/dominantColor';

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

                // Only the signed-in owner's collection should initiate artwork writes.
                void batchFetchCovers(records, updateArt, signal).catch(console.error);
                for (const record of records) {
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
    return {
        records: current?.records ?? [],
        isLoading: !!ownerId && !current,
        failed: !!current?.failed,
        reload: () => setRevision(value => value + 1),
        setRecords,
    };
}
