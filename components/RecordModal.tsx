import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Album } from '../types';
import { X } from 'lucide-react';
import StarRating from './StarRating';
import { albumKey } from '../services/albumKey';
import { avatarUri } from '../services/avatar';
import { getTracklist, Track } from '../services/tracklist';
import {
    fetchReviews, saveReview, deleteReview, reportReview, fetchMyReports,
    Review, ReportReason, ReviewError, REVIEW_MAX_LENGTH,
} from '../services/reviews';

interface RecordModalProps {
    album: Album;
    userId: string | null;
    onClose: () => void;
    onLoginClick: () => void;
}

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <h3 className="text-[10px] font-mono font-bold tracking-[0.15em] uppercase text-[#D2691E] mb-2">{children}</h3>
);

// ─── The viewer's own rating ──────────────────────────────────────────────────

interface YourReviewProps {
    saved: Review | undefined;
    onSave: (rating: number, body: string) => Promise<void>;
    onRemove: () => Promise<void>;
}

const YourReview: React.FC<YourReviewProps> = ({ saved, onSave, onRemove }) => {
    const [rating, setRating] = useState(saved?.rating ?? 0);
    const [body, setBody] = useState(saved?.body ?? '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const changed = rating !== (saved?.rating ?? 0) || body.trim() !== (saved?.body ?? '');

    const run = async (action: () => Promise<void>, failure: string) => {
        setBusy(true);
        setError('');
        try {
            await action();
        } catch (err) {
            console.error(err);
            setError(err instanceof ReviewError ? err.message : failure);
        }
        setBusy(false);
    };

    return (
        <div className="p-4 rounded-xl bg-[#f4ebd6] border border-[#d4c5a9]">
            <SectionTitle>Your rating</SectionTitle>
            <div className="flex items-center gap-3">
                <StarRating value={rating} size={32} onChange={setRating} />
                <span className="text-sm font-mono text-[#8B5E3C]">{rating ? rating.toFixed(1) : ''}</span>
            </div>
            <textarea
                value={body}
                onChange={e => setBody(e.target.value)}
                maxLength={REVIEW_MAX_LENGTH}
                rows={3}
                placeholder="Short review (optional)"
                aria-label="Short review"
                className="mt-3 w-full p-2.5 rounded-lg border-2 border-[#8B5E3C]/30 bg-[#FDF6E3] text-base md:text-sm text-[#3e2b1c] placeholder-[#8B5E3C]/50 focus:outline-none focus:border-[#8B5E3C] resize-none"
            />
            <div className="flex justify-between text-[11px] text-[#8B5E3C] mb-2">
                <span>Everyone can see your rating and review.</span>
                <span className="font-mono">{body.length}/{REVIEW_MAX_LENGTH}</span>
            </div>
            <div className="flex items-center gap-3">
                <button
                    type="button"
                    disabled={busy || !rating || !changed}
                    onClick={() => run(() => onSave(rating, body), "Couldn't save. Please try again.")}
                    className="px-4 py-2 rounded-lg bg-[#D2691E] hover:bg-[#A0522D] text-white text-sm font-bold border-2 border-[#5e3f28] disabled:opacity-50 disabled:cursor-default"
                >
                    {saved ? (changed ? 'Update' : 'Saved') : 'Save'}
                </button>
                {saved && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => run(async () => { await onRemove(); setRating(0); setBody(''); }, "Couldn't remove it. Please try again.")}
                        className="text-sm font-bold text-[#8B5E3C] hover:text-red-700"
                    >
                        Remove
                    </button>
                )}
                {!rating && body && <span className="text-xs text-[#8B5E3C]">Pick a star rating to save.</span>}
                {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
            </div>
        </div>
    );
};

// ─── Reporting someone else's review ──────────────────────────────────────────

const REPORT_REASONS: { reason: ReportReason; label: string }[] = [
    { reason: 'hateful', label: 'Hateful or abusive' },
    { reason: 'spam', label: 'Spam' },
    { reason: 'other', label: 'Something else' },
];

