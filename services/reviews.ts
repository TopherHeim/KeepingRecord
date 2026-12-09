import { supabase } from '../supabaseClient';
import { API_BASE } from './apiBase';

export const REVIEW_MAX_LENGTH = 500;

export type ReportReason = 'hateful' | 'spam' | 'other';

export interface Review {
    id: string;
    userId: string;
    rating: number; // 0.5 – 5 in half steps
    body: string;
    updatedAt: string;
    username: string;
    avatarIcon: string | null;
}

// An error whose message is safe to show the person
export class ReviewError extends Error {}

// Everyone's reviews of one album, newest first (reviews hidden by reports
// don't come back for anyone but their author)
export async function fetchReviews(key: string): Promise<Review[]> {
    const { data, error } = await supabase
        .from('reviews')
        .select('id, user_id, rating, body, updated_at, vault_users(username, avatar_icon)')
        .eq('album_key', key)
        .order('updated_at', { ascending: false });

    if (error) throw error;

    return (data ?? []).map((r: any) => ({
        id: r.id,
        userId: r.user_id,
        rating: Number(r.rating),
        body: r.body ?? '',
        updatedAt: r.updated_at,
        username: r.vault_users?.username ?? 'collector',
        avatarIcon: r.vault_users?.avatar_icon ?? null,
    }));
}

// Goes through a server function so the language check can't be skipped
export async function saveReview(key: string, rating: number, body: string): Promise<void> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new ReviewError('Please log in again.');

    const res = await fetch(`${API_BASE}/.netlify/functions/save-review`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ albumKey: key, rating, body: body.trim() }),
    });

    if (res.status === 422) {
        throw new ReviewError("That review has language we don't allow. Please reword it.");
    }
    if (res.status === 403) {
        const { until } = await res.json().catch(() => ({ until: null }));
        throw new ReviewError(
            until
                ? `You can't post reviews until ${new Date(until).toLocaleString()}.`
                : "You can't post reviews on this account any more."
        );
    }
    if (res.status === 429) {
        throw new ReviewError("You're posting too quickly. Please wait a few minutes.");
    }
    if (!res.ok) throw new Error(`save-review failed: ${res.status}`);
}

export async function deleteReview(userId: string, key: string): Promise<void> {
    const { error } = await supabase.from('reviews').delete().eq('user_id', userId).eq('album_key', key);
    if (error) throw error;
}

export async function reportReview(reviewId: string, reporterId: string, reason: ReportReason): Promise<void> {
    const { error } = await supabase
        .from('review_reports')
        .insert({ review_id: reviewId, reporter_id: reporterId, reason });
    // 23505: already reported — same outcome as far as the reporter cares
    if (error && error.code !== '23505') throw error;
}

// Which of these reviews the person has already reported
export async function fetchMyReports(reviewIds: string[]): Promise<Set<string>> {
    if (!reviewIds.length) return new Set();
    const { data, error } = await supabase.from('review_reports').select('review_id').in('review_id', reviewIds);
    if (error) throw error;
    return new Set((data ?? []).map((r: any) => r.review_id));
}
