// The tone a brand logo of the catalogue was classified with, kept in the `?tone=` of its URL: `dark`, a
// mark too dark for a dark surface; `light`, a white mark invisible on a light one.
export type BrandIconTone = 'color' | 'dark' | 'light'

const TONE_PARAM = 'tone'

// The icon of a catalogue entry is an image when it is a full URL (Storage, in Rerun Cloud) or a path the
// app serves itself (`/services/slack.png`, the seed of a self-hosted install). Anything else names a
// glyph. A protocol-relative `//host/x.png`, or `/\host/x.png` that a browser reads the same way, would load
// from another host, so it is no image.
const IMAGE_ICON = /^(https?:\/\/|\/(?![/\\]))/i

export function isBrandIconSrc(icon: string | null | undefined): icon is string {
    return !!icon && IMAGE_ICON.test(icon)
}

// Read off the query by hand: React Native's URL leaves `searchParams` empty, and the phone reads it too.
const TONE_IN_QUERY = new RegExp(`[?&]${TONE_PARAM}=(dark|light)(?:[&#]|$)`)

export function brandIconToneFromUrl(src: string): BrandIconTone {
    const tone = TONE_IN_QUERY.exec(src)?.[1]
    return tone === 'dark' || tone === 'light' ? tone : 'color'
}

export function withBrandIconTone(src: string, tone: BrandIconTone): string {
    try {
        const url = new URL(src)
        if (tone === 'color') url.searchParams.delete(TONE_PARAM)
        else url.searchParams.set(TONE_PARAM, tone)
        return url.toString()
    } catch {
        return src
    }
}
