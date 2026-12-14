const fetch = require('node-fetch');

// Soft origin gate — blocks other websites from reusing this endpoint
// (and our Discogs rate limit) from their pages. Same-origin GETs don't
// send an Origin header, so only reject when a header is present and
// wrong; absence is allowed.
const ALLOWED_ORIGINS = new Set([
    'https://keepingrecord.net',
    'https://www.keepingrecord.net',
    'https://keepingrecord.netlify.app',
    'https://vinyltracker.netlify.app',
    'capacitor://localhost',
    'https://localhost',
    'http://localhost:8888',
    'http://localhost:3000',
    'http://localhost:3210',
]);

function fromAllowed(value) {
    if (ALLOWED_ORIGINS.has(value)) return true;
    for (const origin of ALLOWED_ORIGINS) {
        if (value.startsWith(origin + '/')) return true;
    }
    // Netlify deploy previews (deploy-preview-N--site.netlify.app)
    return value.includes('--keepingrecord.netlify.app') || value.includes('--vinyltracker.netlify.app');
}

function originAllowed(event) {
    const origin = event.headers?.origin;
    if (origin) return fromAllowed(origin);
    const referer = event.headers?.referer;
    if (referer) return fromAllowed(referer);
    return true; // no headers — same-origin GET or non-browser client
}

// Same loose comparison as services/albumKey.ts
function normalizeName(s) {
    const cleaned = s.toLowerCase().replace(/&/g, ' and ').normalize('NFD')
        .replace(/[̀-ͯ]/g, '').normalize('NFC')
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
    return cleaned || s.toLowerCase().trim();
}

// Tracklist of the master release whose title matches exactly — searches are
// fuzzy, and a remix album's tracklist would be worse than none
async function findTracks(artist, album, headers) {
    const searchUrl = `https://api.discogs.com/database/search?type=master&artist=${encodeURIComponent(artist)}&release_title=${encodeURIComponent(album)}`;
    const search = await fetch(searchUrl, { headers });
    if (!search.ok) throw new Error(`Discogs search failed: ${search.status}`);

    const wanted = normalizeName(album);
    // Search results are titled "Artist - Album"
    const exact = ((await search.json()).results || []).filter(r =>
        normalizeName((r.title || '').slice((r.title || '').indexOf(' - ') + 3)) === wanted
    );
    // Several releases can share a title (reissue compilations, singles), so
    // take the original album, and among those the one most people own
    const score = r => {
        const format = r.format || [];
        const isAlbum = format.includes('Album') && !format.includes('Compilation');
        return (isAlbum ? 1e9 : 0) + (r.community?.have || 0);
    };
    const match = exact.sort((a, b) => score(b) - score(a))[0];
    if (!match) return [];

    const master = await fetch(`https://api.discogs.com/masters/${match.id}`, { headers });
    if (!master.ok) throw new Error(`Discogs master failed: ${master.status}`);

    return ((await master.json()).tracklist || [])
        .filter(t => t.type_ === 'track')
        .map(t => ({ position: t.position || '', title: t.title, duration: t.duration || '' }));
}

exports.handler = async (event) => {
    if (!originAllowed(event)) {
        return { statusCode: 403, body: JSON.stringify({ error: 'Forbidden' }) };
    }

    const { q, barcode, artist, album, tracklist } = event.queryStringParameters || {};
    const token = process.env.DISCOGS_TOKEN;
    const headers = {
        'Authorization': `Discogs token=${token}`,
        'User-Agent': 'KeepingRecord/1.0',
    };

    try {
        if (tracklist) {
            if (!artist || !album) {
                return { statusCode: 400, body: JSON.stringify({ error: 'artist and album are required' }) };
            }
            const tracks = await findTracks(artist, album, headers);
            return {
                statusCode: 200,
                headers: {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                    // Tracklists don't change — spare the Discogs rate limit
                    'Cache-Control': 'public, max-age=86400',
                },
                body: JSON.stringify({ tracks }),
            };
        }

        let url;
        if (barcode) {
            // barcode is a dedicated search param per the docs — far more
            // accurate for UPC/EAN lookups than free-text q
            url = `https://api.discogs.com/database/search?barcode=${encodeURIComponent(barcode)}&type=release`;
        } else if (q) {
            url = `https://api.discogs.com/database/search?q=${encodeURIComponent(q)}&type=release`;
        } else {
            // docs show release_title, not album
            url = `https://api.discogs.com/database/search?artist=${encodeURIComponent(artist)}&release_title=${encodeURIComponent(album)}`;
        }

        const response = await fetch(url, { headers });
        if (!response.ok) {
            return {
                statusCode: response.status,
                headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
                body: JSON.stringify({ error: 'Discogs lookup failed' }),
            };
        }
        const data = await response.json();

        if (!data.results || data.results.length === 0) {
            return { statusCode: 200, body: JSON.stringify({ results: [] }) };
        }

        const initialMatch = data.results.find(r => r.type === 'master') || data.results[0];
        let finalMatch = initialMatch;

        // STEP 2: The documented Master resource lookup
        if (initialMatch.master_id) {
            const masterRes = await fetch(`https://api.discogs.com/masters/${initialMatch.master_id}`, { headers });
            if (masterRes.ok) {
                const masterData = await masterRes.json();
                finalMatch = {
                    ...initialMatch,
                    title: masterData.title,
                    artists: masterData.artists,  // use master's artist array
                    year: masterData.year,        // original release year from master
                    genre: masterData.genres,
                    style: masterData.styles,
                };
            }
        }

        // Processing for your App UI. Search results title releases as
        // "Artist - Album" with no artists array; masters have both.
        let searchArtist = "";
        let searchTitle = finalMatch.title || "";
        if (!finalMatch.artists && searchTitle.includes(' - ')) {
            const idx = searchTitle.indexOf(' - ');
            searchArtist = searchTitle.slice(0, idx);
            searchTitle = searchTitle.slice(idx + 3);
        }

        const canonicalArtist = ((finalMatch.artists?.[0]?.name || searchArtist || artist || "").replace(/\s*\(\d+\)$/, '')).trim();
        const canonicalAlbum = (searchTitle.split('(')[0].trim()) || album || "";

        return {
            statusCode: 200,
            headers: {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'public, max-age=1800',
                'Netlify-Vary': 'query',
                'Netlify-CDN-Cache-Control': 'public, s-maxage=14400',
            },
            body: JSON.stringify({
                ...finalMatch,
                canonicalArtist,
                canonicalAlbum,
                year: finalMatch.year || ""
            }),
        };
    } catch (err) {
        return {
            statusCode: 500,
            body: JSON.stringify({ error: err.message, stack: err.stack })
        };
    }
};
