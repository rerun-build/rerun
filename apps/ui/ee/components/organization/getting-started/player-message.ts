import { isRecord } from '@rerun/contracts'

export const YOUTUBE_ORIGIN = 'https://www.youtube-nocookie.com'

const PLAYING = 1

const NOTHING = { playing: false, percent: 0 }

// What the player of YouTube tells the page that listens to it: whether it plays, and how far it is.
export function readPlayerMessage(data: unknown): { playing: boolean; percent: number } {
    if (typeof data !== 'string') return NOTHING
    let message: unknown
    try {
        message = JSON.parse(data)
    } catch {
        return NOTHING
    }
    const info = isRecord(message) && isRecord(message.info) ? message.info : null
    if (!info) return NOTHING
    const progress = isRecord(info.progressState) ? info.progressState : info
    const at = Number(progress.current ?? progress.currentTime)
    const length = Number(progress.duration ?? info.duration)
    return { playing: info.playerState === PLAYING, percent: at > 0 && length > 0 ? Math.min((at / length) * 100, 100) : 0 }
}
