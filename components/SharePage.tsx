import CoverImage from './CoverImage';
import React, { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { loadCollection } from '../services/collection';
import { Album, User } from '../types';
import { avatarUri } from '../services/avatar';

interface SharePageProps {
    username: string;
}

type LoadState = 'loading' | 'ready' | 'private' | 'notfound' | 'error';

interface VaultOwner extends User {
    created_at?: string;
}

function topGenre(records: Album[]): string | null {
    const counts: Record<string, number> = {};
    for (const r of records) {
        if (!r.genre) continue;
        counts[r.genre] = (counts[r.genre] || 0) + 1;
    }
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : null;
}

const RecordTile: React.FC<{ record: Album; priority: boolean }> = ({ record, priority }) => (
    <div
        className="relative rounded-xl border-2 border-[#5e3f28] shadow-[4px_4px_0px_0px_rgba(94,63,40,0.8)] overflow-hidden"
        style={{ aspectRatio: '0.78', backgroundColor: record.spineColor || '#4C566A' }}
    >
        {record.coverUrl && (
            <CoverImage url={record.coverUrl} title={record.title} priority={priority} />
        )}
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.9), rgba(0,0,0,0.25) 55%, transparent)' }} />
        <div className="absolute top-2 right-2 px-[7px] py-0.5 rounded-full bg-black/50 border border-white/20 text-[9px] font-mono text-white/80">
            {record.year}
        </div>
        <div className="absolute bottom-0 left-0 right-0 p-2.5">
            <h3 className="font-black text-white text-sm leading-tight mb-0.5" style={{ textShadow: '0 1px 6px rgba(0,0,0,0.9)' }}>
                {record.title}
            </h3>
            <p className="text-[11px] text-white/70 truncate">{record.artist}</p>
        </div>
    </div>
);

const CtaCard: React.FC = () => (
    <div className="bg-[#FDF6E3] bg-clip-padding border-2 border-[#5e3f28] rounded-[14px] shadow-[4px_4px_0px_0px_rgba(94,63,40,0.8)] p-5 flex flex-col items-center gap-2.5 text-center">
        <p className="text-[15px] font-bold text-[#3e2b1c] leading-snug">Got a shelf of your own?</p>
        <a
            href="/"
            className="w-full bg-[#D2691E] hover:bg-[#A0522D] text-white font-bold text-[15px] py-3 px-6 rounded-[10px] border-2 border-[#5e3f28] shadow-[2px_2px_0px_0px_rgba(94,63,40,1)] transition-colors"
        >
            Start your own collection — free
        </a>
        <p className="text-[11px] text-[#8B5E3C]">Scan a barcode, and your first record is in.</p>
    </div>
);

