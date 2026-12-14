import React, { useEffect, useRef, useState } from 'react';

interface BarcodeScannerProps {
    onScan: (barcode: string) => void;
    onClose: () => void;
}

const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

const CameraScanner: React.FC<BarcodeScannerProps & { onBack: () => void }> = ({ onScan, onClose, onBack }) => {
    const hasScanned = useRef(false);
    const videoRef = useRef<HTMLVideoElement>(null);
    const [error, setError] = useState<string | null>(null);
    const [lookingUp, setLookingUp] = useState(false);

    const acceptScan = (code: string, stopFn: () => void) => {
        if (hasScanned.current) return;
        hasScanned.current = true;
        setLookingUp(true);
        if (navigator.vibrate) navigator.vibrate(100);
        stopFn();
        onScan(code);
    };

    useEffect(() => {
        let cancelled = false;
        let stream: MediaStream | null = null;
        let detectTimer: ReturnType<typeof setInterval> | null = null;
        let script: HTMLScriptElement | null = null;
        let stopQuagga: (() => void) | undefined;

        const stopNative = () => {
            if (detectTimer) clearInterval(detectTimer);
            detectTimer = null;
            stream?.getTracks().forEach(t => t.stop());
            stream = null;
        };

        // ── Native BarcodeDetector path (iOS 17+, modern Android/Chrome) ──
        const startNative = async (): Promise<boolean> => {
            const BD = (window as any).BarcodeDetector;
            if (!BD) return false;
            try {
                const supported: string[] = await BD.getSupportedFormats();
                if (cancelled) return true;
                const formats = BARCODE_FORMATS.filter(f => supported.includes(f));
                if (formats.length === 0) return false;

                stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: 'environment',
                        width: { ideal: 1920 },
                        height: { ideal: 1080 },
                    },
                });
                if (cancelled || !videoRef.current) { stopNative(); return true; }

                videoRef.current.srcObject = stream;
                await videoRef.current.play();
                if (cancelled) { stopNative(); return true; }

                const detector = new BD({ formats });
                let lastCode: string | null = null;

                detectTimer = setInterval(async () => {
                    if (hasScanned.current || !videoRef.current) return;
                    try {
                        const codes = await detector.detect(videoRef.current);
                        // A camera frame can finish decoding after the scanner closes.
                        if (cancelled || hasScanned.current) return;
                        if (codes.length === 0) { lastCode = null; return; }
                        const code = codes[0].rawValue;
                        // Require the same code on two consecutive frames to
                        // filter out one-off misreads
                        if (code && code === lastCode) {
                            acceptScan(code, stopNative);
                        }
                        lastCode = code;
                    } catch {
                        // detect() can throw while the video is warming up
                    }
                }, 150);

                return true;
            } catch (err: any) {
                stopNative();
                if (cancelled) return true;
                if (err?.name === 'NotAllowedError') {
                    setError('Camera access was denied. Enable it in your device settings and try again.');
                    return true; // don't fall back — Quagga will fail the same way
                }
                return false;
            }
        };

        // ── Quagga fallback for browsers without BarcodeDetector ──
        const startQuagga = () => {
            script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/quagga/0.12.1/quagga.min.js';
            script.onload = () => {
                if (cancelled) return;
                const Quagga = (window as any).Quagga;

                Quagga.init({
                    inputStream: {
                        type: 'LiveStream',
                        target: document.getElementById('reader'),
                        constraints: {
                            facingMode: 'environment',
                            width: { ideal: 1280 },
                            height: { ideal: 720 },
                        },
                    },
                    decoder: {
                        readers: ['ean_reader', 'ean_8_reader', 'upc_reader', 'upc_e_reader'],
                    },
                    locate: true,
                }, (err: any) => {
                    if (cancelled) {
                        if (!err) Quagga.stop();
                        return;
                    }
                    if (err) {
                        console.error('Quagga init error:', err);
                        setError('Could not start the camera. Check camera permissions and try again.');
                        return;
                    }
                    // Quagga reuses the <video> it finds inside #reader — make
                    // sure it carries the attributes iOS needs for inline
                    // playback, or the feed renders as a black box
                    const video = document.querySelector<HTMLVideoElement>('#reader video');
                    if (video) {
                        video.setAttribute('playsinline', 'true');
                        video.setAttribute('webkit-playsinline', 'true');
                        video.muted = true;
                    }
                    Quagga.start();

                });

                const onDetected = (result: any) => {
                    if (cancelled) return;
                    const code = result.codeResult.code;
                    if (!code || hasScanned.current) return;

                    // Confidence check — only accept when decode error is low
                    const errors = result.codeResult.decodedCodes
                        .filter((c: any) => c.error !== undefined)
                        .map((c: any) => c.error);
                    const avgError = errors.length
                        ? errors.reduce((a: number, b: number) => a + b, 0) / errors.length
                        : 1; // no confidence data — treat as unreliable

                    if (avgError < 0.15) {
                        acceptScan(code, () => Quagga.stop());
                    }
                };
                Quagga.onDetected(onDetected);
                stopQuagga = () => {
                    Quagga.offDetected?.(onDetected);
                    Quagga.stop();
                };
            };
            document.body.appendChild(script);
        };

        (async () => {
            const handled = await startNative();
            if (!handled && !cancelled) startQuagga();
        })();

        return () => {
            cancelled = true;
            stopNative();
            stopQuagga?.();
            if (script?.parentNode) script.parentNode.removeChild(script);
        };
    }, []);

    return (
        <div className="fixed inset-0 bg-black/90 flex flex-col items-center justify-center z-[100] p-4 backdrop-blur-md">
            <div className="bg-[#fdf6e3] bg-clip-padding rounded-2xl p-6 w-full max-w-sm shadow-2xl border-2 border-[#5e3f28] relative">
                <h3 className="text-[#5e3f28] font-bold text-center mb-4 uppercase tracking-tighter">
                    Align Barcode in Box
                </h3>
                <div
                    id="reader"
                    className="w-full overflow-hidden rounded-xl border-4 border-[#5e3f28] bg-black bg-clip-padding shadow-inner"
                    style={{ height: '240px' }}
                >
                    {/* Both engines render into this element: the native path
                        attaches the stream itself, and Quagga adopts any
                        <video> already inside its target — so it must stay
                        visible for both, or the feed shows as a black box */}
                    <video
                        ref={videoRef}
                        className="w-full h-full object-cover"
                        playsInline
                        muted
                    />
                </div>

                {error ? (
                    <p className="text-xs text-red-700 mt-3 text-center font-bold">{error}</p>
                ) : (
                    <div className="absolute top-[50%] left-[50%] -translate-x-1/2 -translate-y-[12px] w-[200px] h-[2px] bg-red-500 shadow-[0_0_10px_red] animate-pulse pointer-events-none"></div>
                )}

                <button
                    onClick={onClose}
                    className="mt-6 w-full py-3 bg-[#D2691E] text-[#fdf6e3] rounded-lg font-bold hover:bg-[#A0522D] shadow-lg active:scale-95 transition-all"
                >
                    Cancel
                </button>
                <button type="button" disabled={lookingUp} onClick={onBack} className="w-full pt-3 text-sm font-bold text-[#5e3f28] underline">
                    {lookingUp ? 'Looking up record…' : 'Use a photo or enter a number'}
                </button>
                <p className="text-[10px] text-[#8b5e3c] mt-4 text-center uppercase font-bold opacity-60">
                    Avoid glare from lights on the plastic sleeve
                </p>
            </div>
        </div>
    );
};

