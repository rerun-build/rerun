import { app, BrowserWindow } from 'electron'
import { helperAvailable, ScreenHelper } from './remote-computer/screen/helper'

// Whether the person works in a window of Rerun: a panel that takes the keys leaves this as it was.
let workingInRerun = false

// A press on a panel makes Rerun the active app on macOS, though no window of it comes forward: the next
// click in the app the person works in would only bring that app back, and do nothing there. Only
// another process can hand the front back, and it is started at the press, to be ready in time.
type Borrowed = { helper: ScreenHelper; pid: Promise<number | undefined> }
let borrowed: Borrowed | null = null
const panels = new Set<BrowserWindow>()

function borrowFront(): void {
    if (workingInRerun || borrowed || !helperAvailable()) return
    const helper = new ScreenHelper({})
    const pid = helper.windows().then(
        ([front]) => front?.pid,
        (err: unknown) => void console.warn('[panel-focus] the app in front is unknown', err)
    )
    borrowed = { helper, pid }
}

function keepFront(): void {
    borrowed?.helper.stop()
    borrowed = null
}

// A window the person asked for, from a panel or not: the front stays with it. One opened from a panel
// comes forward without `browser-window-focus`, so whoever opens it says so.
export function windowCameForward(window: BrowserWindow): void {
    if (!window.isAlwaysOnTop()) workingInRerun = true
    keepFront()
}

app.on('browser-window-focus', (_event, window) => {
    if (!window.isAlwaysOnTop()) windowCameForward(window)
})
app.on('did-resign-active', () => {
    workingInRerun = false
    keepFront()
})

// The press itself is what tells: macOS activates the app for it without `did-become-active`.
export function borrowFrontOnPress(panel: BrowserWindow): void {
    if (process.platform !== 'darwin') return
    panels.add(panel)
    panel.once('closed', () => panels.delete(panel))
    panel.webContents.on('before-mouse-event', (_event, mouse) => {
        if (mouse.type === 'mouseDown') borrowFront()
    })
}

// Called once the pointer leaves a panel, or once its card closes. An open card keeps the keys: its
// panel is the only one that may take them, whatever Electron says of the focus.
export function handFrontBack(): void {
    if (!borrowed || [...panels].some((panel) => panel.isFocusable())) return
    const { helper, pid } = borrowed
    borrowed = null
    void pid
        .then((front) => (front && !workingInRerun ? helper.request('activate', { pid: front }) : undefined))
        .catch((err: unknown) => console.warn('[panel-focus] the front was not handed back', err))
        .finally(() => helper.stop())
}

// macOS hands the keys a panel gives up to the next window of Rerun, and puts that window in front of
// the app the person works in, whose clicks it then takes. With no window able to take them, none moves.
function giveKeysBack(panel: BrowserWindow): void {
    const kept = process.platform === 'darwin' && !workingInRerun ? BrowserWindow.getAllWindows().filter((window) => window !== panel && window.isFocusable()) : []
    for (const window of kept) window.setFocusable(false)
    panel.blur()
    for (const window of kept) window.setFocusable(true)
}

// A floating panel takes the keys for its fields without bringing the app forward, then gives them back.
export function setPanelFocusable(window: BrowserWindow, focusable: boolean): void {
    if (focusable) {
        window.setFocusable(true)
        // On Windows, Electron puts a focusable window back in the taskbar.
        if (process.platform === 'win32') window.setSkipTaskbar(true)
        window.focus()
        window.webContents.focus()
        return
    }
    if (window.isFocused()) giveKeysBack(window)
    window.setFocusable(false)
    handFrontBack()
}