const ReportReview: React.FC<{ reported: boolean; onReport: (reason: ReportReason) => Promise<void> }> = ({ reported, onReport }) => {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    if (reported) return <span className="text-[11px] text-[#8B5E3C]">Reported. Thanks for letting us know.</span>;

    if (!open) {
        return (
            <button type="button" onClick={() => setOpen(true)} className="text-[11px] font-bold text-[#8B5E3C] hover:text-red-700">
                Report
            </button>
        );
    }

    const choose = async (reason: ReportReason) => {
        setBusy(true);
        setError('');
        try {
            await onReport(reason);
        } catch (err) {
            console.error(err);
            setError("Couldn't send the report. Please try again.");
            setBusy(false);
        }
    };

    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
            <span className="text-[#8B5E3C]">Report as:</span>
            {REPORT_REASONS.map(({ reason, label }) => (
                <button
                    key={reason}
                    type="button"
                    disabled={busy}
                    onClick={() => choose(reason)}
                    className="font-bold text-[#5e3f28] hover:text-red-700 disabled:opacity-50"
                >
                    {label}
                </button>
            ))}
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="text-[#8B5E3C] hover:underline">
                Cancel
            </button>
            {error && <span role="alert" className="text-red-700">{error}</span>}
        </div>
    );
};

// ─── The modal ────────────────────────────────────────────────────────────────

