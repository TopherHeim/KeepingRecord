// Gives each shared shelf (/v/<username>) its own link preview. Chat apps and
// social sites don't run JavaScript, so the tags have to be in the HTML we serve.
// Anything unexpected (unknown or private shelf, database trouble) leaves the
// page with the site-wide tags from index.html.

declare const Netlify: { env: { get(name: string): string | undefined } };

interface Preview {
    title: string;
    description: string;
}

const escapeHtml = (value: string) =>
    value.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

async function describeShelf(username: string): Promise<Preview | null> {
    const url = Netlify.env.get('VITE_SUPABASE_URL');
    const key = Netlify.env.get('VITE_SUPABASE_ANON_KEY');
    // Same shape the signup form enforces
    if (!url || !key || !/^[a-zA-Z0-9_]{1,30}$/.test(username)) return null;

    const query = async (path: string, headers: Record<string, string> = {}) => {
        const res = await fetch(`${url}/rest/v1/${path}`, {
            headers: { apikey: key, Authorization: `Bearer ${key}`, ...headers },
            signal: AbortSignal.timeout(2000),
        });
        if (!res.ok) throw new Error(`Supabase responded ${res.status}`);
        return res;
    };

    // _ is an ilike wildcard, so escape it
    const name = encodeURIComponent(username.replace(/_/g, '\\_'));
    const [owner] = await (await query(`vault_users?username=ilike.${name}&select=id,username,is_public`)).json();
    if (!owner || owner.is_public === false) return null;

    const albumsRes = await query(
        `albums?user_id=eq.${owner.id}&or=(status.is.null,status.neq.wishlist)&select=genre`,
        { Prefer: 'count=exact' },
    );
    const albums: { genre: string | null }[] = await albumsRes.json();
    // The rows are capped by the API; Content-Range ("0-41/42") has the true total
    const count = Number(albumsRes.headers.get('content-range')?.split('/')[1] ?? albums.length);

    const genres: Record<string, number> = {};
    for (const { genre } of albums) {
        if (genre) genres[genre] = (genres[genre] || 0) + 1;
    }
    const topGenre = Object.entries(genres).sort((a, b) => b[1] - a[1])[0]?.[0];

    return {
        title: `${owner.username}'s record collection`,
        description: count > 0
            ? `${count} record${count === 1 ? '' : 's'}${topGenre ? ` · leans ${topGenre}` : ''}`
            : 'A new shelf on KeepingRecord',
    };
}

function applyPreview(html: string, preview: Preview, pageUrl: string): string {
    const setMeta = (doc: string, key: string, value: string) =>
        doc.replace(
            new RegExp(`(<meta\\s+(?:name|property)="${key}"\\s+content=")[^"]*(")`),
            (_match, before, after) => before + escapeHtml(value) + after,
        );

    let out = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(preview.title)} — KeepingRecord</title>`);
    for (const key of ['og:title', 'twitter:title']) out = setMeta(out, key, preview.title);
    for (const key of ['description', 'og:description', 'twitter:description']) out = setMeta(out, key, preview.description);
    return setMeta(out, 'og:url', pageUrl);
}

export default async (request: Request, context: { next: () => Promise<Response> }) => {
    const response = await context.next();
    if (response.status !== 200 || !response.headers.get('content-type')?.includes('text/html')) {
        return response;
    }

    const { origin, pathname } = new URL(request.url);
    const match = pathname.match(/^\/v\/([^/]+)\/?$/);
    if (!match) return response;

    let preview: Preview | null = null;
    try {
        preview = await describeShelf(decodeURIComponent(match[1]));
    } catch (err) {
        console.error('share-preview:', err);
    }
    if (!preview) return response;

    const headers = new Headers(response.headers);
    // These described the unmodified file
    headers.delete('content-length');
    headers.delete('etag');
    return new Response(applyPreview(await response.text(), preview, origin + pathname), {
        status: 200,
        headers,
    });
};

export const config = { path: '/v/*', onError: 'bypass' };
