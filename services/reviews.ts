import { supabase } from '../supabaseClient';

export const REVIEW_MAX_LENGTH = 500;

export interface Review {
    userId: string;
    rating: number; // 0.5 – 5 in half steps
    body: string;
    updatedAt: string;
    username: string;
    avatarIcon: string | null;
}

// Everyone's reviews of one album, newest first
export async function fetchReviews(key: string): Promise<Review[]> {
    const { data, error } = await supabase
        .from('reviews')
        .select('user_id, rating, body, updated_at, vault_users(username, avatar_icon)')
        .eq('album_key', key)
        .order('updated_at', { ascending: false });

    if (error) throw error;

    return (data ?? []).map((r: any) => ({
        userId: r.user_id,
        rating: Number(r.rating),
        body: r.body ?? '',
        updatedAt: r.updated_at,
        username: r.vault_users?.username ?? 'collector',
        avatarIcon: r.vault_users?.avatar_icon ?? null,
    }));
}

export async function saveReview(userId: string, key: string, rating: number, body: string): Promise<void> {
    const { error } = await supabase.from('reviews').upsert(
        {
            user_id: userId,
            album_key: key,
            rating,
            body: body.trim() || null,
            updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,album_key' }
    );
    if (error) throw error;
}

export async function deleteReview(userId: string, key: string): Promise<void> {
    const { error } = await supabase.from('reviews').delete().eq('user_id', userId).eq('album_key', key);
    if (error) throw error;
}
