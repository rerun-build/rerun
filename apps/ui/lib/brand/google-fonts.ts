// Tried in turn: a family that has no 500 or 600 answers an error to the first, a family of a single
// weight to the second.
export const GOOGLE_WEIGHTS = [':wght@400;500;600;700', ':wght@400;700', ''] as const

export function googleFontsCssUrl(family: string, weights: string): string {
    return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}${weights}&display=swap`
}
