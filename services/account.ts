import { supabase } from '../supabaseClient';
import type { User } from '../types';
import { API_BASE } from './apiBase';

export async function saveProfileFields(id: string, patch: Partial<User>) {
    const { error } = await supabase.from('vault_users').update(patch).eq('id', id).select('id').single();
    if (error) throw error;
}

export async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
}

export async function deleteAccount(expectedUserId: string) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || session.user.id !== expectedUserId) throw new Error('Account changed');
    const response = await fetch(`${API_BASE}/.netlify/functions/delete-account`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (!response.ok) throw new Error('Could not delete account');
}
