import { BrowserWindow, session as electronSession, WebContentsView, type WebContents } from 'electron'
import type { DesktopBrowserBounds, DesktopBrowserState } from '@rerun/contracts'
import { IPC_EVENTS } from '../shared/ipc-channels'
import { trackDownloads } from './downloads'
import { chromeUserAgent } from './identity'
import { currentServer, openExternal } from './main-window'
import { attachContextMenu } from './native'
import { decideBrowserPermission } from './permission-policy'
import { decideBrowserNavigation } from './url-policy'

// Rerun's own browser: a link the person keeps in Rerun opens in a dialog of the web app, and the
// shell lays the page itself over the box the dialog leaves for it (the web app cannot draw a third
// party site). One page at a time, in a session of its own: it never sees the app's cookies.

const PARTITION = 'persist:rerun-browser'

type Browser = {
    view: WebContentsView
    host: WebContents
    window: BrowserWindow
    shown: boolean
    title?: string
    favicon?: string
    detach: () => void
}

// The pages that host the browser: a page of an older web app never asked, its links keep going to
// the system's browser.
const hosts = new Set<number>()
let browser: Browser | null = null
let sessionReady = false

function browserSession(): Electron.Session {
    const session = electronSession.fromPartition(PARTITION)
    if (sessionReady) return session
    sessionReady = true
    session.setUserAgent(chromeUserAgent(session.getUserAgent()))
    trackDownloads(session)
    // A link that is a file: it downloads like any other, and the browser, with no page to show, goes.
    session.on('will-download', (_event, _item, contents) => {
        if (browser?.view.webContents === contents && contents.getURL() === '') closeBrowser({ notify: true })
    })
    session.setPermissionRequestHandler((_contents, permission, callback) => callback(decideBrowserPermission(permission)))
    session.setPermissionCheckHandler((_contents, permission) => decideBrowserPermission(permission))
    return session
}

export function hostsBrowser(contents: WebContents): boolean {
    return hosts.has(contents.id)
}

export function attachBrowserHost(host: WebContents): void {
    if (hosts.has(host.id)) return
    hosts.add(host.id)
    const id = host.id
    // A page that reloads or leaves the server hosts nothing until it asks again. Only a navigation
    // that commits counts: `did-start-navigation` also fires for one the shell then cancels (a mail
    // link, a site sent elsewhere), where the page stays as it was.
    const detach = () => {
        hosts.delete(id)
        host.off('did-navigate', detach)
        host.off('destroyed', detach)
        if (browser?.host === host) closeBrowser()
    }
    host.on('did-navigate', detach)
    host.on('destroyed', detach)
}

function stateOf(current: Browser): DesktopBrowserState {
    const contents = current.view.webContents
    return {
        open: true,
        url: contents.getURL(),
        title: current.title,
        favicon: current.favicon,
        loading: contents.isLoading(),
        canGoBack: contents.navigationHistory.canGoBack(),
        canGoForward: contents.navigationHistory.canGoForward(),
    }
}

function publish(current: Browser): void {
    if (browser !== current || current.host.isDestroyed() || current.view.webContents.isDestroyed()) return
    current.host.send(IPC_EVENTS.browserState, stateOf(current))
}

// The page heads back to Rerun: the app's window shows it, signed in.
function backToApp(current: Browser, url: string): void {
    closeBrowser({ notify: true })
    if (!current.host.isDestroyed()) void current.host.loadURL(url)
}

function follow(current: Browser, url: string): 'stay' | 'handled' {
    const decision = decideBrowserNavigation(url, currentServer())
    if (decision === 'stay') return 'stay'
    if (decision === 'app') backToApp(current, url)
    if (decision === 'system') void openExternal(url)
    return 'handled'
}

