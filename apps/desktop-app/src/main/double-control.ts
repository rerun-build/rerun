import { createDoubleTapDetector, type DoubleTapKey } from '@rerun/contracts'

// Ctrl tapped twice, from any app, as a Quick ask shortcut. Electron's globalShortcut takes no
// modifier on its own, so the native helper of screen control watches Ctrl, in a process of its own
// that runs only while a shortcut is the double Ctrl. While a page of the app itself has the keyboard
// (a window of Rerun, not its in-app browser) the page answers it (it goes to the Chief of Staff's
// composer): the shell stays out.

type DoubleControlStart = 'ok' | 'unsupported' | 'permission'

type KeyHelper = { request(cmd: string, fields?: Record<string, unknown>): Promise<unknown>; stop(): void }

export type DoubleControlDeps = {
    // macOS, Windows and Linux in an X11 session, with the helper built.
    supported: () => boolean
    // False on a Mac without Accessibility. Never asks the system: the caller does, when a person
    // just picked the double Ctrl, not at every launch.
    permitted: () => boolean
    helper: (events: { onKey: (kind: DoubleTapKey) => void; onExit: () => void }) => KeyHelper
    appPageFocused: () => boolean
    now?: () => number
}

// A helper that keeps dying is let go after this many restarts in a row.
const MAX_RESTARTS = 3

export function createDoubleControl(deps: DoubleControlDeps) {
    let helper: KeyHelper | null = null
    let press: (() => void) | null = null
    let restarts = 0

    const begin = () => {
        const detect = createDoubleTapDetector({ now: deps.now })
        const created = deps.helper({
            onKey: kind => {
                restarts = 0
                if (detect(kind) && !deps.appPageFocused()) press?.()
            },
            onExit: () => {
                if (helper !== created) return
                helper = null
                if (press && restarts < MAX_RESTARTS) {
                    restarts++
                    begin()
                }
            },
        })
        helper = created
        created.request('keys', { on: true }).catch(error => console.warn('[double-control] the helper does not watch Ctrl:', error instanceof Error ? error.message : error))
    }

    return {
        start(onPress: () => void): DoubleControlStart {
            if (!deps.supported()) return 'unsupported'
            if (!deps.permitted()) return 'permission'
            press = onPress
            restarts = 0
            if (!helper) begin()
            return 'ok'
        },
        stop(): void {
            press = null
            const current = helper
            helper = null
            current?.stop()
        },
    }
}
