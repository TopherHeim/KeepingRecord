import {
    DataSet,
    RegExpMatcher,
    englishDataset,
    englishRecommendedTransformers,
    pattern,
} from 'obscenity';

// Used on the server (netlify/functions/save-review.mts and set-username.mts)
// as the real check, and in the browser to give an instant message.
// The word list comes from the `obscenity` package, which also sees through
// tricks like "n.i.g.g.e.r", "f u c k" and leetspeak.

// Reviews of music are allowed to swear a little — "this album is fucking
// great" is fine — so these words are taken out of the review block list.
// Slurs, sexual terms and the rest stay blocked. Usernames get no such pass.
const MILD_WORDS = new Set([
    'ass', 'arse', 'bastard', 'bollocks', 'dick', 'fuck', 'piss', 'sex', 'shit',
]);

// Real artists, bands, songs and genres that contain blocked words
const ALLOWED_NAMES = [
    'sex pistols',
    'pussy riot',
    'butthole surfers',
    'dick dale',
    'dickdale',
    'retarder',
    'anal cunt',
    'cum on feel the noize',
    'john lee hooker',
    'earl hooker',
    'van dyke parks',
    'ce ce peniston',
    'peniston',
    'cocksparrer',
    'cock rock',
    'tit for tat',
    'spastic plastic',
];

const buildMatcher = (allowMildWords: boolean) => {
    const dataset = new DataSet<{ originalWord: string }>()
        .addAll(englishDataset)
        // Slurs and abuse the package's list doesn't cover. Short ones need
        // word boundaries (|...|) so "raccoon" and "spice" stay fine.
        .addPhrase(p => p.setMetadata({ originalWord: 'coon' }).addPattern(pattern`|coon|`).addPattern(pattern`|coons|`))
        .addPhrase(p => p.setMetadata({ originalWord: 'gook' }).addPattern(pattern`|gook|`).addPattern(pattern`|gooks|`))
        .addPhrase(p => p.setMetadata({ originalWord: 'spic' }).addPattern(pattern`|spic|`).addPattern(pattern`|spics|`))
        .addPhrase(p => p.setMetadata({ originalWord: 'paki' }).addPattern(pattern`|paki|`).addPattern(pattern`|pakis|`))
        .addPhrase(p => p.setMetadata({ originalWord: 'kyke' }).addPattern(pattern`|kyke`))
        .addPhrase(p => p.setMetadata({ originalWord: 'beaner' }).addPattern(pattern`|beaner`))
        .addPhrase(p => p.setMetadata({ originalWord: 'wetback' }).addPattern(pattern`wetback`))
        .addPhrase(p => p.setMetadata({ originalWord: 'towelhead' }).addPattern(pattern`towelhead`))
        .addPhrase(p => p.setMetadata({ originalWord: 'raghead' }).addPattern(pattern`raghead`))
        .addPhrase(p => p.setMetadata({ originalWord: 'zipperhead' }).addPattern(pattern`zipperhead`))
        .addPhrase(p => p.setMetadata({ originalWord: 'jigaboo' }).addPattern(pattern`jigaboo`))
        .addPhrase(p => p.setMetadata({ originalWord: 'porchmonkey' }).addPattern(pattern`porchmonkey`))
        .addPhrase(p => p.setMetadata({ originalWord: 'mongoloid' }).addPattern(pattern`mongoloid`))
        .addPhrase(p => p.setMetadata({ originalWord: 'shemale' }).addPattern(pattern`shemale`))
        .addPhrase(p => p.setMetadata({ originalWord: 'kys' }).addPattern(pattern`|kys|`))
        .addPhrase(p => p.setMetadata({ originalWord: 'kill yourself' }).addPattern(pattern`|kill yourself|`));

    if (allowMildWords) {
        dataset.removePhrasesIf(phrase => MILD_WORDS.has(phrase.metadata?.originalWord ?? ''));
    }
    for (const name of ALLOWED_NAMES) {
        dataset.addPhrase(phrase => phrase.setMetadata({ originalWord: name }).addWhitelistedTerm(name));
    }

    return new RegExpMatcher({ ...dataset.build(), ...englishRecommendedTransformers });
};

const reviewMatcher = buildMatcher(true);
const usernameMatcher = buildMatcher(false);

// The matcher doesn't see through spacing, so "c u n t" or "n.i.g.g.e.r"
// would slip by. Join runs of single letters back into one word.
const joinSpacedLetters = (text: string): string =>
    text.replace(
        /(?<![\p{L}\p{N}])\p{L}(?:[\s.\-_*]+\p{L}(?![\p{L}\p{N}])){2,}/gu,
        run => run.replace(/[\s.\-_*]+/g, ''),
    );

// True when a review has language we don't allow in public
export const hasBlockedLanguage = (text: string): boolean =>
    reviewMatcher.hasMatch(text) || reviewMatcher.hasMatch(joinSpacedLetters(text));

// Usernames are letters, digits and _ with no spaces, so words are run
// together by "_" and trailing numbers ("name_99", "name99"). Check the name
// as typed, with separators as spaces, and with the numbers taken out.
export const hasBlockedUsername = (name: string): boolean => {
    const spaced = name.replace(/[_-]+/g, ' ');
    const withoutNumbers = spaced.replace(/\d+/g, ' ');
    return [name, spaced, withoutNumbers].some(
        variant => usernameMatcher.hasMatch(variant) || usernameMatcher.hasMatch(joinSpacedLetters(variant)),
    );
};
