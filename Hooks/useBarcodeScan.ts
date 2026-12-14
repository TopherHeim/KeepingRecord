import { useCallback, useEffect, useRef, useState } from 'react';
import { DiscogsLookupError, lookupBarcode } from '../services/barcode';
import type { NewAlbumInput } from '../types';
import type { Toast } from './useToast';

export function useBarcodeScan(
    add: (input: NewAlbumInput) => Promise<boolean>,
    toast: Toast,
) {
    const [target, setTarget] = useState<NewAlbumInput['status'] | null>(null);
    const pending = useRef<AbortController | null>(null);
    const close = useCallback(() => {
        pending.current?.abort();
        pending.current = null;
        setTarget(null);
    }, []);

    useEffect(() => () => pending.current?.abort(), []);

    const onScan = async (barcode: string) => {
        if (!target || pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        try {
            const input = await lookupBarcode(barcode, target, controller.signal);
            if (controller.signal.aborted) return;
            if (!input) {
                toast.error(`No records found for barcode: ${barcode}`);
                return;
            }
            await add(input);
        } catch (error) {
            if (controller.signal.aborted) return;
            console.error('Scan error:', error);
            toast.error(error instanceof DiscogsLookupError ? error.message : 'An error occurred during the scan process.');
        } finally {
            // An older lookup must not close a newly opened scanner.
            if (pending.current === controller) close();
        }
    };
    return { isOpen: target !== null, open: setTarget, close, onScan };
}
