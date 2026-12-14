import sharp from 'sharp';

const side = 264;
const palette = ['#ca5826', '#497167', '#d99c3b', '#875052', '#436277', '#ae603a'];

async function cover(raw: string, signal: AbortSignal) {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        !/(^|\.)(discogs\.com|mzstatic\.com)$/.test(url.hostname)) return null;
    const response = await fetch(url, { signal, redirect: 'error', headers: { 'User-Agent': 'KeepingRecord/1.0' } });
    if (!response.ok || !response.body || !/^image\/(jpeg|png|webp)\b/i.test(response.headers.get('content-type') ?? '')) {
        await response.body?.cancel();
        return null;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body.getReader();
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 5 * 1024 * 1024) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
    const source = sharp(Buffer.concat(chunks), { limitInputPixels: 16000000 });
    const { format } = await source.metadata();
    if (!['jpeg', 'png', 'webp'].includes(format ?? '')) return null;
    return source.resize(side, side).jpeg().toBuffer();
}

// Three sleeves per row with the vinyl peeking out. The artwork never
// enters the SVG, and the renderer doesn't depend on server fonts.
export async function renderSleeves(urls: string[]) {
    const signal = AbortSignal.timeout(3200);
    const images = await Promise.all(urls.slice(0, 6).map(url => cover(url, signal).catch(() => null)));
    const covers = images.filter((image): image is Buffer => image !== null);
    if (!covers.length) return null;
    const layers: sharp.OverlayOptions[] = [];
    const grooves = Array.from({ length: 13 }, (_, i) =>
        `<circle r="${56 + i * 5.5}" fill="none" stroke="#443d38" stroke-width="1.5"/>`).join('');
    const slots = palette.map((color, i) => {
        const left = 47 + (i % 3) * 379;
        const top = 37 + Math.floor(i / 3) * 292;
        if (covers[i]) layers.push({ input: covers[i], left, top });
        return `<g transform="translate(${left} ${top})">
            <g transform="translate(216 132)">
                <circle r="131" fill="#1d1a19"/>${grooves}
                <circle r="49" fill="${color}"/><circle r="30" fill="#ffecc6"/>
            </g>
            <rect x="4" y="5" width="268" height="268" rx="3" fill="#72482e"/>
            <rect x="-2" y="-2" width="268" height="268" fill="${color}" stroke="#432918" stroke-width="3"/>
            <circle cx="132" cy="132" r="104" fill="#201f1d"/>
            <circle cx="132" cy="132" r="43" fill="#fbe8c2"/>
            <circle cx="132" cy="132" r="9" fill="${color}"/>
        </g>`;
    }).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
        <rect width="1200" height="630" fill="#f7e7c7"/>
        <rect x="10" y="10" width="1180" height="610" rx="9" stroke="#543721" stroke-width="4" fill="none"/>
        ${slots}</svg>`;
    return sharp(Buffer.from(svg)).composite(layers).jpeg({ quality: 88 }).toBuffer();
}
