import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { supabase } from '../supabaseClient';
import type { Album, User } from '../types';
import { compareCollector, loadRoster, localStats, type Collector, type UserStats } from '../services/friends';
import ProfileIcon from './ProfileIcon';
import { avatarUri } from '../services/avatar';

interface FriendsViewProps {
    ownedCollection: Album[];
    currentUser: User | null;
    userId?: string;
    onSelectUser: (user: User) => void;
    onUpdateAvatar: () => void;
    onLoginClick: () => void;
}

const FriendsView: React.FC<FriendsViewProps> = ({
    ownedCollection,
    currentUser,
    userId,
    onSelectUser,
    onUpdateAvatar,
    onLoginClick,
}) => {
    const [seg, setSeg] = useState<'friends' | 'discover'>('friends');
    const [query, setQuery] = useState('');
    const [openId, setOpenId] = useState<string | null>(null);
    const [page, setPage] = useState(0);
    const [more, setMore] = useState(false);
    const [visibleUsers, setUsers] = useState<Collector[]>([]);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    const [saving, setSaving] = useState<string | null>(null);
    const [followError, setFollowError] = useState(false);
    const [comparison, setComparison] = useState<UserStats | null>(null);
    const [compareError, setCompareError] = useState(false);
    const activeComparison = useRef<AbortController | null>(null);
    const myId = userId ?? import.meta.env.VITE_DEFAULT_USER_ID;
    const myStats = useMemo(() => localStats(ownedCollection), [ownedCollection]);
    const q = query.trim();

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setLoading(true);
        setFailed(false);
        setOpenId(null);
        const timer = setTimeout(async () => {
            try {
                const result = await loadRoster(userId, seg, q, page, signal);
                if (signal.aborted) return;
                if (page && !result.users.length) {
                    setPage(page - 1);
                    return;
                }
                setUsers(result.users);
                setMore(result.more);
            } catch (error) {
                if (signal.aborted) return;
                console.error(error);
                setFailed(true);
            } finally {
                if (!signal.aborted) setLoading(false);
            }
        }, q ? 250 : 0);
        return () => {
            clearTimeout(timer);
            controller.abort();
            activeComparison.current?.abort();
        };
    }, [userId, seg, q, page, retry]);

    const compare = async (id: string | null) => {
        activeComparison.current?.abort();
        setOpenId(id);
        setComparison(null);
        setCompareError(false);
        if (!id) return;
        const controller = new AbortController();
        activeComparison.current = controller;
        try {
            const stats = await compareCollector(id, myId, ownedCollection, controller.signal);
            if (!controller.signal.aborted) setComparison(stats);
        } catch (error) {
            if (controller.signal.aborted) return;
            console.error(error);
            setCompareError(true);
        }
    };

    const toggleFollow = async (target: Collector) => {
        if (!userId) return onLoginClick();
        if (saving) return;
        setSaving(target.id);
        setFollowError(false);
        try {
            const { error } = target.following
                ? await supabase.from('follows').delete().eq('follower_id', userId).eq('followee_id', target.id)
                : await supabase.from('follows').insert([{ follower_id: userId, followee_id: target.id }]);
            if (error) throw error;
            setRetry(value => value + 1);
        } catch (error) {
            console.error(error);
            setFollowError(true);
        } finally {
            setSaving(null);
        }
    };

    const compareRows = (theirs: UserStats) => [
        { label: 'Records', a: myStats.records, b: theirs.records },
        { label: 'Genres', a: myStats.genres, b: theirs.genres },
        { label: 'Decades', a: myStats.decades, b: theirs.decades },
    ].map(r => ({
        ...r,
        aPct: r.a + r.b > 0 ? Math.round((r.a / (r.a + r.b)) * 100) : 50,
    }));

    const renderCard = (user: Collector, open: boolean) => {
        const stats = (open && comparison) || user.stats;
        const following = user.following;
        return (
            <div
                className={`flex flex-col gap-3 bg-[#e3dcd2] border-2 rounded-[14px] shadow-[4px_4px_0px_0px_rgba(94,63,40,0.8)] p-3.5 ${
                    open ? 'border-[#D2691E]' : 'border-[#5e3f28]'
                }`}
            >
                <div className="flex items-center gap-3">
                    <div className="w-[46px] h-[46px] rounded-full bg-[#d4c5a9] border-2 border-[#5e3f28] overflow-hidden flex-shrink-0">
                        <img
                            src={avatarUri(user.avatar_icon || user.username)}
                            alt={`${user.username}'s avatar`}
                            className="w-full h-full object-cover"
                            draggable={false}
                        />
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="font-black text-sm text-[#3e2b1c] truncate">{user.username}</p>
                        <p className="text-[11px] font-mono text-[#8B5E3C] mt-0.5 truncate">
                            {stats ? `${stats.records} records${stats.top_genre ? ` · ${stats.top_genre}` : ''}` : 'Compare to see stats'}
                        </p>
                    </div>
                </div>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={() => compare(open ? null : user.id)}
                        className={`flex-1 flex items-center justify-center px-3 py-[7px] rounded-[9px] border-2 border-[#5e3f28] font-bold text-xs whitespace-nowrap transition-colors ${
                            open
                                ? 'bg-[#5e3f28] text-[#FDF6E3]'
                                : 'bg-transparent text-[#5e3f28] hover:bg-[#5e3f28]/10'
                        }`}
                    >
                        {open ? 'Hide' : 'Compare'}
                    </button>
                    <button
                        type="button"
                        disabled={!!saving}
                        onClick={() => toggleFollow(user)}
                        className={`px-3 py-[7px] rounded-[9px] border-2 border-[#5e3f28] font-bold text-xs whitespace-nowrap shadow-[2px_2px_0px_0px_rgba(94,63,40,0.4)] transition-colors ${
                            following
                                ? 'bg-[#e3dcd2] text-[#5e3f28]'
                                : 'bg-[#D2691E] text-white hover:bg-[#A0522D]'
                        }`}
                    >
                        {saving === user.id ? 'Saving…' : following ? 'Following' : '+ Follow'}
                    </button>
                </div>
            </div>
        );
    };

    const renderComparePanel = (user: User) => {
        const stats = comparison;
        if (!stats) return (
            <div role="status" className="flex-1 p-4 text-[#5e3f28]">
                {compareError ? (
                    <button className="underline" onClick={() => compare(user.id)}>Comparison failed. Retry</button>
                ) : 'Comparing collections…'}
            </div>
        );
        return (
            <div className="flex-[2_1_280px] min-w-0 bg-[#efe9df] border-2 border-[#5e3f28] rounded-[14px] shadow-[4px_4px_0px_0px_rgba(94,63,40,0.8)] p-4 animate-fade-in">
                <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                    <span className="font-mono text-[11px] font-bold tracking-[0.08em] uppercase text-[#8B5E3C]">
                        You vs {user.username}
                    </span>
                    <span className="inline-flex items-center gap-1.5 bg-[#D2691E] text-white text-xs font-bold px-2.5 py-1 rounded-full border-2 border-[#5e3f28]">
                        {stats.common} in common
                    </span>
                </div>
                <div className="flex gap-4 font-mono text-[10px] text-[#8B5E3C] mb-3">
                    <span className="inline-flex items-center gap-[5px]">
                        <span className="w-[9px] h-[9px] rounded-[2px] bg-[#D2691E] inline-block" />you
                    </span>
                    <span className="inline-flex items-center gap-[5px]">
                        <span className="w-[9px] h-[9px] rounded-[2px] bg-[#8B5E3C] inline-block" />{user.username}
                    </span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-x-6 gap-y-3">
                    {compareRows(stats).map(row => (
                        <div key={row.label}>
                            <div className="flex justify-between font-mono text-[11px] mb-1">
                                <span className="text-[#D2691E] font-bold">{row.a}</span>
                                <span className="text-[#5e3f28] font-bold uppercase tracking-[0.06em]">{row.label}</span>
                                <span className="text-[#8B5E3C] font-bold">{row.b}</span>
                            </div>
                            <div className="flex h-[9px] rounded-[5px] overflow-hidden border border-[#5e3f28]">
                                <div className="bg-[#D2691E]" style={{ width: `${row.aPct}%` }} />
                                <div className="flex-1 bg-[#8B5E3C]" />
                            </div>
                        </div>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={() => onSelectUser(user)}
                    className="mt-3.5 w-full py-[9px] rounded-[9px] border-2 border-[#5e3f28] bg-[#5e3f28] text-[#FDF6E3] font-bold text-[13px] hover:bg-[#3e2b1c] transition-colors"
                >
                    View {user.username}'s shelf
                </button>
            </div>
        );
    };

    const emptyMessage = q
        ? `No collectors match "${query.trim()}".`
        : seg === 'friends'
            ? userId
                ? "You're not following anyone yet — find collectors in Discover."
                : 'Log in to follow your favorite collectors.'
            : 'No new collectors to discover right now.';

    return (
        <div className="p-[18px] md:p-6 max-w-6xl mx-auto min-h-screen">
            <h2 className="text-xl font-black tracking-tight text-[#3e2b1c] mb-4">Friends</h2>

            {/* YOUR PROFILE — back to your own collection */}
            {!!userId && !!currentUser && (
                <div
                    onClick={() => onSelectUser(currentUser)}
                    className="bg-[#e3dcd2] bg-clip-padding border-2 border-[#5e3f28] rounded-[14px] shadow-[4px_4px_0px_0px_rgba(94,63,40,0.8)] p-3.5 flex items-center gap-3 cursor-pointer hover:-translate-y-[3px] transition-transform duration-150 mb-4"
                >
                    <ProfileIcon
                        seed={currentUser.avatar_icon || currentUser.username}
                        isEditable={true}
                        onEdit={onUpdateAvatar}
                    />
                    <div className="flex-1 min-w-0">
                        <p className="font-black text-base text-[#3e2b1c] truncate">Your Collection</p>
                        <p className="text-xs font-mono text-[#8B5E3C] mt-0.5">
                            {myStats.records} records · your shelf
                        </p>
                    </div>
                    <ChevronRight size={18} strokeWidth={2.5} className="text-[#8B5E3C] flex-shrink-0" />
                </div>
            )}

            {/* SEARCH */}
            <div className="flex items-center gap-2.5 bg-[#e3dcd2] border-2 border-[#5e3f28] rounded-xl shadow-[4px_4px_0px_0px_rgba(94,63,40,0.8)] px-3.5 py-[11px] mb-3.5">
                <Search size={18} strokeWidth={2.5} className="text-[#8B5E3C] flex-shrink-0" />
                <input
                    value={query}
                    onChange={e => { setQuery(e.target.value); setPage(0); }}
                    placeholder="Find a collector by username…"
                    className="border-none bg-transparent outline-none font-[inherit] text-sm text-[#3e2b1c] placeholder-[#8B5E3C]/70 flex-1 min-w-0"
                />
            </div>

            {/* MY FRIENDS / DISCOVER */}
            <div className="flex gap-1.5 bg-[rgba(94,63,40,0.15)] border-2 border-[#5e3f28] rounded-xl p-[5px] mb-4">
                {([['friends', 'My Friends'], ['discover', 'Discover']] as const).map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => { setSeg(key); setQuery(''); setPage(0); }}
                        className={`flex-1 flex items-center justify-center px-2.5 py-[9px] rounded-lg font-bold text-sm transition-colors ${
                            seg === key && !q
                                ? 'bg-[#FDF6E3] text-[#5e3f28] shadow-[0_1px_3px_rgba(0,0,0,0.15)]'
                                : 'bg-transparent text-[#8B5E3C] hover:text-[#5e3f28]'
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {/* ROSTER GRID */}
            {followError && <p role="alert">Couldn’t update following. Please try again.</p>}
            {loading ? (
                <p role="status">Loading collectors…</p>
            ) : failed ? (
                <button className="underline" onClick={() => setRetry(value => value + 1)}>
                    Couldn’t load collectors. Retry
                </button>
            ) : visibleUsers.length === 0 ? (
                <div className="bg-[#e3dcd2] border-2 border-dashed border-[#8B5E3C] rounded-[14px] p-6 text-center">
                    <p className="text-sm font-bold text-[#5e3f28]">{emptyMessage}</p>
                    {!userId && seg === 'friends' && !q && (
                        <button
                            type="button"
                            onClick={onLoginClick}
                            className="mt-3 px-4 py-2 rounded-[9px] border-2 border-[#5e3f28] bg-[#D2691E] text-white font-bold text-sm shadow-[2px_2px_0px_0px_rgba(94,63,40,0.4)] hover:bg-[#A0522D] transition-colors"
                        >
                            Log In
                        </button>
                    )}
                </div>
            ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(228px,1fr))] gap-3.5 items-start">
                    {visibleUsers.map(user => {
                        const open = openId === user.id;
                        if (!open) return <React.Fragment key={user.id}>{renderCard(user, false)}</React.Fragment>;
                        return (
                            <div key={user.id} className="col-span-full flex flex-wrap gap-3.5 items-stretch">
                                <div className="flex-[1_1_220px] min-w-0">{renderCard(user, true)}</div>
                                {renderComparePanel(user)}
                            </div>
                        );
                    })}
                </div>
            )}
            {!loading && !failed && (page > 0 || more) && (
                <nav aria-label="Collectors" className="flex items-center justify-center gap-4 mt-4 text-[#5e3f28]">
                    <button className="p-3 disabled:opacity-40" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
                    <span>Page {page + 1}</span>
                    <button className="p-3 disabled:opacity-40" disabled={!more} onClick={() => setPage(page + 1)}>Next</button>
                </nav>
            )}
        </div>
    );
};

export default FriendsView;
