// Loose text form for comparing names: lowercase, no accents or punctuation.
// Keeps non-Latin letters, so Japanese or Amharic titles don't collapse to ''.
export const normalizeName = (s: string): string => {
    const cleaned = s
        .toLowerCase()
        .replace(/&/g, ' and ')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .normalize('NFC')
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
        .trim();
    // Titles that are only symbols ("+", "( )") keep their raw form
    return cleaned || s.toLowerCase().trim();
};

// Identifies an album across everyone's shelves, so reviews are shared
export const albumKey = (artist: string, title: string): string =>
    `${normalizeName(artist)}|${normalizeName(title)}`;
