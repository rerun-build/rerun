import { sleep } from '@rerun/contracts'
import { createVideoPlayer, type VideoPlayer, type VideoSource, type VideoThumbnail } from 'expo-video'

const READ_LIMIT_MS = 15_000
const MAX_CACHED = 40
const MAX_WIDTH = 240
const FIRST_FRAME_S = 0.1
const FRAME_ATTEMPTS = 10
const FRAME_RETRY_MS = 100

const posters = new Map<string, Promise<VideoThumbnail | null>>()
let last: Promise<unknown> = Promise.resolve()

// The first frame of a video, or null when the phone cannot read it. One video at a time: each needs a
// player of its own, which starts downloading as soon as it exists, and a thread may hold many.
export function loadVideoPoster(uri: string, headers?: Record<string, string>): Promise<VideoThumbnail | null> {
    const known = posters.get(uri)
    if (known) return known
    const reading = last
        .then(() => readPoster({ uri, headers }))
        .catch(() => null)
        .then(poster => {
            if (!poster && posters.get(uri) === reading) posters.delete(uri)
            return poster
        })
    last = reading
    posters.set(uri, reading)
    if (posters.size > MAX_CACHED) posters.delete(posters.keys().next().value!)
    return reading
}

async function readPoster(source: VideoSource): Promise<VideoThumbnail | null> {
    const player = createVideoPlayer(null)
    let timer: ReturnType<typeof setTimeout> | undefined
    const tooLong = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('video poster timed out')), READ_LIMIT_MS)
    })
    try {
        return await Promise.race([firstFrame(player, source), tooLong])
    } finally {
        clearTimeout(timer)
        player.release()
    }
}

// Never waits for `readyToPlay`: on iOS a player no view shows stays in `loading` for good. `replaceAsync` waits
// for the video itself, then hands it to the player a moment later: until then there is no frame to read.
async function firstFrame(player: VideoPlayer, source: VideoSource): Promise<VideoThumbnail | null> {
    await player.replaceAsync(source)
    for (let attempt = 0; attempt < FRAME_ATTEMPTS; attempt++) {
        const [poster] = await player.generateThumbnailsAsync(FIRST_FRAME_S, { maxWidth: MAX_WIDTH })
        if (poster) return poster
        await sleep(FRAME_RETRY_MS)
    }
    return null
}
