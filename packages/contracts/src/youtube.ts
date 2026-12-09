const YOUTUBE_ID = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/

export function youtubeVideoId(url: string): string | null {
    return url.match(YOUTUBE_ID)?.[1] ?? null
}

export function youtubeEmbedUrl(url: string, { autoplay = false }: { autoplay?: boolean } = {}): string | null {
    const id = youtubeVideoId(url)
    if (!id) return null
    return `https://www.youtube-nocookie.com/embed/${id}?rel=0${autoplay ? '&autoplay=1' : ''}`
}

// `maxresdefault` is sharper but missing on some uploads; `mqdefault` exists for every video and is
// drawn in 16:9 without letterbox bars, so it is the fallback.
export function youtubeThumbnailUrls(url: string): { sharp: string; fallback: string } | null {
    const id = youtubeVideoId(url)
    return id ? { sharp: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, fallback: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } : null
}
