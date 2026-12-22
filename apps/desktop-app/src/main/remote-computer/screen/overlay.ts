import { BrowserWindow, screen, type WebContents } from 'electron'
import type { NotchIslandNotch } from '@rerun/contracts'
import { IPC_EVENTS, type ScreenOverlayMessage, type ScreenOverlayView as OverlayView } from '../../../shared/ipc-channels'
import { batteryReducesMotion } from '../../battery-motion'
import { localPageUrl } from '../../local-pages'
import { PRELOAD_PATH } from '../../main-window'
import { holdNotchIsland, notchOf } from '../../notch-island'
import { prepareSession } from '../../session'
import { readSettings } from '../../settings'

// What the person sees on the computer while a coworker drives a window: a banner hanging from the top
// edge with Stop, grown out of the camera notch on a MacBook, and over the whole screen, letting every
// click through, the glowing edges, the outline of the chosen window, the coworker's named cursor and
// how to take the screen back. Both stay above everything and out of every capture.

const BANNER_WIDTH = 460
const BANNER_HEIGHT = 64
const OVERLAY_PARTITION = 'rerun-shell-overlay'

let stage: BrowserWindow | null = null
let banner: BrowserWindow | null = null
let current: OverlayView | null = null
let notch: NotchIslandNotch | null = null

function create(part: 'stage' | 'banner'): BrowserWindow {
    const window = new BrowserWindow({
        show: false,
        frame: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        focusable: false,
        ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
        skipTaskbar: true,
        alwaysOnTop: true,
        transparent: true,
        hasShadow: false,
        backgroundColor: '#00000000',
        // A frameless window is left where it is put: over the menu bar, instead of pushed under it.
        enableLargerThanScreen: true,
        webPreferences: { preload: PRELOAD_PATH, session: prepareSession(OVERLAY_PARTITION, null), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    })
    window.setAlwaysOnTop(true, 'screen-saver')
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    // Left out of screenshots and screen recordings, the coworker's captures included.
    window.setContentProtection(true)
    window.webContents.on('will-navigate', event => event.preventDefault())
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    void window.loadURL(localPageUrl('screen-overlay', { part }))
    return window
}

const live = (window: BrowserWindow | null): BrowserWindow | null => (window && !window.isDestroyed() ? window : null)

// The window's own point of view: where its top-left corner sits on the screen, for the page to draw in.
function originOf(part: 'stage' | 'banner'): { x: number; y: number } {
    const window = live(part === 'stage' ? stage : banner)
    if (!window) return { x: 0, y: 0 }
    const [x, y] = window.getPosition()
    return { x, y }
}

function messageFor(part: 'stage' | 'banner', view: OverlayView): ScreenOverlayMessage {
    return { ...view, origin: originOf(part), notch, reduceMotion: batteryReducesMotion() || readSettings().appReducesMotion === true }
}

function send(view: OverlayView | null): void {
    for (const [part, window] of [['stage', stage], ['banner', banner]] as const) {
        live(window)?.webContents.send(IPC_EVENTS.screenOverlay, view && messageFor(part, view))
    }
}

function place(view: OverlayView): void {
    const display = screen.getDisplayMatching({ x: Math.round(view.bounds.x), y: Math.round(view.bounds.y), width: Math.round(view.bounds.width), height: Math.round(view.bounds.height) })
    const area = display.bounds
    stage = live(stage) ?? create('stage')
    banner = live(banner) ?? create('banner')
    notch = process.platform === 'darwin' ? notchOf(display.id) : null
    stage.setBounds(area)
    const width = Math.min(BANNER_WIDTH, area.width - 24)
    banner.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: area.y, width, height: BANNER_HEIGHT + (notch?.height ?? 0) })
}

// The helper speaks in physical pixels on Windows, where Electron places windows in DIPs: at 150 % a
// window's outline would be drawn half as big again otherwise.
function inDips(view: OverlayView): OverlayView {
    if (process.platform !== 'win32') return view
    const bounds = screen.screenToDipRect(null, { x: Math.round(view.bounds.x), y: Math.round(view.bounds.y), width: Math.round(view.bounds.width), height: Math.round(view.bounds.height) })
    const cursor = view.cursor ? screen.screenToDipPoint({ x: Math.round(view.cursor.x), y: Math.round(view.cursor.y) }) : null
    return { ...view, bounds, cursor }
}

export function showOverlay(physical: OverlayView): void {
    const view = inDips(physical)
    current = view
    place(view)
    holdNotchIsland(true)
    send(view)
    for (const window of [stage, banner]) {
        const target = live(window)
        if (!target || target.isVisible()) continue
        target.showInactive()
        // Only once shown: on Windows, a window made click-through before it first shows is never left
        // out of captures.
        if (target === stage) target.setIgnoreMouseEvents(true)
    }
}

// What a page of the overlay draws once it is listening: the first session's view is sent while the
// page is still loading, before it can hear it.
export function overlayMessageFor(sender: WebContents): ScreenOverlayMessage | null {
    const part = sender === live(stage)?.webContents ? 'stage' : sender === live(banner)?.webContents ? 'banner' : null
    return part && current ? messageFor(part, current) : null
}

// The app's Reduce motion switch changed during a session.
export function refreshOverlay(): void {
    if (current) send(current)
}

// A media source id carries the window number on macOS and the HWND on Windows, as the helper names
// windows: `window:<number>:0`.
function helperIdsOf(window: BrowserWindow | null): string[] {
    const number = live(window)?.getMediaSourceId().split(':')[1]
    return number ? [number] : []
}

// The stage lets every click through, so it is never what a click lands on.
export function passThroughIds(): string[] {
    return helperIdsOf(stage)
}

// The banner takes clicks (its Stop): a click under it is refused, and the refusal names it.
export function bannerIds(): string[] {
    return helperIdsOf(banner)
}

// The page drops what it drew, so the next session comes in afresh instead of leaving this one's end.
export function hideOverlay(): void {
    current = null
    send(null)
    for (const window of [stage, banner]) live(window)?.hide()
    holdNotchIsland(false)
}