// Mount with key={album.id} so each record starts with a clean state
const RecordModal: React.FC<RecordModalProps> = ({ album, userId, onClose, onLoginClick }) => {
    const [imgError, setImgError] = useState(false);
    const [tracks, setTracks] = useState<Track[] | null>(null); // null = loading
    const [reviews, setReviews] = useState<Review[] | null>(null);
    const [reviewsFailed, setReviewsFailed] = useState(false);
    const [reported, setReported] = useState<Set<string>>(new Set());
    // A text selection dragged out of the review box must not count as a
    // click on the backdrop
    const pressedBackdrop = useRef(false);

    const key = albumKey(album.artist, album.title);
    const hasCover = !!album.coverUrl && !imgError;

    const isOwnRecord = !!userId && album.userId === userId && album.status !== 'wishlist';
    const mine = reviews?.find(r => r.userId === userId);
    const average = reviews?.length ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0;
    // Your own review shows in the editor above, so don't repeat it
    const listed = (reviews ?? []).filter(r => r.body && !(isOwnRecord && r.userId === userId));

    useEffect(() => {
        let live = true;
        getTracklist(album.artist, album.title).then(t => { if (live) setTracks(t); });
        return () => { live = false; };
    }, [album.artist, album.title]);

    const loadReviews = useCallback(async () => {
        try {
            const found = await fetchReviews(key);
            setReviews(found);
            setReviewsFailed(false);
            // Remember which ones this person already reported
            if (userId) fetchMyReports(found.map(r => r.id)).then(setReported).catch(console.error);
        } catch (err) {
            console.error(err);
            setReviewsFailed(true);
        }
    }, [key, userId]);

    useEffect(() => { loadReviews(); }, [loadReviews]);

    // Hold the page still behind the modal, and close on Escape
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            // Not while typing a review — that would throw the draft away
            if (e.key === 'Escape' && !(e.target instanceof HTMLTextAreaElement)) onClose();
        };
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey);
        return () => {
            document.body.style.overflow = '';
            window.removeEventListener('keydown', onKey);
        };
    }, [onClose]);

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-3 md:p-6 animate-in fade-in duration-300"
            onMouseDown={e => { pressedBackdrop.current = e.target === e.currentTarget; }}
            onClick={e => { if (pressedBackdrop.current && e.target === e.currentTarget) onClose(); }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={`${album.title} by ${album.artist}`}
                className="relative w-full max-w-3xl max-h-full flex flex-col bg-[#fdf6e3] bg-clip-padding rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.5)] overflow-hidden border-4 md:border-8 border-[#5e3f28]"
            >
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="absolute top-3 right-3 z-20 p-2 bg-black/40 hover:bg-black/70 text-[#FDF6E3] rounded-full transition-colors"
                >
                    <X size={20} />
                </button>

                {/* ── Header: spinning record, title, overall rating ── */}
                <div className="relative shrink-0 overflow-hidden bg-[#4a3b2a]">
                    {hasCover && (
                        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${album.coverUrl})` }} />
                    )}
                    <div className="absolute inset-0 bg-black/65" />

                    <div className="relative flex items-center gap-4 md:gap-6 p-4 md:p-6 pr-14">
                        <div className="relative w-24 h-24 md:w-36 md:h-36 shrink-0 rounded-full bg-black shadow-2xl flex items-center justify-center animate-[spin_3s_linear_infinite]">
                            <div className="absolute inset-0 rounded-full bg-[repeating-radial-gradient(#222_0,#222_2px,#111_3px,#111_4px)] opacity-90" />
                            <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-transparent via-white/10 to-transparent pointer-events-none" />
                            <div
                                className="w-10 h-10 md:w-14 md:h-14 rounded-full relative z-10 overflow-hidden"
                                style={hasCover ? {} : { backgroundColor: album.spineColor }}
                            >
                                {hasCover && (
                                    <img src={album.coverUrl!} alt="" className="w-full h-full object-cover" onError={() => setImgError(true)} />
                                )}
                            </div>
                            <div className="w-2 h-2 rounded-full absolute z-20 bg-gradient-to-br from-white to-gray-500" />
                        </div>

                        <div className="min-w-0 text-[#FDF6E3]">
                            <h2 className="text-xl md:text-3xl font-black leading-tight capitalize line-clamp-2">{album.title}</h2>
                            <p className="text-sm md:text-lg font-medium text-[#FDF6E3]/80 capitalize truncate">{album.artist}</p>
                            <p className="text-[11px] font-mono text-[#FDF6E3]/60 mt-0.5">
                                {[album.genre, album.year].filter(Boolean).join(' · ')}
                            </p>
                            {reviews && (
                                <div className="flex items-center gap-2 mt-2 whitespace-nowrap">
                                    {reviews.length > 0 ? (
                                        <>
                                            <StarRating value={average} />
                                            <span className="text-sm font-bold">{average.toFixed(1)}</span>
                                            <span className="text-[11px] text-[#FDF6E3]/60">
                                                {reviews.length} rating{reviews.length === 1 ? '' : 's'}
                                            </span>
                                        </>
                                    ) : (
                                        <span className="text-[11px] text-[#FDF6E3]/60">No ratings yet</span>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* ── Body: tracklist beside ratings on desktop, stacked on phones ── */}
                <div className="min-h-0 overflow-y-auto overscroll-contain grid md:grid-cols-2 gap-6 p-4 md:p-6">
                    <section>
                        <SectionTitle>Tracklist</SectionTitle>
                        {tracks === null ? (
                            <p className="text-sm text-[#8B5E3C] animate-pulse">Finding the tracks…</p>
                        ) : tracks.length === 0 ? (
                            <p className="text-sm text-[#8B5E3C]">No tracklist found for this record.</p>
                        ) : (
                            <ol>
                                {tracks.map((t, i) => (
                                    <li key={`${t.position}-${i}`} className="flex items-baseline gap-3 py-1.5 border-b border-[#5e3f28]/10 text-sm text-[#3e2b1c]">
                                        <span className="w-8 shrink-0 text-[11px] font-mono text-[#8B5E3C]">{t.position}</span>
                                        <span className="flex-1 min-w-0">{t.title}</span>
                                        <span className="text-[11px] font-mono text-[#8B5E3C]">{t.duration}</span>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </section>

                    <section className="space-y-5">
                        {reviewsFailed && (
                            <p role="alert" className="text-sm text-red-700">Couldn't load ratings. Close this and try again.</p>
                        )}

                        {reviews && isOwnRecord && (
                            <YourReview
                                saved={mine}
                                onSave={async (rating, body) => { await saveReview(key, rating, body); await loadReviews(); }}
                                onRemove={async () => { await deleteReview(userId!, key); await loadReviews(); }}
                            />
                        )}

                        {!userId && (
                            <button type="button" onClick={onLoginClick} className="text-sm font-bold text-[#D2691E] hover:underline">
                                Log in to rate the records you own
                            </button>
                        )}

                        {reviews && (
                            <div>
                                <SectionTitle>Reviews</SectionTitle>
                                {listed.length === 0 ? (
                                    <p className="text-sm text-[#8B5E3C]">No written reviews from others yet.</p>
                                ) : (
                                    <ul className="space-y-3">
                                        {listed.map(r => (
                                            <li key={r.userId} className="pb-3 border-b border-[#5e3f28]/10">
                                                <div className="flex items-center gap-2">
                                                    <img src={avatarUri(r.avatarIcon || r.username)} alt="" className="w-7 h-7 rounded-full border border-[#5e3f28]" />
                                                    <span className="text-sm font-bold text-[#3e2b1c] truncate">{r.username}</span>
                                                    <span className="ml-auto"><StarRating value={r.rating} size={13} /></span>
                                                </div>
                                                <p className="mt-1.5 text-sm text-[#5e3f28] whitespace-pre-line break-words">{r.body}</p>
                                                {userId && r.userId !== userId && (
                                                    <div className="mt-1.5">
                                                        <ReportReview
                                                            reported={reported.has(r.id)}
                                                            onReport={async reason => {
                                                                await reportReview(r.id, userId, reason);
                                                                setReported(prev => new Set(prev).add(r.id));
                                                            }}
                                                        />
                                                    </div>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        )}
                    </section>
                </div>
            </div>
        </div>
    );
};

export default RecordModal;
