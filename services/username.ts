import { supabase } from '../supabaseClient';
import { API_BASE } from './apiBase';

export const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,20}$/;

export type UsernameResult = 'ok' | 'taken' | 'language' | 'invalid' | 'error';

// Instant check in the browser, so a bad name is caught before anything is
// created. The server runs the same check, and is the one that counts.
// (Loaded on demand: the word list is a few dozen KB nobody needs until now.)
export async function isUsernameBlocked(name: string): Promise<boolean> {
    const { hasBlockedUsername } = await import('./languageFilter');
    return hasBlockedUsername(name);
}

// Creates or renames the signed-in person's profile through the server
export async function claimUsername(name: string, expectedUserId?: string): Promise<UsernameResult> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || (expectedUserId && session.user.id !== expectedUserId)) return 'error';

    try {
        const res = await fetch(`${API_BASE}/.netlify/functions/set-username`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: name }),
        });
        if (res.ok) return 'ok';
        if (res.status === 409) return 'taken';
        if (res.status === 422) return 'language';
        if (res.status === 400) return 'invalid';
        return 'error';
    } catch {
        return 'error';
    }
}
