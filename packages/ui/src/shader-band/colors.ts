// Not in ShaderBand.tsx: a server file reads only references out of a 'use client' module, and a picture drawn
// without a browser needs the colours themselves.

// The brand's indigo, the same in both themes. In hex because a shader reads no CSS variable: the
// first colour is the back, the second the flat fill where there is no WebGL.
export const BRAND_BAND_COLORS = ['#24188f', '#4d34f7', '#a99dff', '#7a68ff']

// The same indigo, deeper and without its light tints: for a band that carries a form, where white
// fields and white text sit right on the grain.
export const DEEP_BAND_COLORS = ['#160d63', '#3220c8', '#4d34f7', '#2a1aa6']

// Codex's green, for a band about a ChatGPT plan.
export const CODEX_BAND_COLORS = ['#06624B', '#19B38D', '#9BE6CF', '#0B8566']
