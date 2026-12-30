import { BrowserWindow, screen, type IpcMainInvokeEvent } from 'electron'
import { NOTCH_ISLAND_PATH, type CoworkerDockState, type NotchIslandNotch, type NotchIslandView } from '@rerun/contracts'
import { IPC_EVENTS } from '../shared/ipc-channels'
import { clamp01 } from './coworker-dock-placement'
import { coworkerDockState, onCoworkerDockState, toMainWindow } from './coworker-dock'
import { createPageWatch, loadedOwnPage } from './floating-page'
import { currentServer, getMainWindow, openExternal, PRELOAD_PATH } from './main-window'
import { keepOutOfMissionControl } from './mission-control'
import { islandBounds, islandDisplay, notchesOf, storedNotchIsland, type NotchIslandSettings } from './notch-island-placement'
import { borrowFrontOnPress, handFrontBack, setPanelFocusable } from './panel-focus'
import { onQuickAskShortcutChange, quickAskShortcut, toggleQuickAsk } from './quick-ask'
import { helperAvailable, ScreenHelper } from './remote-computer/screen/helper'
import { partitionFor } from './server'
import { readSettings, updateSettings } from './settings'
import { decideNavigation, isPageOf } from './url-policy'

// Rerun's island at the top of a Mac's screen, fused to the notch: a transparent window over the
// menu bar, centred on the notch. The page draws the island; outside its shape, clicks go through to
// the menu bar and the apps under it. It shows what the main window publishes for the dock, so it
// follows the same workspace, and its clicks reach the main window through the dock's events.

let islandWindow: BrowserWindow | null = null
let notches = new Map<number, NotchIslandNotch | null>()
let notch: NotchIslandNotch | null = null
let interactive = false
let pageWantsInput = false
let started = false
// The island's own page asked for its view: a page the server sent instead (a 404 on a server that
// predates the island, a sign-in, the offline page) never does, and is never spread over the menu bar.
let pageReady = false
// Screen control hangs its own banner from the notch while a coworker drives a window.
let held = false

function settings(): NotchIslandSettings {
    return storedNotchIsland(readSettings().notchIsland)
}

function liveWindow(): BrowserWindow | null {
    return islandWindow && !islandWindow.isDestroyed() ? islandWindow : null
}

function view(): NotchIslandView {
    const { sounds, x } = settings()
    return { state: coworkerDockState(), notch, sounds, quickAskShortcut: quickAskShortcut('text'), ...(notch ? {} : { x }) }
}

function sendView(): void {
    liveWindow()?.webContents.send(IPC_EVENTS.notchIslandView, view())
}

function place(window: BrowserWindow): void {
    const placed = islandDisplay(screen.getAllDisplays(), screen.getPrimaryDisplay(), notches)
    notch = placed.notch
    window.setBounds(islandBounds(placed.display.bounds, placed.notch))
}

// Electron cannot tell a notch from a plain top edge: the native helper reads it, once per change of
// screens, then leaves. Without the helper (a build from the sources that skipped it), no screen has one.
async function measureNotches(): Promise<void> {
    if (!helperAvailable()) return
    const helper = new ScreenHelper({})
    try {
        notches = notchesOf(await helper.screens())
    } catch (err) {
        console.warn('[notch-island] could not read the screens', err)
    } finally {
        helper.stop()
    }
}

async function replace(): Promise<void> {
    await measureNotches()
    const window = liveWindow()
    if (!window) return
    place(window)
    sendView()
}

function setInteractive(next: boolean): void {
    const window = liveWindow()
    if (!window || next === interactive) return
    interactive = next
    if (next) return window.setIgnoreMouseEvents(false)
    window.setIgnoreMouseEvents(true, { forward: true })
    handFrontBack()
}

const watchPage = createPageWatch({
    path: NOTCH_ISLAND_PATH,
    release: () => setInteractive(false),
    resume: () => setInteractive(pageWantsInput),
    show: showIsland,
})

