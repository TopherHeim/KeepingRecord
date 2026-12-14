import { useMemo } from 'react';
import type { Album, User } from '../types';
import { useCollection } from './useCollection';

const inCollection = (album: Album) => album.status === 'collection' || !album.status;

function countLabel(count: number) {
    return `${count} record${count === 1 ? '' : 's'}`;
}

function collectionSummary(records: Album[]) {
    if (!records.length) return undefined;
    const genres = new Map<string, number>();
    let since = Infinity;
    for (const record of records) {
        if (record.genre) genres.set(record.genre, (genres.get(record.genre) ?? 0) + 1);
        const year = new Date(record.addedAt).getFullYear();
        if (Number.isFinite(year)) since = Math.min(since, year);
    }
    const genre = [...genres].sort((a, b) => b[1] - a[1])[0]?.[0];
    return [
        countLabel(records.length),
        genre && `leans ${genre}`,
        Number.isFinite(since) && `since ${since}`,
    ].filter(Boolean).join(' · ');
}

export function useShelves(ready: boolean, userId: string | null, selected: User | null) {
    // Viewing someone else's records must not replace the data used by
    // account settings, sharing, imports or duplicate checks.
    const homeId = ready ? userId ?? import.meta.env.VITE_DEFAULT_USER_ID : null;
    const viewingUserId = selected?.id ?? userId;
    const visiting = !!selected && selected.id !== userId;
    const friendId = viewingUserId !== homeId ? viewingUserId : null;
    const home = useCollection(homeId, !!userId);
    const friend = useCollection(friendId);
    const visible = friendId ? friend : home;
    const ownedCollection = useMemo(() => home.records.filter(inCollection), [home.records]);
    const collection = useMemo(() => friendId
        ? friend.records.filter(inCollection)
        : ownedCollection, [friendId, friend.records, ownedCollection]);
    const wishlist = useMemo(() => visible.records.filter(r => r.status === 'wishlist'), [visible.records]);
    const collectionMeta = useMemo(() => collectionSummary(collection), [collection]);

    return {
        home,
        homeId,
        viewingUserId,
        visiting,
        ownerLabel: visiting ? `${selected.username}'s` : userId ? 'Your' : "Topher's",
        isAdmin: !!userId && !visiting,
        loading: !ready || home.isLoading || friend.isLoading,
        failed: !homeId || home.failed || friend.failed,
        retry: home.failed ? home.reload : visible.reload,
        ownedCollection,
        collection,
        collectionMeta,
        wishlist,
        wishlistMeta: wishlist.length ? `${countLabel(wishlist.length)} · most-wanted` : undefined,
    };
}
