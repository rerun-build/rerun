import type { IpcMainInvokeEvent } from 'electron'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { COWORKER_DOCK_PATH, NOTCH_ISLAND_PATH } from '@rerun/contracts'

const shell = await vi.hoisted(async () => {
    const { EventEmitter } = await import('node:events')
    const ignored = () => {}
    class FakeContents extends EventEmitter {
        setZoomMode = ignored
        send = ignored
        setWindowOpenHandler = ignored
        isLoading = () => true
        sendInputEvent = vi.fn()
    }
    const created = new Map<string, FakeWindow>()
    class FakeWindow extends EventEmitter {
        webContents = new FakeContents()
        setAlwaysOnTop = ignored
        setVisibleOnAllWorkspaces = ignored
        setIgnoreMouseEvents = ignored
        setBounds = ignored
        isDestroyed = () => false
        isVisible = () => false
        setHiddenInMissionControl = vi.fn()
        loadURL(url: string) {
            created.set(new URL(url).pathname, this)
            return Promise.resolve()
        }
    }
    return { mainContents: new FakeContents(), created, FakeWindow }
})

vi.mock('electron', () => {
    const display = { id: 1, bounds: { x: 0, y: 0, width: 1512, height: 982 }, workArea: { x: 0, y: 38, width: 1512, height: 944 } }
    return { app: { on: () => {} }, BrowserWindow: shell.FakeWindow, Menu: {}, screen: { getAllDisplays: () => [display], getPrimaryDisplay: () => display, on: () => {} } }
})
vi.mock('../src/main/main-window', () => ({ PRELOAD_PATH: '/preload.cjs', currentServer: () => 'https://hub.test', getMainWindow: () => ({ webContents: shell.mainContents }), openExternal: vi.fn(), showMainWindow: vi.fn() }))
vi.mock('../src/main/settings', () => ({ readSettings: () => ({}), updateSettings: vi.fn() }))
vi.mock('../src/main/server', () => ({ partitionFor: () => 'persist:test' }))
vi.mock('../src/main/messages', () => ({ t: (key: string) => key }))
vi.mock('../src/main/quick-ask', () => ({ onQuickAskShortcutChange: vi.fn(), quickAskShortcut: () => null, toggleQuickAsk: vi.fn() }))
vi.mock('../src/main/remote-computer/screen/helper', () => ({ helperAvailable: () => false, ScreenHelper: class {} }))

const { coworkerDockHandlers } = await import('../src/main/coworker-dock')
const { startNotchIsland } = await import('../src/main/notch-island')

// Which windows Mission Control lays out, and what a hidden page does with an event, are macOS's and
// Chromium's own doing: this holds what the app asks of them.
describe.each([NOTCH_ISLAND_PATH, COWORKER_DOCK_PATH])('%s while Mission Control is open', (path) => {
    const platform = process.platform

    beforeAll(() => {
        Object.defineProperty(process, 'platform', { value: 'darwin' })
        startNotchIsland()
        coworkerDockHandlers.publish({ sender: shell.mainContents } as unknown as IpcMainInvokeEvent, { coworkers: [{ id: 'closer', name: 'Closer', mood: 'idle', pending: 0 }] })
    })
    afterAll(() => {
        Object.defineProperty(process, 'platform', { value: platform })
    })
    beforeEach(() => {
        window().emit('show')
        window().webContents.sendInputEvent.mockClear()
    })

    const window = () => shell.created.get(path)!
    const mouse = (type: string) => {
        const event = { preventDefault: vi.fn() }
        window().webContents.emit('before-mouse-event', event, { type })
        return event.preventDefault
    }

    it('is left out of it', () => {
        expect(window().setHiddenInMissionControl).toHaveBeenCalledWith(true)
    })

    it('holds the mouse back while away, and hears the pointer left once back', () => {
        expect(mouse('mouseMove')).not.toHaveBeenCalled()
        window().emit('hide')
        expect(mouse('mouseLeave')).toHaveBeenCalled()
        expect(window().webContents.sendInputEvent).not.toHaveBeenCalled()
        window().emit('show')
        expect(window().webContents.sendInputEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'mouseLeave' }))
        expect(mouse('mouseMove')).not.toHaveBeenCalled()
    })

    it('hears nothing more when the pointer was elsewhere', () => {
        window().emit('hide')
        window().emit('show')
        expect(window().webContents.sendInputEvent).not.toHaveBeenCalled()
    })
})
