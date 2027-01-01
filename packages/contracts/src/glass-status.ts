// The status tile of the web kit and of the mobile app (`GlassStatus`): its tones, sizes and glyphs. The
// app draws it bigger and filled, with pixels of its own.
export type GlassStatusTone = 'success' | 'brand' | 'info' | 'warning' | 'attention' | 'destructive' | 'neutral'
export type GlassStatusGlyph = 'check' | 'cross' | 'exclamation' | 'info' | 'question' | 'dots' | 'minus'
export type GlassStatusSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

export const GLASS_STATUS_PIXELS: Record<GlassStatusSize, number> = { xs: 12, sm: 16, md: 20, lg: 28, xl: 56 }

export const GLASS_STATUS_DEFAULT_GLYPH: Record<GlassStatusTone, GlassStatusGlyph> = {
    success: 'check',
    brand: 'check',
    info: 'info',
    warning: 'exclamation',
    attention: 'dots',
    destructive: 'cross',
    neutral: 'minus',
}

// Drawn in a 16-unit box, stroke by stroke, so every glyph can draw itself. `length` is for
// react-native-svg, which has no `pathLength`: the mobile app draws a stroke with a dash that long.
export const GLASS_STATUS_GLYPHS: Record<GlassStatusGlyph, { strokes: { d: string; length: number }[]; dots: [number, number][] }> = {
    check: { strokes: [{ d: 'M3.6 8.4 6.6 11.3 12.4 4.9', length: 13 }], dots: [] },
    cross: {
        strokes: [
            { d: 'M5 5 11 11', length: 8.5 },
            { d: 'M11 5 5 11', length: 8.5 },
        ],
        dots: [],
    },
    exclamation: { strokes: [{ d: 'M8 3.8v5', length: 5 }], dots: [[8, 12]] },
    info: { strokes: [{ d: 'M8 7.4v4.6', length: 4.6 }], dots: [[8, 4.3]] },
    question: { strokes: [{ d: 'M5.9 6.1a2.1 2.1 0 1 1 3 1.9c-.6.3-.9.7-.9 1.3v.3', length: 12 }], dots: [[8, 12.1]] },
    dots: {
        strokes: [],
        dots: [
            [4.6, 8],
            [8, 8],
            [11.4, 8],
        ],
    },
    minus: { strokes: [{ d: 'M4.8 8h6.4', length: 6.4 }], dots: [] },
}

export function glassStatusStrokeWidth(pixels: number): number {
    return pixels <= 12 ? 2.6 : 2.4
}
