import type { DesktopSettings, DesktopWindowState } from '@rerun/contracts'
import { desktopShell } from './client'

export type PageAttention = 'focused' | 'visible' | 'hidden'

// Whether someone is looking at the app. In a browser that is the tab's visibility. In the desktop
// app the window keeps its timers when hidden (so its realtime channel stays up), which leaves
// `document.visibilityState` stuck on visible: the window's own state answers instead.
let windowState: DesktopWindowState | null = null
// Undefined until the shell answers, and for good on a shell that predates the setting.
let animatesUnfocused: boolean | undefined
const SETTINGS_CHANNEL = 'rerun-desktop-settings'
let settingsChannel: BroadcastChannel | null = null
let watching = false
const listeners = new Set<() => void>()

function notify(): void {
    for (const listener of [...listeners]) listener()
}

function watchWindow(): void {
    const shell = desktopShell('window')
    if (watching || !shell) return
    watching = true
    void shell.window.getState().then((state) => {
        if (!state) return
        windowState = state
        notify()
    })
    shell.window.onState((state) => {
        windowState = state
        notify()
    })
    const settingsShell = desktopShell('settings')
    if (!settingsShell) return
    void settingsShell.settings.get().then((settings) => followAnimatesUnfocused(settings.animateWhenUnfocused))
    if (typeof BroadcastChannel === 'undefined') return
    settingsChannel = new BroadcastChannel(SETTINGS_CHANNEL)
    settingsChannel.onmessage = (event: MessageEvent<Pick<DesktopSettings, 'animateWhenUnfocused'>>) => followAnimatesUnfocused(event.data.animateWhenUnfocused)
}

function followAnimatesUnfocused(next: boolean | undefined): void {
    if (next === animatesUnfocused) return
    animatesUnfocused = next
    notify()
}

// The desktop app's settings, as the shell answered a change made on this page: the page reads
// `animateWhenUnfocused`, and passes it on to the app's other windows, which share the session.
export function applyDesktopSettings(settings: DesktopSettings): void {
    const { animateWhenUnfocused } = settings
    followAnimatesUnfocused(animateWhenUnfocused)
    settingsChannel?.postMessage({ animateWhenUnfocused })
}

// `focused`: the person is in the app. `visible`: it is on screen behind another one. `hidden`: closed
// into the tray, minimized, or a background tab.
export function pageAttention(): PageAttention {
    if (typeof document === 'undefined') return 'hidden'
    watchWindow()
    if (windowState) {
        if (!windowState.visible) return 'hidden'
        return windowState.focused ? 'focused' : 'visible'
    }
    if (document.visibilityState !== 'visible') return 'hidden'
    return document.hasFocus() ? 'focused' : 'visible'
}

// Whether the page's animations run: in front of the person, or on screen behind another app when
// they asked the desktop app to keep animating there. Never while hidden.
export function pageAnimates(): boolean {
    const attention = pageAttention()
    return attention === 'focused' || (attention === 'visible' && animatesUnfocused === true)
}

// The same for the desktop app's dock and island. The shell tells them their window's state once, when they
// load, sometimes before it shows them, and never their focus: only the setting and their own document count.
// They pause only once the person turned the setting off, which an older shell has no switch for.
export function floatingPageAnimates(): boolean {
    watchWindow()
    return animatesUnfocused !== false || document.hasFocus()
}

// Called on every change of `pageAttention()` or `pageAnimates()`, for `useSyncExternalStore`.
export function subscribePageAttention(listener: () => void): () => void {
    watchWindow()
    if (listeners.size === 0) {
        document.addEventListener('visibilitychange', notify)
        window.addEventListener('focus', notify)
        window.addEventListener('blur', notify)
    }
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
        if (listeners.size > 0) return
        document.removeEventListener('visibilitychange', notify)
        window.removeEventListener('focus', notify)
        window.removeEventListener('blur', notify)
    }
}

// Called only when the page goes from hidden to shown or back, not when the focus moves to another
// app while it stays on screen: what a poll or a presence beacon cares about.
export function onPageShownOrHidden(listener: (shown: boolean) => void): () => void {
    let shown = pageAttention() !== 'hidden'
    return subscribePageAttention(() => {
        const now = pageAttention() !== 'hidden'
        if (now === shown) return
        shown = now
        listener(now)
    })
}
