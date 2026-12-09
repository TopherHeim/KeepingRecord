import { createClient } from '@supabase/supabase-js';
import { hasBlockedLanguage } from '../../services/languageFilter';

// Reviews are saved here, not straight from the browser, so the checks below
// can't be skipped. The caller is identified from their own access token, so
// a client can only ever write its own review.
//
//   1. banned people are turned away
//   2. more than 10 saves in 10 minutes is too fast
//   3. language we don't allow is rejected, and 3 rejections within an hour
//      earn a ban (1 day, then 7 days, then for good — see ban_from_reviews)

const MAX_SAVES = 10;
const SAVE_WINDOW_MS = 10 * 60 * 1000;
const MAX_STRIKES = 3;
const STRIKE_WINDOW_MS = 60 * 60 * 1000;
const MAX_BODY = 500;

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};

const reply = (status: number, body: Record<string, unknown>, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', ...extra },
    });

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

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
        console.error('save-review: missing Supabase credentials');
        return reply(500, { error: 'Server not configured' });
    }

    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) return reply(401, { error: 'Missing auth token' });

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData?.user) {
        return reply(401, { error: 'Invalid auth token' });
    }
    const uid = userData.user.id;

    // 1. Banned?
    const { data: bans, error: banError } = await admin
        .from('review_bans').select('banned_until').eq('user_id', uid).limit(1);
    if (banError) {
        console.error('save-review: ban lookup failed:', banError.message);
        return reply(500, { error: 'Failed to save' });
    }
    const ban = bans?.[0];
    if (ban && (ban.banned_until === null || new Date(ban.banned_until) > new Date())) {
        return reply(403, { error: 'banned', until: ban.banned_until });
    }

    // 2. Too fast?
    const { count: recent, error: rateError } = await admin
        .from('review_attempts')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', uid)
        .gte('created_at', ago(SAVE_WINDOW_MS));
    if (rateError) {
        console.error('save-review: rate lookup failed:', rateError.message);
        return reply(500, { error: 'Failed to save' });
    }
    if ((recent ?? 0) >= MAX_SAVES) {
        return reply(429, { error: 'rate' }, { 'Retry-After': String(SAVE_WINDOW_MS / 1000) });
    }

    let input: any;
    try {
        input = await req.json();
    } catch {
        return reply(400, { error: 'Invalid request' });
    }

    const albumKey = input?.albumKey;
    const rating = input?.rating;
    const body = typeof input?.body === 'string' ? input.body.trim() : '';

    if (typeof albumKey !== 'string' || albumKey.length < 3 || albumKey.length > 600) {
        return reply(400, { error: 'Invalid album' });
    }
    if (typeof rating !== 'number' || rating < 0.5 || rating > 5 || rating * 2 !== Math.trunc(rating * 2)) {
        return reply(400, { error: 'Invalid rating' });
    }
    if (body.length > MAX_BODY) {
        return reply(400, { error: 'Review too long' });
    }

    // 3. Language
    const blocked = !!body && hasBlockedLanguage(body);

    // Every attempt is logged — it feeds the speed limit and the strike count
    const { error: logError } = await admin.from('review_attempts').insert({ user_id: uid, blocked });
    if (logError) {
        console.error('save-review: attempt log failed:', logError.message);
        return reply(500, { error: 'Failed to save' });
    }
    // Housekeeping: old attempts are of no use, so tidy them now and then
    if (Math.random() < 0.05) {
        await admin.from('review_attempts').delete().lt('created_at', ago(2 * 24 * 60 * 60 * 1000));
    }

    if (blocked) {
        const { count: strikes } = await admin
            .from('review_attempts')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', uid)
            .eq('blocked', true)
            .gte('created_at', ago(STRIKE_WINDOW_MS));

        if ((strikes ?? 0) >= MAX_STRIKES) {
            const { data: until, error: rpcError } = await admin.rpc('ban_from_reviews', {
                target: uid,
                why: 'Repeated language we do not allow',
            });
            if (rpcError) console.error('save-review: ban failed:', rpcError.message);
            return reply(403, { error: 'banned', until: until ?? null });
        }
        return reply(422, { error: 'language' });
    }

    // `hidden` is left alone, so editing a reported review doesn't unhide it
    const { error } = await admin.from('reviews').upsert(
        {
            user_id: uid,
            album_key: albumKey,
            rating,
            body: body || null,
            updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,album_key' },
    );
    if (error) {
        console.error('save-review: save failed:', error.message);
        return reply(500, { error: 'Failed to save' });
    }

    return reply(200, { ok: true });
};
