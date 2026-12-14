import { useRef } from 'react';
import { supabase } from '../supabaseClient';
import { toAlbum } from '../services/collection';
import type { Album, NewAlbumInput } from '../types';
import type { useCollection } from './useCollection';
import type { Toast } from './useToast';
import type { RequestConfirmation } from './useConfirmation';

function recordFields(input: NewAlbumInput) {
    return {
        artist: input.artist,
        title: input.title,
        genre: input.genre,
        year: Number.isNaN(parseInt(input.year, 10)) ? 'Unknown' : input.year.toString(),
        spine_color: input.spineColor,
        status: input.status,
        cover_url: input.coverUrl || null,
    };
}

// Mutations always target the signed-in owner's shelf, including when a
// recommendation, barcode or editor is the source of the new record.
export function useRecordActions(
    userId: string | null,
    home: ReturnType<typeof useCollection>,
    toast: Toast,
    confirm: RequestConfirmation,
) {
    const inserting = useRef(new Set<string>());
    const findOwnedRecord = (id: string) => userId && home.records.find(r => r.id === id && r.userId === userId);

    const add = async (input: NewAlbumInput): Promise<boolean> => {
        if (!userId || home.isLoading || home.failed) return false;
        const artist = input.artist.toLowerCase().trim();
        const title = input.title.toLowerCase().trim();
        const key = JSON.stringify([userId, artist, title]);
        if (inserting.current.has(key) || home.records.some(r =>
            r.artist.toLowerCase().trim() === artist && r.title.toLowerCase().trim() === title
        )) {
            toast.error(`"${input.title}" by ${input.artist} is already in your vault!`);
            return false;
        }

        inserting.current.add(key);
        try {
            const { data, error } = await supabase.from('albums').insert([{
                ...recordFields(input), user_id: userId, added_at: new Date().toISOString(),
            }]).select().single();
            if (error) {
                toast.error('Error saving to database: ' + error.message);
                return false;
            }
            const saved = toAlbum(data);
            home.setRecords(prev => [saved, ...prev]);
            toast.success(`"${saved.title}" added to your vault!`);
            return true;
        } finally {
            inserting.current.delete(key);
        }
    };

    const update = async (id: string, input: NewAlbumInput): Promise<boolean> => {
        if (!findOwnedRecord(id)) return false;
        const { data, error } = await supabase.from('albums').update(recordFields(input))
            .eq('id', id).eq('user_id', userId).select().single();
        if (error) {
            toast.error('Failed to update record: ' + error.message);
            return false;
        }
        // Keep server-populated fields, including cached covers and artwork state.
        const saved = toAlbum(data);
        home.setRecords(prev => prev.map(r => r.id === id ? saved : r));
        toast.success(`"${saved.title}" updated!`);
        return true;
    };

    const remove = (id: string) => {
        const record = findOwnedRecord(id);
        if (!record) return;
        confirm({
            title: 'Remove Record',
            message: `Are you sure you want to remove "${record.title}" from your vault? This can't be undone.`,
            danger: true,
            confirmLabel: 'Remove',
            onConfirm: async () => {
                const { error } = await supabase.from('albums').delete()
                    .eq('id', id).eq('user_id', userId).select('id').single();
                if (error) {
                    toast.error('Failed to delete record.');
                    return;
                }
                home.setRecords(prev => prev.filter(r => r.id !== id));
                toast.success('Record removed from your vault.');
            },
        });
    };

    const moveToCollection = async (album: Album) => {
        if (!findOwnedRecord(album.id)) return;
        const { error } = await supabase.from('albums').update({ status: 'collection' })
            .eq('id', album.id).eq('user_id', userId).select('id').single();
        if (error) {
            toast.error('Failed to move record to collection.');
            return;
        }
        home.setRecords(prev => prev.map(r => r.id === album.id ? { ...r, status: 'collection' } : r));
        toast.success(`"${album.title}" moved to your collection!`);
    };

    return { add, update, remove, moveToCollection };
}
