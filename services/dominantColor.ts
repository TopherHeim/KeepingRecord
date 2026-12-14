import { API_BASE } from './apiBase';

import { SIZE, spineColor } from './spineColor';

const colors = new Map<string, Promise<string>>();

export function getDominantColor(imageUrl: string, fallback = '#222222'): Promise<string> {
    const key = JSON.stringify([imageUrl, fallback]);
    const cached = colors.get(key);
    if (cached) return cached;
    if (colors.size >= 256) colors.delete(colors.keys().next().value!);
    const color = extract(imageUrl, fallback).then(value => {
        if (value === fallback) colors.delete(key);
        return value;
    });
    colors.set(key, color);
    return color;
}

async function extract(
    imageUrl: string,
    fallback = '#222222'
): Promise<string> {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';

        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = SIZE;
                canvas.height = SIZE;

                const ctx = canvas.getContext('2d');
                if (!ctx) { resolve(fallback); return; }

                ctx.drawImage(img, 0, 0, SIZE, SIZE);

                const { data } = ctx.getImageData(0, 0, SIZE, SIZE);

                resolve(spineColor(data, fallback));
            } catch {
                resolve(fallback);
            }
        };

        img.onerror = () => resolve(fallback);

        // Route through our proxy instead of hitting Discogs directly
        const proxiedUrl = `${API_BASE}/.netlify/functions/image-proxy?url=${encodeURIComponent(imageUrl)}`;
        img.src = proxiedUrl;
    });
}
