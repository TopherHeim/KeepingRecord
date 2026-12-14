export const SIZE = 50;
// The left edge of the cover art is the closest match to the record's actual
// spine, so weight those columns much more heavily than the rest of the cover.
const SPINE_COLUMNS = 10;

function buildHistogram(
    data: Uint8ClampedArray | Uint8Array,
    maxColumn: number
): Record<string, number> {
    const colorCounts: Record<string, number> = {};

    for (let i = 0; i < data.length; i += 4) {
        const pixelIndex = i / 4;
        const x = pixelIndex % SIZE;
        if (x >= maxColumn) continue;

        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];

        if (a < 128) continue;
        if (r < 20 && g < 20 && b < 20) continue;
        if (r > 235 && g > 235 && b > 235) continue;

        // Quantize into 20-wide buckets, clamped so channels near 255 don't
        // round up past the valid range and produce broken hex strings
        const rr = Math.min(255, Math.round(r / 20) * 20);
        const gg = Math.min(255, Math.round(g / 20) * 20);
        const bb = Math.min(255, Math.round(b / 20) * 20);

        const key = `${rr},${gg},${bb}`;
        colorCounts[key] = (colorCounts[key] || 0) + 1;
    }

    return colorCounts;
}

export function spineColor(data: Uint8ClampedArray | Uint8Array, fallback = '#222222'): string {
    let counts = buildHistogram(data, SPINE_COLUMNS);
    if (!Object.keys(counts).length) counts = buildHistogram(data, SIZE);
    const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    return dominant ? '#' + dominant.split(',').map(v => Number(v).toString(16).padStart(2, '0')).join('') : fallback;
}