function createIslandWindow(origin: string): BrowserWindow {
    const window = new BrowserWindow({
        show: false,
        frame: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        // Focusable only while the pointer is over a request, for its shortcut keys (`setFocusable`).
        focusable: false,
        type: 'panel',
        skipTaskbar: true,
        alwaysOnTop: true,
        transparent: true,
        hasShadow: false,
        backgroundColor: '#00000000',
        // A frameless window is left where it is put: over the menu bar, instead of pushed under it.
        enableLargerThanScreen: true,
        webPreferences: { preload: PRELOAD_PATH, partition: partitionFor(origin), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    })
    // Above the menu bar, which the island grows over.
    window.setAlwaysOnTop(true, 'status')
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    keepOutOfMissionControl(window)
    borrowFrontOnPress(window)
    window.setIgnoreMouseEvents(true, { forward: true })
    interactive = false
    pageWantsInput = false
    pageReady = false
    place(window)
    const contents = window.webContents
    contents.setZoomMode('isolated')
    watchPage(window, origin)
    // Whatever the window loads stays out of sight until it proves to be the island's page by asking
    // for its view: a sign-in or an error page is never spread over the menu bar.
    contents.on('did-navigate', (_event, url, status) => {
        if (islandWindow !== window) return
        pageWantsInput = false
        setInteractive(false)
        if (loadedOwnPage(url, status, origin, NOTCH_ISLAND_PATH)) return
        pageReady = false
        window.hide()
    })
    contents.on('will-navigate', (event, url) => {
        // The page reloads itself onto a new deploy.
        if (isPageOf(url, origin, NOTCH_ISLAND_PATH)) return
        event.preventDefault()
        if (decideNavigation(url, origin) === 'external') void openExternal(url)
    })
    contents.setWindowOpenHandler(({ url }) => {
        void openExternal(url)
        return { action: 'deny' }
    })
    window.on('closed', () => {
        if (islandWindow === window) islandWindow = null
    })
    void window.loadURL(new URL(NOTCH_ISLAND_PATH, origin).toString())
    return window
}

function showIsland(): void {
    const origin = currentServer()
    if (held || !origin || !coworkerDockState() || !settings().enabled) return
    const window = liveWindow() ?? (islandWindow = createIslandWindow(origin))
    // Never takes the focus from the app the person works in.
    if (pageReady && !window.isVisible()) window.showInactive()
}

function follow(state: CoworkerDockState): void {
    if (!state) {
        liveWindow()?.hide()
        return sendView()
    }
    showIsland()
    sendView()
}

// Started once the app is ready, on a Mac only: from then on it follows the dock's publications.
export function startNotchIsland(): void {
    if (started || process.platform !== 'darwin') return
    started = true
    onCoworkerDockState(follow)
    onQuickAskShortcutChange(sendView)
    const changed = () => void replace()
    screen.on('display-added', changed)
    screen.on('display-removed', changed)
    screen.on('display-metrics-changed', changed)
    void replace()
}

// The camera notch of a screen, as measured when the screens last changed.
export function notchOf(displayId: number): NotchIslandNotch | null {
    return notches.get(displayId) ?? null
}

export function holdNotchIsland(hold: boolean): void {
    if (!started || hold === held) return
    held = hold
    if (hold) liveWindow()?.hide()
    else showIsland()
}

export function resetNotchIsland(): void {
    liveWindow()?.destroy()
    islandWindow = null
}

// The Desktop tab of the settings and the menu of the menu bar icon land here.
export function setNotchIsland(patch: Partial<NotchIslandSettings>): void {
    const next = { ...settings(), ...patch }
    updateSettings({ notchIsland: next })
    if (!next.enabled) return resetNotchIsland()
    showIsland()
    sendView()
}

export function notchIslandSettings(): NotchIslandSettings {
    return settings()
}

function fromIsland(event: IpcMainInvokeEvent): BrowserWindow | null {
    const window = liveWindow()
    return window && event.sender === window.webContents ? window : null
}

function idOf(value: unknown, max: number): string | null {
    return typeof value === 'string' && value ? value.slice(0, max) : null
}

export const notchIslandHandlers = {
    get: (event: IpcMainInvokeEvent): NotchIslandView | null => {
        if (!fromIsland(event)) return null
        pageReady = true
        showIsland()
        return view()
    },
    setInteractive: (event: IpcMainInvokeEvent, wanted: unknown) => {
        if (!fromIsland(event)) return
        pageWantsInput = wanted === true
        setInteractive(pageWantsInput)
    },
    setFocusable: (event: IpcMainInvokeEvent, focusable: unknown) => {
        const window = fromIsland(event)
        if (window) setPanelFocusable(window, focusable === true)
    },
    open: (event: IpcMainInvokeEvent, agentId: unknown) => {
        const id = idOf(agentId, 100)
        if (fromIsland(event) && id) toMainWindow(IPC_EVENTS.coworkerDockOpen, id)
    },
    openNote: (event: IpcMainInvokeEvent, noteId: unknown) => {
        const id = idOf(noteId, 200)
        if (fromIsland(event) && id) toMainWindow(IPC_EVENTS.coworkerDockOpenNote, id)
    },
    openChat: (event: IpcMainInvokeEvent, agentId: unknown, sessionId: unknown) => {
        const agent = idOf(agentId, 100)
        const session = idOf(sessionId, 100)
        if (fromIsland(event) && agent && session) toMainWindow(IPC_EVENTS.coworkerDockOpenChat, { agentId: agent, sessionId: session })
    },
    // The main window stays where it is: only its inbox changes.
    markRead: (event: IpcMainInvokeEvent, noteId: unknown) => {
        const id = idOf(noteId, 200)
        if (fromIsland(event) && id) getMainWindow()?.webContents.send(IPC_EVENTS.coworkerDockMarkRead, id)
    },
    ask: (event: IpcMainInvokeEvent) => {
        if (fromIsland(event)) toggleQuickAsk()
    },
    move: (event: IpcMainInvokeEvent, x: unknown) => {
        const at = Number(x)
        if (!fromIsland(event) || notch || !Number.isFinite(at)) return
        updateSettings({ notchIsland: { ...settings(), x: clamp01(at) } })
        sendView()
    },
}