const SharePage: React.FC<SharePageProps> = ({ username }) => {
    const [state, setState] = useState<LoadState>('loading');
    const [owner, setOwner] = useState<VaultOwner | null>(null);
    const [records, setRecords] = useState<Album[]>([]);

    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setState('loading');
        const load = async () => {
            const { data: userData, error: userError } = await supabase
                .from('vault_users')
                .select('id, username, avatar_icon, is_public, created_at')
                .ilike('username', username.replace(/[\\%_]/g, '\\$&'))
                .abortSignal(signal)
                .maybeSingle();

            if (signal.aborted) return;
            if (userError) throw userError;
            if (!userData || userData.username.toLowerCase() !== username.toLowerCase()) { setState('notfound'); return; }
            if (userData.is_public === false) { setOwner(userData); setState('private'); return; }

            const albums = await loadCollection(userData.id, signal);
            if (signal.aborted) return;
            const collection = albums.filter(album => album.status !== 'wishlist');

            setOwner(userData);
            setRecords(collection);
            setState('ready');
        };

        load().catch(error => {
            if (signal.aborted) return;
            console.error(error);
            setState('error');
        });
        return () => controller.abort();
    }, [username, retry]);

    const latest = records[0] ?? null;
    const genre = topGenre(records);
    const sinceYear = records.length
        ? new Date(records[records.length - 1].addedAt).getFullYear()
        : owner?.created_at
            ? new Date(owner.created_at).getFullYear()
            : new Date().getFullYear();

    return (
        <div className="min-h-screen bg-[#d6cbb8]">
            {/* Header — mirrors the homepage header so shared links feel like the same app */}
            <header className="sticky top-0 z-50 bg-[#8B5E3C] text-[#FDF6E3] shadow-lg border-b-4 border-[#5e3f28]">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center justify-between h-20">
                        <a href="/" className="flex items-center gap-4 no-underline">
                            <div className="relative">
                                <div className="w-12 h-12 bg-black rounded-full border-2 border-[#333] flex items-center justify-center animate-spin-slow shadow-[0_4px_10px_rgba(0,0,0,0.5)] relative overflow-hidden">
                                    <div className="absolute inset-1 rounded-full border border-white/5"></div>
                                    <div className="absolute inset-2 rounded-full border border-white/5"></div>
                                    <div className="absolute inset-3 rounded-full border border-white/5"></div>
                                    <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/5 to-transparent"></div>
                                    <div className="w-5 h-5 rounded-full bg-[#D2691E] border border-black/30 flex items-center justify-center z-10">
                                        <div className="w-1 h-1 bg-white/60 rounded-full shadow-[0_0_2px_rgba(0,0,0,0.8)]"></div>
                                    </div>
                                </div>
                                <div className="absolute -inset-1 border-2 border-[#5e3f28]/50 rounded-full pointer-events-none"></div>
                            </div>
                            <h1 className="text-2xl font-black tracking-tighter text-[#FDF6E3]" style={{ textShadow: '2px 2px 0px rgba(0,0,0,0.2)' }}>
                                Keeping<span className="text-[#D2691E]">Record</span>
                            </h1>
                        </a>
                        <span className="text-[10px] font-mono tracking-[0.1em] text-[#FDF6E3]/60">SHARED COLLECTION</span>
                    </div>
                </div>
            </header>

            <main className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 pb-8">
                {state === 'loading' && (
                    <div className="flex h-64 items-center justify-center text-[#5e3f28]">
                        <p className="animate-pulse font-bold text-lg">Opening the crate…</p>
                    </div>
                )}
                {state === 'error' && (
                    <div role="alert" className="py-16 text-center text-[#5e3f28]">
                        <p>Couldn't load this collection.</p>
                        <button className="p-3 underline" onClick={() => setRetry(value => value + 1)}>
                            Try again
                        </button>
                    </div>
                )}

                {state === 'notfound' && (
                    <div className="pt-16 flex flex-col gap-5 max-w-md mx-auto">
                        <div className="text-center text-[#5e3f28]">
                            <p className="text-2xl font-black mb-1">Collection not found</p>
                            <p className="text-sm text-[#8B5E3C]">This link doesn't match any collection.</p>
                        </div>
                        <CtaCard />
                    </div>
                )}

                {state === 'private' && (
                    <div className="pt-16 flex flex-col gap-5 max-w-md mx-auto">
                        <div className="text-center text-[#5e3f28]">
                            <p className="text-2xl font-black mb-1">This collection is private</p>
                            <p className="text-sm text-[#8B5E3C]">The owner has turned the share link off.</p>
                        </div>
                        <CtaCard />
                    </div>
                )}

                {state === 'ready' && owner && (
                    <>
                        {/* Profile row + latest addition — side by side on desktop */}
                        <div className="md:flex md:items-center md:gap-6 md:pt-4">
                        <div className="pt-6 pb-2 md:py-0 md:flex-1 flex items-center gap-3.5">
                            <div className="w-16 h-16 rounded-full bg-[#d4c5a9] border-2 border-[#5e3f28] shadow-[3px_3px_0px_0px_rgba(94,63,40,0.8)] overflow-hidden flex-shrink-0">
                                <img src={avatarUri(owner.avatar_icon || owner.username)} alt={`${owner.username}'s avatar`} className="w-full h-full object-cover" draggable={false} />
                            </div>
                            <div>
                                <h1 className="text-[26px] font-black tracking-tight text-[#3e2b1c] leading-[1.05]">
                                    {owner.username}'s Collection
                                </h1>
                                <p className="text-[13px] font-medium text-[#8B5E3C] mt-1">
                                    {records.length} records{genre ? ` · leans ${genre}` : ''} · since {sinceYear}
                                </p>
                            </div>
                        </div>

                        {/* Latest addition */}
                        {latest && (
                            <div className="my-4 md:my-0 md:w-[420px] md:flex-none bg-[#5e3f28] bg-clip-padding rounded-[14px] border-2 border-[#3e2b1c] shadow-[4px_4px_0px_0px_rgba(62,43,28,0.6)] px-4 py-3.5 flex items-center gap-3.5 overflow-hidden relative">
                                <div className="relative w-16 h-16 rounded-full bg-black flex-shrink-0 flex items-center justify-center animate-[spin_4s_linear_infinite] shadow-[0_4px_12px_rgba(0,0,0,0.5)]">
                                    <div className="absolute inset-0 rounded-full opacity-90" style={{ background: 'repeating-radial-gradient(#222 0, #222 2px, #111 3px, #111 4px)' }} />
                                    <div className="w-[22px] h-[22px] rounded-full relative z-10 overflow-hidden" style={{ backgroundColor: latest.spineColor || '#4C566A' }}>
                                        {latest.coverUrl && <img src={latest.coverUrl} alt="" className="w-full h-full object-cover" />}
                                    </div>
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[9px] font-mono font-bold tracking-[0.15em] text-[#D2691E] uppercase mb-[3px]">Latest addition</p>
                                    <p className="text-[17px] font-black text-[#FDF6E3] leading-tight truncate">{latest.title}</p>
                                    <p className="text-xs text-[#FDF6E3]/65 mt-0.5 truncate">{latest.artist}{latest.year ? ` · ${latest.year}` : ''}</p>
                                </div>
                            </div>
                        )}
                        </div>

                        {/* Record grid — same breakpoints as the homepage */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 py-2 pb-5 md:pt-6">
                            {records.map((r, index) => <RecordTile key={r.id} priority={index < 4} record={r} />)}
                        </div>

                        <div className="md:max-w-md md:mx-auto">
                            <CtaCard />
                        </div>
                    </>
                )}
            </main>
        </div>
    );
};

export default SharePage;