export default function BarcodeScanner({ onScan, onClose }: BarcodeScannerProps) {
    const [camera, setCamera] = useState(false);
    const [number, setNumber] = useState('');
    const [error, setError] = useState('');
    const [status, setStatus] = useState('');
    const picker = useRef<HTMLInputElement>(null);
    const pending = useRef<AbortController | null>(null);
    useEffect(() => () => pending.current?.abort(), []);

    function lookup(code: string) {
        setError('');
        setStatus('Looking up record…');
        onScan(code);
    }

    async function readPhoto(file: File) {
        const controller = new AbortController();
        pending.current?.abort();
        pending.current = controller;
        setError('');
        setStatus('Reading photo…');
        const timer = setTimeout(() => {
            if (controller.signal.aborted) return;
            controller.abort();
            setStatus('');
            setError('Reading took too long. Try a smaller photo or enter the number below.');
        }, 15000);
        let code: string | null = null;
        try {
            const { readBarcodePhoto } = await import('../services/barcodePhoto');
            if (!controller.signal.aborted) code = await readBarcodePhoto(file, controller.signal);
        } catch {
            // Unreadable and unsupported photos can both be retried manually.
        }
        clearTimeout(timer);
        if (controller.signal.aborted) return;
        if (code) lookup(code);
        else {
            setStatus('');
            setError('Couldn’t read this barcode. Crop closer, keep all the bars visible, or enter the number below.');
        }
    }

    if (camera) return <CameraScanner onScan={onScan} onClose={onClose} onBack={() => setCamera(false)} />;
    const primary = 'w-full rounded-lg bg-[#a0522d] text-white font-bold py-3 disabled:opacity-60';
    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4">
            <div role="dialog" aria-modal="true" aria-label="Scan Barcode"
                className="w-full max-w-sm max-h-[92dvh] overflow-y-auto rounded-2xl bg-[#fdf6e3] p-6 text-[#5e3f28]">
                <h2 className="text-xl font-black mb-4">Scan Barcode</h2>
                <fieldset disabled={!!status} className="space-y-3 min-w-0">
                    <button type="button" className={primary} onClick={() => setCamera(true)}>Scan with Camera</button>
                    <input ref={picker} type="file" accept="image/*" aria-label="Barcode image" hidden
                        onChange={event => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) void readPhoto(file);
                        }} />
                    <button type="button" className="w-full rounded-lg border-2 border-[#5e3f28] py-3 font-bold"
                        onClick={() => picker.current?.click()}>Upload Barcode Photo</button>
                    <p className="text-xs">Photos and screenshots stay on this device. Only the barcode number is sent for lookup.</p>
                    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
                    <form className="border-t border-[#d4c5a9] pt-4" onSubmit={event => {
                        event.preventDefault();
                        const code = number.replace(/[\s-]/g, '');
                        if (!/^(?:\d{8}|\d{12,13})$/.test(code)) {
                            setError('Enter an 8, 12 or 13 digit barcode.');
                            return;
                        }
                        lookup(code);
                    }}>
                        <label className="block text-sm font-bold">Or enter the barcode number
                            <input className="block w-full rounded-lg border p-3 my-2 bg-white text-base font-normal"
                                inputMode="numeric" value={number} onChange={e => setNumber(e.target.value)} />
                        </label>
                        <button type="submit" disabled={!number.trim()} className={primary}>Look Up Record</button>
                    </form>
                </fieldset>
                <p role="status" className="text-center mt-2 text-sm">{status}</p>
                <button type="button" className="w-full py-3 font-bold" onClick={() => {
                    pending.current?.abort();
                    onClose();
                }}>Cancel</button>
            </div>
        </div>
    );
}
