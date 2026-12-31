import { beforeEach, describe, expect, it, vi } from 'vitest'

const shell = await vi.hoisted(async () => {
    const { EventEmitter } = await import('node:events')
    const launch = { ready: false, window: null as object | null }
    const app = Object.assign(new EventEmitter(), {
        isPackaged: false,
        isReady: () => launch.ready,
        // Stays pending: a window seen here was opened by an event, not by the end of the launch.
        whenReady: () => new Promise(() => {}),
        requestSingleInstanceLock: () => true,
        getPath: () => '/app-data',
        getVersion: () => '0.0.0',
        setName: () => {},
        setPath: () => {},
        setAppUserModelId: () => {},
        setDesktopName: () => {},
    })
    return { app, launch }
})
const { createMainWindow, showMainWindow } = vi.hoisted(() => ({ createMainWindow: vi.fn(), showMainWindow: vi.fn() }))

vi.mock('electron', () => ({ app: shell.app, BrowserWindow: {}, globalShortcut: {}, session: {} }))
vi.mock('../src/main/main-window', () => ({ createMainWindow, showMainWindow, getMainWindow: () => shell.launch.window }))
vi.mock('../src/main/server', () => ({ serverOrigin: () => 'https://hub.test' }))
vi.mock('../src/main/local-pages', () => ({ registerLocalScheme: () => {} }))
vi.mock('../src/main/remote-computer/screen/helper', () => ({ waylandSession: () => false }))
for (const module of ['battery-motion', 'browser-sign-in', 'find-bar', 'in-app-browser', 'ipc-handlers', 'menu', 'messages', 'native', 'notch-island', 'quick-ask', 'remote-computer', 'server-check', 'updater']) vi.doMock(`../src/main/${module}`, () => ({}))

await import('../src/main/index')

describe('a click on the Dock', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        shell.launch.ready = true
        shell.launch.window = null
    })

    it('opens no window before the app is ready', () => {
        shell.launch.ready = false
        shell.app.emit('activate')
        expect(createMainWindow).not.toHaveBeenCalled()
    })

    it('opens one once the app is ready, even when its start did not finish', () => {
        shell.app.emit('activate')
        expect(createMainWindow).toHaveBeenCalledExactlyOnceWith('https://hub.test')
    })

    it('shows the window that is already there', () => {
        shell.launch.window = {}
        shell.app.emit('activate')
        expect(showMainWindow).toHaveBeenCalledOnce()
        expect(createMainWindow).not.toHaveBeenCalled()
    })
})
