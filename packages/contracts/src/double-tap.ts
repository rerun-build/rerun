// Tapping a modifier twice on its own, the way Ctrl Ctrl calls the Chief of Staff. The web app feeds
// it the page's keys, the desktop app the system's: `down` and `up` of that modifier, `other` for any
// other key, a click or the wheel. A tap is a press released quickly with nothing else pressed in between; two taps close
// together fire once, so Ctrl+C, a Ctrl held down or two slow taps fire nothing.

export type DoubleTapKey = 'down' | 'up' | 'other'

const DOUBLE_TAP_WINDOW_MS = 400

export function createDoubleTapDetector({ windowMs = DOUBLE_TAP_WINDOW_MS, now = () => Date.now() }: { windowMs?: number; now?: () => number } = {}): (key: DoubleTapKey) => boolean {
    let pressedAt: number | null = null
    let alone = false
    let lastTapAt: number | null = null

    return (key) => {
        const time = now()
        if (key === 'other') {
            alone = false
            lastTapAt = null
            return false
        }
        if (key === 'down') {
            // A modifier held down repeats its keydown: only the first one starts a tap. A press older
            // than the window lost its keyup (Ctrl+Tab away from the page): this one starts afresh.
            if (pressedAt !== null && time - pressedAt <= windowMs) return false
            pressedAt = time
            alone = true
            if (lastTapAt !== null && time - lastTapAt > windowMs) lastTapAt = null
            return false
        }
        if (pressedAt === null) return false
        const tapped = alone && time - pressedAt <= windowMs
        pressedAt = null
        alone = false
        if (!tapped) {
            lastTapAt = null
            return false
        }
        if (lastTapAt !== null && time - lastTapAt <= windowMs) {
            lastTapAt = null
            return true
        }
        lastTapAt = time
        return false
    }
}
