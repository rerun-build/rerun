import type { BrowserWindow } from 'electron'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPageWatch, loadedOwnPage } from '../src/main/floating-page'

function floatingWindow() {
    const webContents = new EventEmitter()
    let destroyed = false
    const window = { webContents, isDestroyed: () => destroyed, destroy: vi.fn(() => void (destroyed = true)) }
    return { window: window as unknown as BrowserWindow, webContents, destroy: window.destroy }
}

const ORIGIN = 'https://app.test'
const settled = () => new Promise((resolve) => setImmediate(resolve))

describe('createPageWatch', () => {
    const page = { path: '/coworker-dock', release: vi.fn(), resume: vi.fn(), show: vi.fn() }
    let time = 0
    let watch: ReturnType<typeof createPageWatch>

    beforeEach(() => {
        vi.clearAllMocks()
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        time = 0
        watch = createPageWatch(page, () => time)
    })
    afterEach(() => void vi.useRealTimers())

    async function crash(reason = 'crashed') {
        const floating = floatingWindow()
        watch(floating.window, ORIGIN)
        floating.webContents.emit('render-process-gone', {}, { reason })
        await settled()
        return floating
    }

    it('drops the window of a page that crashed, with the clicks it took, and opens another', async () => {
        const { destroy } = await crash()
        expect(page.release).toHaveBeenCalledTimes(1)
        expect(destroy).toHaveBeenCalledTimes(1)
        expect(page.show).toHaveBeenCalledTimes(1)
    })

    it('leaves a page that ended on purpose alone', async () => {
        const { destroy } = await crash('clean-exit')
        expect(destroy).not.toHaveBeenCalled()
        expect(page.show).not.toHaveBeenCalled()
    })

    it('never opens a page that keeps crashing more than once a minute', async () => {
        await crash()
        time = 59_000
        const { destroy } = await crash()
        expect(destroy).toHaveBeenCalledTimes(1)
        expect(page.show).toHaveBeenCalledTimes(1)
        time = 60_000
        await crash()
        expect(page.show).toHaveBeenCalledTimes(2)
    })

    it('lets the clicks through while the page is frozen, then gives it back what it asked for', () => {
        const { window, webContents, destroy } = floatingWindow()
        watch(window, ORIGIN)
        webContents.emit('unresponsive')
        expect(page.release).toHaveBeenCalledTimes(1)
        webContents.emit('responsive')
        expect(page.resume).toHaveBeenCalledTimes(1)
        expect(destroy).not.toHaveBeenCalled()
    })

    async function load(event: string, args: unknown[]) {
        const floating = floatingWindow()
        watch(floating.window, ORIGIN)
        floating.webContents.emit(event, ...args)
        await settled()
        return floating
    }
    const unreachable = [{}, -106, 'ERR_INTERNET_DISCONNECTED', 'https://app.test/coworker-dock', true]
    const badGateway = [{}, 'https://app.test/coworker-dock', 502]

    it.each([
        ['could not be reached', 'did-fail-load', unreachable],
        ['answered an error of the server', 'did-navigate', badGateway],
    ])('drops a page that %s, and tries again a minute later', async (_name, event, args) => {
        const { destroy } = await load(event, args)
        expect(destroy).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(59_000)
        expect(page.show).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1_000)
        expect(page.show).toHaveBeenCalledTimes(1)
    })

    it('tries again once a minute, however many loads failed, for as long as they fail', async () => {
        await load('did-navigate', badGateway)
        await load('did-fail-load', unreachable)
        vi.advanceTimersByTime(60_000)
        expect(page.show).toHaveBeenCalledTimes(1)
        await load('did-navigate', badGateway)
        vi.advanceTimersByTime(60_000)
        expect(page.show).toHaveBeenCalledTimes(2)
    })

    it('drops a page that gave way to the sign-in, for the next publication to ask for it again', async () => {
        const { destroy } = await load('did-navigate', [{}, 'https://app.test/sign-in', 200])
        expect(destroy).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(120_000)
        expect(page.show).not.toHaveBeenCalled()
    })

    it.each([
        ['a load another one replaced', 'did-fail-load', [{}, -3, 'ERR_ABORTED', 'https://app.test/coworker-dock', true]],
        ['a frame of the page that failed', 'did-fail-load', [{}, -106, 'ERR_INTERNET_DISCONNECTED', 'https://other.test/', false]],
        ['a page that loaded', 'did-navigate', [{}, 'https://app.test/coworker-dock', 200]],
    ])('keeps the window for %s', async (_name, event, args) => {
        const { window, webContents, destroy } = floatingWindow()
        watch(window, ORIGIN)
        webContents.emit(event, ...args)
        await settled()
        expect(destroy).not.toHaveBeenCalled()
    })
})

describe('loadedOwnPage', () => {
    it.each([
        ['the page reloading itself', '/coworker-dock', 200, true],
        ['a server that has no such page', '/coworker-dock', 404, false],
        ['the sign-in sent instead', '/sign-in', 200, false],
    ])('%s', (_name, path, status, own) => {
        expect(loadedOwnPage(`${ORIGIN}${path}`, status, ORIGIN, '/coworker-dock')).toBe(own)
    })
})
