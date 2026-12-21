const ENGINE_SLUG_MAX = 64

// Lowercase, without accents, compatibility characters spelled plainly (`ﬁ` is `fi`, `²` is `2`): two
// texts compared through it match whatever their case and accents. The combining accents, plus the vowel
// signs of Hebrew and Arabic as `\p{Diacritic}` dropped them, rather than `\p{M}`, which would also drop
// the vowel signs of Indic scripts. Ranges rather than a property escape: the mobile app runs on Hermes.
const FOLDED_MARKS = /[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8\u06ea-\u06ed]/g

export function foldText(text: string): string {
    return text.normalize('NFKD').replace(FOLDED_MARKS, '').toLowerCase()
}

export function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function slugify(input: string, options: { maxLength?: number } = {}): string {
    const slug = foldText(input)
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    return options.maxLength === undefined ? slug : slug.slice(0, options.maxLength).replace(/-+$/, '')
}

// The folder the engine files a skill, a schedule or a trigger under, and the slug the hub predicts
// for it. Not built on `slugify`: the engine has always lower-cased before decomposing, which drops
// the capitals a symbol decomposes into (`™`, `№`, `℃`) where `slugify` keeps them as letters, and it
// cuts without trimming the dash the cut may leave. Folders already on disk were named so.
export function engineSlug(name: string): string {
    return name
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, ENGINE_SLUG_MAX)
}
