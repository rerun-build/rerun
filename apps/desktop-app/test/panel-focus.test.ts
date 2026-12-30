import type { BrowserWindow } from 'electron'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const shell = await vi.hoisted(async () => {
    const { EventEmitter } = await import('node:events')
    return { app: new EventEmitter(), windows: [] as unknown[], activated: [] as unknown[], running: 0, answer: Promise.resolve() }
})
vi.mock('electron', () => ({ app: shell.app, BrowserWindow: { getAllWindows: () => shell.windows } }))
vi.mock('../src/main/remote-computer/screen/helper', () => ({
    helperAvailable: () => true,
    ScreenHelper: class {
        constructor() {
            shell.running++
        }
        async windows() {
            await shell.answer
            return [{ pid: 41 }, { pid: 42 }]
        }
        async request(cmd: string, fields: { pid: number }) {
            shell.activated.push([cmd, fields.pid])
            return {}
        }
        stop() {
            shell.running--
        }
    },
}))

Object.defineProperty(process, 'platform', { value: 'darwin' })
const { borrowFrontOnPress, handFrontBack, setPanelFocusable, windowCameForward } = await import('../src/main/panel-focus')

let front: string

// As AppKit does: once a window gives the keys up, the next one of the app that may take them comes forward.
function openWindow(name: string, floating: boolean) {
    let focusable = !floating
    const window = Object.assign(new EventEmitter(), {
        isAlwaysOnTop: () => floating,
        isFocusable: () => focusable,
        setFocusable: (next: boolean) => void (focusable = next),
        isFocused: () => front === name,
        focus() {
            front = name
            shell.app.emit('browser-window-focus', {}, window)
        },
        blur() {
            front = 'another app'
            for (const other of shell.windows as (typeof window)[]) if (other !== window && other.isFocusable()) return other.focus()
        },
        webContents: Object.assign(new EventEmitter(), { focus: () => {} }),
    })
    shell.windows.push(window)
    return window
}

describe('a floating panel that gives the keys back on macOS', () => {
    let main: ReturnType<typeof openWindow>
    let dock: ReturnType<typeof openWindow>
    const panel = () => dock as unknown as BrowserWindow

    beforeEach(() => {
        shell.windows.length = 0
        main = openWindow('Rerun', false)
        dock = openWindow('dock', true)
        openWindow('island', true)
        main.focus()
    })

    function workInAnotherApp() {
        front = 'another app'
        shell.app.emit('did-resign-active')
    }

    it('leaves the app the person works in in front of the window of Rerun', () => {
        workInAnotherApp()
        setPanelFocusable(panel(), true)
        expect(front).toBe('dock')
        setPanelFocusable(panel(), false)
        expect(front).toBe('another app')
    })

    it('does so too when a click beside the open card left Rerun before the card was closed', () => {
        setPanelFocusable(panel(), true)
        workInAnotherApp()
        dock.focus()
        setPanelFocusable(panel(), false)
        expect(front).toBe('another app')
    })

    it('gives them back to Rerun when the person works in it', () => {
        setPanelFocusable(panel(), true)
        setPanelFocusable(panel(), false)
        expect(front).toBe('Rerun')
    })

    it('leaves the windows as focusable as they were', () => {
        workInAnotherApp()
        setPanelFocusable(panel(), true)
        setPanelFocusable(panel(), false)
        expect(main.isFocusable()).toBe(true)
        expect(dock.isFocusable()).toBe(false)
        expect((shell.windows as (typeof main)[]).filter((window) => window.isFocusable())).toEqual([main])
    })
})

describe('the front a press on a floating panel took from another app', () => {
    let main: ReturnType<typeof openWindow>
    let dock: ReturnType<typeof openWindow>
    const panel = () => dock as unknown as BrowserWindow
    const settle = () => vi.advanceTimersByTimeAsync(100)

    beforeEach(() => {
        vi.useFakeTimers()
        shell.app.emit('did-resign-active')
        shell.windows.length = 0
        shell.activated.length = 0
        shell.answer = Promise.resolve()
        main = openWindow('Rerun', false)
        dock = openWindow('dock', true)
        borrowFrontOnPress(panel())
        front = 'another app'
    })
    afterEach(() => {
        dock.emit('closed')
        shell.app.emit('did-resign-active')
        expect(shell.running).toBe(0)
        vi.useRealTimers()
    })

    async function press() {
        if (front !== 'Rerun') front = 'nothing'
        dock.webContents.emit('before-mouse-event', {}, { type: 'mouseDown' })
        await settle()
    }

    it('goes back to the app that was in front once the pointer leaves', async () => {
        await press()
        expect(shell.activated).toEqual([])
        handFrontBack()
        await settle()
        expect(shell.activated).toEqual([['activate', 41]])
    })

    it('goes back when the card closes, not while it is open', async () => {
        await press()
        setPanelFocusable(panel(), true)
        handFrontBack()
        await settle()
        expect(shell.activated).toEqual([])
        setPanelFocusable(panel(), false)
        await settle()
        expect(shell.activated).toEqual([['activate', 41]])
    })

    // macOS gives the keys back to a panel that had them last, even once it may no longer take them.
    it('goes back though a card closed before left the panel with the keys', async () => {
        await press()
        dock.focus()
        handFrontBack()
        await settle()
        expect(shell.activated).toEqual([['activate', 41]])
    })

    it('stays with Rerun when the press opened its window', async () => {
        await press()
        main.focus()
        handFrontBack()
        await settle()
        expect(shell.activated).toEqual([])
    })

    // The main window opened by a press on the dock never says it has the focus.
    it('stays with a window the press opened that does not say it has the focus', async () => {
        for (const opened of [main, openWindow('Quick ask', true)]) {
            await press()
            windowCameForward(opened as unknown as BrowserWindow)
            handFrontBack()
            await settle()
            expect(shell.activated).toEqual([])
            shell.app.emit('did-resign-active')
        }
    })

    it('stays with an open card whose panel does not say it has the focus', async () => {
        await press()
        setPanelFocusable(panel(), true)
        front = 'nothing'
        handFrontBack()
        await settle()
        expect(shell.activated).toEqual([])
    })

    it('stays with Rerun when its window opens while the helper answers', async () => {
        let answer = () => {}
        shell.answer = new Promise((resolve) => (answer = resolve))
        await press()
        handFrontBack()
        main.focus()
        answer()
        await settle()
        expect(shell.activated).toEqual([])
    })

    it('starts nothing for a press made from the window of Rerun, or for a pointer passing over', async () => {
        dock.webContents.emit('before-mouse-event', {}, { type: 'mouseMove' })
        expect(shell.running).toBe(0)
        main.focus()
        await press()
        expect(shell.running).toBe(0)
    })

    it('leaves alone an app the person went to by themselves', async () => {
        await press()
        shell.app.emit('did-resign-active')
        handFrontBack()
        await settle()
        expect(shell.activated).toEqual([])
    })
})
