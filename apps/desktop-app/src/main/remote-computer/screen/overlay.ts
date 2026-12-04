import { BrowserWindow, screen } from 'electron'
import { IPC_EVENTS, type ScreenOverlayView as OverlayView } from '../../../shared/ipc-channels'
import { localPageUrl } from '../../local-pages'
import { PRELOAD_PATH } from '../../main-window'
import { prepareSession } from '../../session'

// What the person sees on the computer while a coworker drives a window: a banner at the top with Stop,
// and over the whole screen, letting every click through, the outline of the chosen window, the
// coworker's named cursor and how to take the screen back. Both stay above everything and out of
// every capture.

const BANNER_WIDTH = 460
const BANNER_HEIGHT = 64
const BANNER_TOP = 10
const OVERLAY_PARTITION = 'rerun-shell-overlay'

let stage: BrowserWindow | null = null
let banner: BrowserWindow | null = null
let current: OverlayView | null = null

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
        webPreferences: { preload: PRELOAD_PATH, session: prepareSession(OVERLAY_PARTITION, null), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    })
    window.setAlwaysOnTop(true, 'screen-saver')
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    // Left out of screenshots and screen recordings, the coworker's captures included.
    window.setContentProtection(true)
    if (part === 'stage') window.setIgnoreMouseEvents(true)
    window.webContents.on('will-navigate', event => event.preventDefault())
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('did-finish-load', () => {
        if (current && !window.isDestroyed()) window.webContents.send(IPC_EVENTS.screenOverlay, { ...current, origin: originOf(part) })
    })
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

function place(view: OverlayView): void {
    const display = screen.getDisplayMatching({ x: Math.round(view.bounds.x), y: Math.round(view.bounds.y), width: Math.round(view.bounds.width), height: Math.round(view.bounds.height) })
    const area = display.bounds
    stage = live(stage) ?? create('stage')
    banner = live(banner) ?? create('banner')
    stage.setBounds(area)
    const width = Math.min(BANNER_WIDTH, area.width - 24)
    banner.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: display.workArea.y + BANNER_TOP, width, height: BANNER_HEIGHT })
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
    for (const [part, window] of [['stage', stage], ['banner', banner]] as const) {
        const target = live(window)
        if (!target) continue
        target.webContents.send(IPC_EVENTS.screenOverlay, { ...view, origin: originOf(part) })
        if (!target.isVisible()) target.showInactive()
    }
}

// The stage lets every click through, so it is never what a click lands on. Its media source id carries
// its window number on macOS and its HWND on Windows, as the helper names windows: `window:<number>:0`.
export function passThroughIds(): string[] {
    const window = live(stage)
    const number = window?.getMediaSourceId().split(':')[1]
    return number ? [number] : []
}

export function hideOverlay(): void {
    current = null
    for (const window of [stage, banner]) live(window)?.hide()
}
