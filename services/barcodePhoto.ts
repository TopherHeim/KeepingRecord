import { BaseLoggger, Html5QrcodeSupportedFormats as Format } from 'html5-qrcode/esm/core';
import { ZXingHtml5QrcodeDecoder } from 'html5-qrcode/esm/zxing-html5-qrcode-decoder';

// Decode only retail barcodes. Keep pixels in a local canvas and send only
// the detected number through the same lookup used by the live scanner.
export async function readBarcodePhoto(file: File, signal: AbortSignal): Promise<string | null> {
    if (file.size > 25 * 1024 * 1024 || file.type === 'image/svg+xml') return null;
    const image = new Image();
    const url = URL.createObjectURL(file);
    const canvas = document.createElement('canvas');
    try {
        image.src = url;
        await image.decode();
        signal.throwIfAborted();
        const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
        const w = Math.round(image.naturalWidth * scale);
        const h = Math.round(image.naturalHeight * scale);
        const decoder = new ZXingHtml5QrcodeDecoder(
            [Format.EAN_13, Format.EAN_8, Format.UPC_A, Format.UPC_E], false, new BaseLoggger(false),
        );
        // The 1D reader checks rows around the center in both directions.
        // Try both orientations and additional bands for off-center labels.
        for (const sideways of [false, true]) {
            const width = sideways ? h : w;
            const height = sideways ? w : h;
            for (const center of [0.5, 0.25, 0.75, 0.1, 0.9]) {
                signal.throwIfAborted();
                const band = center === 0.5 ? height : Math.ceil(height * 0.28);
                canvas.width = width + 80;
                canvas.height = band;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (!ctx) return null;
                ctx.fillStyle = 'white';
                ctx.fillRect(0, 0, canvas.width, band);
                ctx.translate(40 + (sideways ? h : 0), Math.round(band / 2 - height * center));
                if (sideways) ctx.rotate(Math.PI / 2);
                ctx.drawImage(image, 0, 0, w, h);
                const result = await decoder.decodeAsync(canvas).catch(() => null);
                if (result && /^(?:\d{8}|\d{12,13})$/.test(result.text)) return result.text;
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }
        return null;
    } finally {
        URL.revokeObjectURL(url);
        canvas.width = canvas.height = 0;
    }
}
