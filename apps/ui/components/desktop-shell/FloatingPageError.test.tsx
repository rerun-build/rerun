// @vitest-environment happy-dom
import { DESKTOP_SHELL_API_VERSION } from '@rerun/contracts'
import { act, createElement, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { default: CoworkerDockError } = await import('@/app/coworker-dock/error')
const { default: NotchIslandError } = await import('@/app/notch-island/error')

type ErrorPage = ComponentType<{ error: Error; reset: () => void }>

const dock = { setInteractive: vi.fn(), setInteractiveRegions: vi.fn(), setFocusable: vi.fn() }
const island = { setInteractive: vi.fn(), setFocusable: vi.fn() }
const reload = vi.fn()
const reset = vi.fn()
const reported = vi.fn()

let container: HTMLDivElement
let root: Root

async function renderError(page: ErrorPage, message: string, capabilities = ['coworkerDock', 'coworkerDockNotes', 'notchIsland']) {
    window.rerunShell = { apiVersion: DESKTOP_SHELL_API_VERSION, capabilities, coworkerDock: dock, notchIsland: island } as unknown as typeof window.rerunShell
    await act(async () => root.render(createElement(page, { error: new Error(message), reset })))
}

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.spyOn(window.location, 'reload').mockImplementation(reload)
    vi.stubGlobal('reportError', reported)
    sessionStorage.clear()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
    container.remove()
    delete window.rerunShell
})

describe('a floating window whose page failed', () => {
    it('gives the clicks and the keys of the dock back, and paints nothing over the screen', async () => {
        await renderError(CoworkerDockError, 'dock')
        expect(dock.setInteractiveRegions).toHaveBeenLastCalledWith(false, [])
        expect(dock.setFocusable).toHaveBeenLastCalledWith(false)
        expect(container.querySelector('[data-coworker-dock]')).not.toBeNull()
        expect(container.textContent).toBe('')
        expect(container.querySelector('button, a')).toBeNull()
    })

    it('gives the clicks back in an app that predates the regions of the dock', async () => {
        await renderError(CoworkerDockError, 'old dock', ['coworkerDock'])
        expect(dock.setInteractiveRegions).not.toHaveBeenCalled()
        expect(dock.setInteractive).toHaveBeenLastCalledWith(false)
    })

    it('gives the clicks and the keys of the island back', async () => {
        await renderError(NotchIslandError, 'island')
        expect(island.setInteractive).toHaveBeenLastCalledWith(false)
        expect(island.setFocusable).toHaveBeenLastCalledWith(false)
        expect(container.querySelector('[data-notch-island]')).not.toBeNull()
        expect(container.textContent).toBe('')
    })

    it('tries to draw again first, then reloads at most every ten minutes', async () => {
        await renderError(CoworkerDockError, 'retried')
        expect(reset).not.toHaveBeenCalled()
        await wait(30_000)
        expect(reset).toHaveBeenCalledTimes(1)
        expect(reload).not.toHaveBeenCalled()
        await wait(30_000)
        expect(reload).toHaveBeenCalledTimes(1)
        await wait(60_000)
        expect(reload).toHaveBeenCalledTimes(1)
        expect(reset).toHaveBeenCalledTimes(4)
    })

    it('remembers the try before it, though React mounts it anew each time drawing fails', async () => {
        await wait(10 * 60_000)
        await renderError(CoworkerDockError, 'remounted')
        await wait(30_000)
        expect(reload).not.toHaveBeenCalled()
        await act(async () => root.render(null))
        await renderError(CoworkerDockError, 'remounted')
        await wait(30_000)
        expect(reload).toHaveBeenCalledTimes(1)
    })

    it('does not reload for an error that comes long after one that passed', async () => {
        await wait(30 * 60_000)
        await renderError(NotchIslandError, 'first')
        await wait(30_000)
        await act(async () => root.render(null))
        await wait(5 * 60_000)
        await renderError(NotchIslandError, 'second')
        await wait(30_000)
        expect(reload).not.toHaveBeenCalled()
        expect(reset).toHaveBeenCalledTimes(2)
    })

    it('reports an error once, however often it comes back', async () => {
        await renderError(CoworkerDockError, 'reported')
        await renderError(CoworkerDockError, 'reported')
        expect(reported).toHaveBeenCalledTimes(1)
    })
})
