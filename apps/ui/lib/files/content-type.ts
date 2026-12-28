// The engine's own mime table only covers a handful of extensions and answers
// application/octet-stream for the rest, which browsers refuse to play. These are the media
// types the UI actually streams back through /api/files/raw, so the proxy can restore them.
const MEDIA_CONTENT_TYPES: Record<string, string> = {
    webm: 'audio/webm',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    m4a: 'audio/mp4',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    flac: 'audio/flac',
}

export function mediaContentType(path: string): string | null {
    const ext = path.includes('.') ? path.split('.').pop()!.toLowerCase() : ''
    return MEDIA_CONTENT_TYPES[ext] ?? null
}

// What a browser renders without a script engine: these, and only these, come back inline from a
// file route on the app's own origin. The type is ours, never the upstream's: the engine labels
// `report.html` text/html, and a page a coworker wrote, rendered on app.rerun.build, would run with
// the session's cookies in reach.
const INLINE_CONTENT_TYPES: Record<string, string> = {
    ...MEDIA_CONTENT_TYPES,
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    bmp: 'image/bmp',
    ico: 'image/x-icon',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    m4v: 'video/x-m4v',
    pdf: 'application/pdf',
}

const INLINE_SAFE_PREFIXES = ['image/', 'audio/', 'video/']
const INLINE_UNSAFE_IMAGES = new Set(['image/svg+xml'])

const MEDIA_TYPE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/

// A browser reading `image/png, text/html` keeps the last type it can parse, so only a single
// well-formed type counts as a type at all.
function bareMediaType(contentType: string): string | null {
    const bare = contentType.split(';')[0]!.trim().toLowerCase()
    return MEDIA_TYPE.test(bare) ? bare : null
}

export function isInlineSafeContentType(contentType: string): boolean {
    const bare = bareMediaType(contentType)
    if (!bare) return false
    if (bare === 'application/pdf') return true
    return INLINE_SAFE_PREFIXES.some(prefix => bare.startsWith(prefix)) && !INLINE_UNSAFE_IMAGES.has(bare)
}

export function fileResponseHeaders(contentType: string, name: string): Record<string, string> {
    const inlineType = isInlineSafeContentType(contentType) ? bareMediaType(contentType) : null
    const inline = inlineType !== null
    const filename = `filename*=UTF-8''${encodeURIComponent(name)}`
    return {
        'Content-Type': inlineType ?? 'application/octet-stream',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; ${filename}`,
        'X-Content-Type-Options': 'nosniff',
        // Belt and braces for a download: should anything still render it as a document, no script runs.
        ...(inline ? {} : { 'Content-Security-Policy': "default-src 'none'; sandbox" }),
    }
}

// A download the hub assembles (an export, a zip): always saved, under the type the hub chose.
export function attachmentHeaders(contentType: string, name: string): Record<string, string> {
    return { ...fileResponseHeaders('application/octet-stream', name), 'Content-Type': withUtf8Charset(contentType) }
}

// The headers a file streamed back from a Box or a bucket carries, decided by its extension alone.
// An svg keeps its type so `<img>` still shows it, but downloads instead of opening as a page.
export function rawFileHeaders(path: string): Record<string, string> {
    const ext = path.includes('.') ? path.split('.').pop()!.toLowerCase() : ''
    const name = path.split('/').pop() || 'file'
    const contentType = INLINE_CONTENT_TYPES[ext] ?? (ext === 'svg' ? 'image/svg+xml' : 'application/octet-stream')
    return { ...fileResponseHeaders(contentType, name), 'Content-Type': contentType }
}

// What a published site can hold. Served by our own route, so every type a browser needs to
// render the page has to be named here: a stylesheet answered as octet-stream is simply ignored.
const SITE_CONTENT_TYPES: Record<string, string> = {
    ...MEDIA_CONTENT_TYPES,
    html: 'text/html',
    htm: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    mjs: 'text/javascript',
    json: 'application/json',
    map: 'application/json',
    webmanifest: 'application/manifest+json',
    txt: 'text/plain',
    md: 'text/markdown',
    csv: 'text/csv',
    xml: 'application/xml',
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    ico: 'image/x-icon',
    woff: 'font/woff',
    woff2: 'font/woff2',
    ttf: 'font/ttf',
    otf: 'font/otf',
    wasm: 'application/wasm',
    pdf: 'application/pdf',
    mp4: 'video/mp4',
    webm: 'video/webm',
}

export function siteContentType(path: string): string {
    const ext = path.includes('.') ? path.split('.').pop()!.toLowerCase() : ''
    return withUtf8Charset(SITE_CONTENT_TYPES[ext] ?? 'application/octet-stream')
}

// Agents write UTF-8, but a text type that declares no charset makes the browser fall back to
// Windows-1252, and every accent comes out as "Ã©".
export function withUtf8Charset(contentType: string): string {
    if (!contentType.startsWith('text/') || /;\s*charset=/i.test(contentType)) return contentType
    return `${contentType}; charset=utf-8`
}
