import { useCallback, useState } from 'react';

type Confirmation = {
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
};

export type RequestConfirmation = (request: Confirmation) => void;

export function useConfirmation() {
    const [confirmation, request] = useState<Confirmation | null>(null);
    const dismiss = useCallback(() => request(null), []);

    // Clear the pending action before starting any asynchronous work.
    const accept = () => {
        dismiss();
        confirmation?.onConfirm();
    };
    return { confirmation, request, dismiss, accept };
}
