import React, { useEffect, useState } from 'react';
import { albumKey, normalizeName } from '../services/albumKey';

export type Match = { artist: string; title: string; genre: string; year: string; coverUrl: string };
type Result = { artistName: string; collectionName: string; releaseDate?: string;
    primaryGenreName?: string; artworkUrl100?: string };

function matches(rows: Result[], artist: string, title: string) {
    const seen = new Set<string>();
    const choices: Match[] = [];
    for (const row of rows) {
        if (!row.artistName || !row.collectionName) continue;
        const key = albumKey(row.artistName, row.collectionName);
        if (seen.has(key)) continue;
        seen.add(key);
        choices.push({
            artist: row.artistName, title: row.collectionName, genre: row.primaryGenreName || '',
            year: row.releaseDate?.slice(0, 4) || '',
            coverUrl: row.artworkUrl100?.replace('100x100bb', '600x600bb') || '',
        });
    }
    // Preserve the catalog's spelling suggestions after exact and prefix matches.
    const score = (choice: Match) => {
        const a = normalizeName(choice.artist), t = normalizeName(choice.title);
        return Number(a === normalizeName(artist)) * 2 + Number(t === normalizeName(title)) * 3
            + Number(t.startsWith(normalizeName(title)));
    };
    return choices.sort((a, b) => score(b) - score(a)).slice(0, 4);
}

export default function AlbumSuggestions({ artist, title, onPick }: {
    artist: string; title: string; onPick: (choice: Match) => void;
}) {
    const [choices, setChoices] = useState<Match[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [dismissed, setDismissed] = useState(false);
    useEffect(() => {
        if (dismissed) return;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            const params = new URLSearchParams({
                term: [artist, title].join(' ').trim(), entity: 'album', limit: '25',
            });
            const timeout = setTimeout(() => controller.abort(), 5000);
            try {
                const res = await fetch('https://itunes.apple.com/search?' + params, { signal: controller.signal });
                if (!res.ok) throw new Error('Search unavailable');
                const data = await res.json();
                setChoices(matches(data.results, artist, title));
            } catch {
                setFailed(true);
            } finally {
                clearTimeout(timeout);
            }
        }, 550);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [artist, title, dismissed]);

    if (dismissed) return null;
    if (!choices?.length) return (
        <p role="status" className="text-xs text-[#754726]">
            {failed ? 'Suggestions unavailable. You can still save manually.'
                : choices ? 'No matches found. You can still save manually.' : 'Searching for albums…'}
        </p>
    );
    return (
        <section aria-label="Album suggestions" className="rounded-lg border border-[#d4c5a9] bg-white/60 overflow-hidden">
            <div className="flex items-center justify-between px-3 text-xs font-bold text-[#5e3f28]">
                <span role="status">Suggested albums</span>
                <button type="button" className="py-3 underline" onClick={() => setDismissed(true)}>Keep my entry</button>
            </div>
            {choices.map(choice => (
                <button type="button" key={albumKey(choice.artist, choice.title)} onClick={() => onPick(choice)}
                    className="flex items-center text-left w-full px-3 py-2 gap-3 border-t border-[#d4c5a9] hover:bg-[#eee3ca] focus-visible:bg-[#eee3ca] text-[#3e2b1c]">
                    {choice.coverUrl && <img alt="" className="size-10 rounded" referrerPolicy="no-referrer"
                        src={choice.coverUrl.replace('600x600bb', '100x100bb')} />}
                    <span className="min-w-0">
                        <span className="block text-sm font-bold truncate">{choice.title}</span>
                        <span className="block text-xs truncate">{choice.artist}{choice.year && ' · ' + choice.year}</span>
                    </span>
                </button>
            ))}
        </section>
    );
}
