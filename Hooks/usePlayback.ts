import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import type { Album } from '../types';

const activityEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const;

export function useIdleShowcase(enabled: boolean, seconds: number, onIdle: () => void) {
    const enterShowcase = useEffectEvent(onIdle);
    useEffect(() => {
        if (!enabled) return;
        let timer: ReturnType<typeof setTimeout>;
        const reset = () => {
            clearTimeout(timer);
            timer = setTimeout(() => enterShowcase(), seconds * 1000);
        };
        activityEvents.forEach(event => window.addEventListener(event, reset));
        reset();
        return () => {
            activityEvents.forEach(event => window.removeEventListener(event, reset));
            clearTimeout(timer);
        };
    }, [enabled, seconds]);
}

type MotionAPI = typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> };
const motionApi = () => window.DeviceMotionEvent as MotionAPI | undefined;

export function useShakeToPlay(enabled: boolean, albums: Album[], onPlay: (album: Album) => void) {
    const [granted, setGranted] = useState(() => !!motionApi() && !motionApi()?.requestPermission);
    const lastShake = useRef(0);

    // iOS requires the permission request to start directly from a user gesture.
    const requestPermission = async () => {
        const api = motionApi();
        if (granted || !api?.requestPermission) return;
        try {
            setGranted(await api.requestPermission() === 'granted');
        } catch {
            setGranted(false);
        }
    };

    const playRandom = useEffectEvent(() => {
        const now = Date.now();
        if (!albums.length || now - lastShake.current < 2000) return;
        lastShake.current = now;
        onPlay(albums[Math.floor(Math.random() * albums.length)]);
        void Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {});
    });

    const listening = granted && enabled && albums.length > 0;
    useEffect(() => {
        if (!listening) return;
        let last = { x: 0, y: 0, z: 0 };
        const handleMotion = (event: DeviceMotionEvent) => {
            const acc = event.accelerationIncludingGravity ?? event.acceleration;
            if (!acc) return;
            const x = acc.x ?? 0, y = acc.y ?? 0, z = acc.z ?? 0;
            const force = Math.abs(x - last.x) + Math.abs(y - last.y) + Math.abs(z - last.z);
            last = { x, y, z };
            if (force > 25) playRandom();
        };
        window.addEventListener('devicemotion', handleMotion);
        return () => window.removeEventListener('devicemotion', handleMotion);
    }, [listening]);

    return requestPermission;
}
