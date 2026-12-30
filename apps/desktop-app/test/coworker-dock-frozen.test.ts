import type { IpcMainInvokeEvent } from 'electron'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { COWORKER_DOCK_PATH } from '@rerun/contracts'

const shell = await vi.hoisted(async () => {
    const { EventEmitter } = await import('node:events')
    const ignored = () => {}
    class FakeContents extends EventEmitter {
        setZoomMode = ignored
        send = ignored
        setWindowOpenHandler = ignored
    }
    const created: FakeWindow[] = []
    class FakeWindow extends EventEmitter {
        webContents = new FakeContents()
        destroyed = false
        takesClicks = false
        setAlwaysOnTop = ignored
        setVisibleOnAllWorkspaces = ignored
        setBounds = ignored
        getBounds = () => ({ x: 1072, y: 38, width: 440, height: 944 })
        isDestroyed = () => this.destroyed
        isVisible = () => true
        setIgnoreMouseEvents = (ignore: boolean) => void (this.takesClicks = !ignore)
        loadURL() {
            created.push(this)
            return Promise.resolve()
        }
        destroy() {
            this.destroyed = true
            this.emit('closed')
        }
    }
    return { mainContents: new FakeContents(), created, FakeWindow }
})

vi.mock('electron', () => {
    const display = { id: 1, bounds: { x: 0, y: 0, width: 1512, height: 982 }, workArea: { x: 0, y: 38, width: 1512, height: 944 } }
    return { app: { on: () => {} }, BrowserWindow: shell.FakeWindow, Menu: {}, screen: { getAllDisplays: () => [display], getPrimaryDisplay: () => display, getCursorScreenPoint: () => ({ x: 1490, y: 338 }), on: () => {} } }
})
vi.mock('../src/main/main-window', () => ({ PRELOAD_PATH: '/preload.cjs', currentServer: () => 'https://hub.test', getMainWindow: () => ({ webContents: shell.mainContents }), openExternal: vi.fn(), showMainWindow: vi.fn() }))
vi.mock('../src/main/settings', () => ({ readSettings: () => ({}), updateSettings: vi.fn() }))
vi.mock('../src/main/server', () => ({ partitionFor: () => 'persist:test' }))
vi.mock('../src/main/messages', () => ({ t: (key: string) => key }))

const { coworkerDockHandlers, resetCoworkerDock } = await import('../src/main/coworker-dock')

const SEVERAL_POLLS_MS = 1_000
const RAIL = { x: 400, y: 200, width: 40, height: 300 }

// Linux forwards no mouse move to a window that lets clicks through: the app polls the pointer, here over the rail.
describe('the dock on Linux, its page frozen under the pointer', () => {
    const platform = process.platform
    beforeAll(() => void Object.defineProperty(process, 'platform', { value: 'linux' }))
    afterAll(() => void Object.defineProperty(process, 'platform', { value: platform }))

    const window = () => shell.created.at(-1)!
    const from = (sender: unknown) => ({ sender }) as unknown as IpcMainInvokeEvent
    const pointerOnRail = () => coworkerDockHandlers.setRegions(from(window().webContents), true, [RAIL])

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
        coworkerDockHandlers.publish(from(shell.mainContents), { coworkers: [{ id: 'closer', name: 'Closer', mood: 'idle', pending: 0 }] })
        pointerOnRail()
        expect(window().takesClicks).toBe(true)
        window().webContents.emit('unresponsive')
    })
    afterEach(() => {
        resetCoworkerDock()
        vi.useRealTimers()
    })

    it('lets the clicks through for as long as it stays frozen', () => {
        expect(window().takesClicks).toBe(false)
        vi.advanceTimersByTime(SEVERAL_POLLS_MS)
        expect(window().takesClicks).toBe(false)
    })

    it('takes them again once the page answers', () => {
        window().webContents.emit('responsive')
        expect(window().takesClicks).toBe(true)
    })

    it('takes them again once the page has reloaded', () => {
        window().webContents.emit('did-navigate', {}, `https://hub.test${COWORKER_DOCK_PATH}`, 200)
        expect(window().takesClicks).toBe(false)
        pointerOnRail()
        expect(window().takesClicks).toBe(true)
    })

    it('is not still frozen in the window that replaces it', () => {
        resetCoworkerDock()
        coworkerDockHandlers.publish(from(shell.mainContents), { coworkers: [{ id: 'closer', name: 'Closer', mood: 'idle', pending: 0 }] })
        pointerOnRail()
        expect(window().takesClicks).toBe(true)
    })
})
