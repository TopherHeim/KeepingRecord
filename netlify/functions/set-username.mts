import { createClient } from '@supabase/supabase-js';
import { hasBlockedUsername } from '../../services/languageFilter';

// Usernames are set here, not straight from the browser, so the language
// check can't be skipped. Creates the profile row if the person doesn't have
// one yet (first login), otherwise renames it. The caller is identified from
// their own access token, so a client can only ever name itself.

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};

const reply = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });

// Same rule the sign-up form and settings screen apply
const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,20}$/;

export default async (req: Request) => {
    if (req.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (req.method !== 'POST') {
        return reply(405, { error: 'Method not allowed' });
    }

    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceKey) {
        console.error('set-username: missing Supabase credentials');
        return reply(500, { error: 'Server not configured' });
    }

    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) return reply(401, { error: 'Missing auth token' });

    let input: any;
    try {
        input = await req.json();
    } catch {
        return reply(400, { error: 'Invalid request' });
    }

    const username = typeof input?.username === 'string' ? input.username.trim() : '';
    if (!USERNAME_PATTERN.test(username)) {
        return reply(400, { error: 'invalid' });
    }
    if (hasBlockedUsername(username)) {
        return reply(422, { error: 'language' });
    }

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData?.user) {
        return reply(401, { error: 'Invalid auth token' });
    }

    // Only the username is written when the profile already exists, so avatar
    // and preferences are untouched
    const { error } = await admin
        .from('vault_users')
        .upsert({ id: userData.user.id, username }, { onConflict: 'id' });

    if (error) {
        // 23505: someone else has the name (usernames are unique ignoring case)
        if (error.code === '23505') return reply(409, { error: 'taken' });
        console.error('set-username: save failed:', error.message);
        return reply(500, { error: 'Failed to save' });
    }

    return reply(200, { ok: true });
};