function createBrowser(host: WebContents, window: BrowserWindow, url: string): Browser {
    const view = new WebContentsView({ webPreferences: { session: browserSession(), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })
    view.setBackgroundColor('#ffffff')
    const current: Browser = { view, host, window, shown: false, detach: () => {} }
    const contents = view.webContents
    const update = () => publish(current)
    const away = (event: Electron.Event, target: string) => {
        if (follow(current, target) === 'handled') event.preventDefault()
    }
    contents.on('will-navigate', away)
    contents.on('will-redirect', away)
    contents.setWindowOpenHandler(({ url: opened }) => {
        if (follow(current, opened) === 'stay') void contents.loadURL(opened)
        return { action: 'deny' }
    })
    contents.on('did-start-loading', update)
    contents.on('did-stop-loading', update)
    contents.on('did-navigate', () => {
        current.title = undefined
        current.favicon = undefined
        update()
    })
    contents.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
        if (isMainFrame) update()
    })
    contents.on('page-title-updated', (_event, title) => {
        current.title = title
        update()
    })
    contents.on('page-favicon-updated', (_event, favicons) => {
        current.favicon = favicons.find((icon) => /^https?:/i.test(icon))
        update()
    })
    // The page has the keys, the dialog never sees Escape: the shell closes it.
    contents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown' || input.key !== 'Escape') return
        event.preventDefault()
        closeBrowser({ notify: true })
    })
    attachContextMenu(contents)
    const onWindowClosed = () => {
        if (browser === current) closeBrowser()
    }
    window.once('closed', onWindowClosed)
    current.detach = () => window.off('closed', onWindowClosed)
    void contents.loadURL(url)
    return current
}

// False when `from` hosts no browser: the link then opens in the system's browser.
export function showInAppBrowser(from: WebContents, url: string): boolean {
    if (browser && (browser.view.webContents === from || browser.host === from)) {
        const current = browser
        if (follow(current, url) !== 'stay') return true
        void current.view.webContents.loadURL(url)
        // A new link from the app: its window comes back to the front, unfolded if it was minimized.
        if (current.host === from) from.send(IPC_EVENTS.browserOpen, url)
        return true
    }
    if (!hosts.has(from.id)) return false
    const window = BrowserWindow.fromWebContents(from)
    if (!window) return false
    // From the menu, the window may be hidden or behind another one.
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    closeBrowser({ notify: true })
    browser = createBrowser(from, window, url)
    from.send(IPC_EVENTS.browserOpen, url)
    publish(browser)
    return true
}

function validBounds(value: unknown): DesktopBrowserBounds | null {
    if (!value || typeof value !== 'object') return null
    const { x, y, width, height } = value as Record<string, unknown>
    if (![x, y, width, height].every((n) => typeof n === 'number' && Number.isFinite(n))) return null
    if ((width as number) <= 0 || (height as number) <= 0) return null
    return { x: x as number, y: y as number, width: width as number, height: height as number }
}

// The box the dialog leaves for the page, in CSS pixels of the host: scaled by its zoom to the
// window's own pixels. Shown on the first box, hidden while the dialog has none.
export function setBrowserBounds(host: WebContents, value: unknown): void {
    const current = browser
    if (!current || current.host !== host || current.window.isDestroyed()) return
    const bounds = validBounds(value)
    if (!bounds) {
        current.view.setVisible(false)
        return
    }
    const zoom = host.getZoomFactor()
    current.view.setBounds({ x: Math.round(bounds.x * zoom), y: Math.round(bounds.y * zoom), width: Math.round(bounds.width * zoom), height: Math.round(bounds.height * zoom) })
    current.view.setVisible(true)
    if (current.shown) return
    current.shown = true
    current.window.contentView.addChildView(current.view)
    current.view.webContents.focus()
}

export function browserNavigate(host: WebContents, action: 'back' | 'forward' | 'reload'): void {
    if (!browser || browser.host !== host) return
    const contents = browser.view.webContents
    if (action === 'back' && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack()
    if (action === 'forward' && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward()
    if (action === 'reload') contents.reload()
}

export function openBrowserPageInSystem(host: WebContents): void {
    if (!browser || browser.host !== host) return
    const url = browser.view.webContents.getURL()
    closeBrowser()
    if (url) void openExternal(url)
}

export function closeBrowserFor(host: WebContents): void {
    if (browser?.host === host) closeBrowser()
}

// `notify`: the shell closed it on its own, the dialog has to follow.
function closeBrowser(options: { notify?: boolean } = {}): void {
    if (!browser) return
    const current = browser
    browser = null
    current.detach()
    if (!current.window.isDestroyed() && current.shown) current.window.contentView.removeChildView(current.view)
    if (!current.view.webContents.isDestroyed()) current.view.webContents.close()
    if (current.host.isDestroyed()) return
    if (options.notify) current.host.send(IPC_EVENTS.browserState, { open: false, url: '', loading: false, canGoBack: false, canGoForward: false } satisfies DesktopBrowserState)
    if (current.shown) current.host.focus()
}
