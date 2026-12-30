import type { BrowserWindow } from 'electron'
import { isPageOf } from './url-policy'

// The dock and the island are transparent windows, and only their page knows when they may stop taking
// the clicks. A page that crashed or froze never says so, and its window would keep the clicks of the
// apps under it until Rerun quits.

const REVIVE_EVERY_MS = 60_000
const LOAD_REPLACED = -3

type FloatingPage = {
    path: string
    // Lets the clicks through, whatever the page asked for.
    release: () => void
    // Back to what the page asked for.
    resume: () => void
    // Opens the window again, if it still has something to show.
    show: () => void
}

// One per kind of window: it remembers when it last brought the page back, so that a page that crashes
// each time it opens does not loop, and tries a page that did not load again once a minute. A dropped
// window also comes back with the next publication, which a quiet workspace may not send for hours.
export function createPageWatch({ path, release, resume, show }: FloatingPage, now: () => number = Date.now): (window: BrowserWindow, origin: string) => void {
    let revivedAt = -Infinity
    let retry: ReturnType<typeof setTimeout> | null = null
    const retryLater = () => {
        retry ??= setTimeout(() => {
            retry = null
            show()
        }, REVIVE_EVERY_MS)
    }
    return (window, origin) => {
        // Electron crashes on a window destroyed inside an event of its own page.
        const drop = (then?: () => void) =>
            setImmediate(() => {
                if (window.isDestroyed()) return
                window.destroy()
                then?.()
            })
        const contents = window.webContents
        contents.on('render-process-gone', (_event, details) => {
            if (details.reason === 'clean-exit') return
            release()
            drop(() => {
                if (now() - revivedAt < REVIVE_EVERY_MS) return
                revivedAt = now()
                show()
            })
        })
        contents.on('unresponsive', release)
        contents.on('responsive', resume)
        contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
            if (isMainFrame && code !== LOAD_REPLACED) drop(retryLater)
        })
        // A sign-in the server sent instead of the page would stay there: nothing in it asks to come back.
        contents.on('did-navigate', (_event, url, status) => {
            if (status >= 500) drop(retryLater)
            else if (!isPageOf(url, origin, path)) drop()
        })
    }
}

// Whether what a window just loaded is its own page. One that reloads itself stays where it is: macOS
// takes the pointer out of a window it hides, and a page that has not started yet never acknowledges
// it, then stays deaf to the mouse (see `keepOutOfMissionControl`).
export function loadedOwnPage(url: string, status: number, origin: string, path: string): boolean {
    return status < 400 && isPageOf(url, origin, path)
}
