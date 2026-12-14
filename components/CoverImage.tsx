import React, { useState } from 'react';

// Only Apple's sized artwork paths support resizing. Keep Discogs URLs intact.
export default function CoverImage({ url, title, priority = false }: {
    url: string; title: string; priority?: boolean;
}) {
    const [failed, setFailed] = useState('');
    const [useOriginal, setUseOriginal] = useState('');
    if (failed === url) return null;
    const resize = useOriginal !== url && /^https:\/\/[^/]+\.mzstatic\.com\//i.test(url)
        && /\/600x600bb\./.test(url);
    const small = url.replace('/600x600bb.', '/300x300bb.');
    return (
        <img
            src={url}
            srcSet={resize ? `${small} 300w, ${url} 600w` : undefined}
            sizes={resize ? '(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw' : undefined}
            alt={title}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => resize ? setUseOriginal(url) : setFailed(url)}
            className="absolute inset-0 w-full h-full object-cover"
        />
    );
}
