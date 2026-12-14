import { useEffect, useEffectEvent, useState } from 'react';
import type { User as AuthUser } from '@supabase/supabase-js';
import { supabase } from '../supabaseClient';
import { claimUsername } from '../services/username';
import { Tab, type User } from '../types';

async function readProfile(id: string, signal: AbortSignal): Promise<User | null> {
    const { data, error } = await supabase.from('vault_users')
        .select('*').eq('id', id).abortSignal(signal).maybeSingle();
    // A failed read doesn't mean that a new profile should be created.
    if (error) throw error;
    return data;
}

// Email-confirmed signups first have permission to claim a name on login.
async function ensureProfile(user: AuthUser, signal: AbortSignal) {
    const existing = await readProfile(user.id, signal);
    if (existing) return existing;

    const base = String(user.user_metadata?.username || user.email?.split('@')[0] || 'collector')
        .replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20) || 'collector';
    const digits = () => Math.floor(1000 + Math.random() * 9000);
    const fallback = `collector_${digits()}`;
    let skipToNeutral = false;
    for (const name of [base, `${base.slice(0, 15)}_${digits()}`, fallback]) {
        if (signal.aborted) return null;
        if (skipToNeutral && name !== fallback) continue;
        const result = await claimUsername(name, user.id);
        if (result === 'ok') return readProfile(user.id, signal);
        if (result === 'language' || result === 'invalid') skipToNeutral = true;
        else if (result !== 'taken') break;
    }
    return null;
}

type SessionEvents = {
    onAccountChange: () => void;
    onRecovery: () => void;
    onOpeningTab: (tab: Tab) => void;
};

export function useSession(events: SessionEvents) {
    const [accountId, setAccountId] = useState<string | null>();
    const [email, setEmail] = useState<string | null>(null);
    const [profile, setProfile] = useState<User | null>(null);
    const onAccountChange = useEffectEvent(events.onAccountChange);
    const onRecovery = useEffectEvent(events.onRecovery);
    const onOpeningTab = useEffectEvent(events.onOpeningTab);

    useEffect(() => {
        // undefined = waiting for INITIAL_SESSION, null = confirmed guest.
        let previousId: string | null | undefined;
        let lookup: AbortController | undefined;
        let timer: ReturnType<typeof setTimeout>;
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
            const user = session?.user;
            const nextId = user?.id ?? null;
            setEmail(user?.email ?? null);
            if (nextId !== previousId) {
                const initial = previousId === undefined;
                previousId = nextId;
                clearTimeout(timer);
                lookup?.abort();
                setAccountId(nextId);
                setProfile(null);
                onAccountChange();

                if (user) {
                    lookup = new AbortController();
                    const { signal } = lookup;
                    // Keep database calls out of the Supabase auth callback.
                    timer = setTimeout(async () => {
                        try {
                            const loaded = await ensureProfile(user, signal);
                            if (!loaded || signal.aborted) return;
                            setProfile(loaded);
                            const tab = loaded.pref_opening_tab;
                            if (initial && tab && tab !== Tab.SHOWCASE && Object.values(Tab).includes(tab as Tab)) {
                                onOpeningTab(tab as Tab);
                            }
                        } catch (error) {
                            if (!signal.aborted) console.error('Could not load profile', error);
                        }
                    }, 0);
                }
            }
            // Recovery can come through for a session that is already signed in.
            if (event === 'PASSWORD_RECOVERY') onRecovery();
        });
        return () => {
            clearTimeout(timer);
            lookup?.abort();
            subscription.unsubscribe();
        };
    }, []);

    // LoginModal can resolve before the full profile. Never replace a full
    // profile with the partial one returned by the login form.
    const acceptLogin = (user: User) => setProfile(prev => prev ?? user);
    const patchProfile = (patch: Partial<User>) => {
        setProfile(prev => prev && prev.id === accountId ? { ...prev, ...patch } : prev);
    };

    return {
        ready: accountId !== undefined,
        userId: accountId ?? null,
        email,
        profile: profile?.id === accountId ? profile : null,
        acceptLogin,
        patchProfile,
    };
}
