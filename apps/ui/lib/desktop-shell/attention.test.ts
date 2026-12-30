// @vitest-environment happy-dom
import type { DesktopWindowState } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const shell = vi.hoisted(() => ({ current: null as null | { onState: (state: DesktopWindowState) => void; state: DesktopWindowState; animateWhenUnfocused?: boolean } }))

vi.mock('./client', () => ({
    desktopShell: () =>
        shell.current && {
            window: {
                getState: async () => shell.current?.state,
                onState: (callback: (state: DesktopWindowState) => void) => {
                    if (shell.current) shell.current.onState = callback
                    return () => {}
                },
            },
            settings: { get: async () => ({ animateWhenUnfocused: shell.current?.animateWhenUnfocused }) },
        },
}))

const windowState = (patch: Partial<DesktopWindowState>): DesktopWindowState => ({ focused: true, visible: true, fullscreen: false, maximized: false, ...patch })

function setVisibility(value: 'visible' | 'hidden') {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
    document.dispatchEvent(new Event('visibilitychange'))
}

// Another window of the app: same session, so a BroadcastChannel of the same name reaches it, never its sender.
class FakeChannel {
    static open = new Set<FakeChannel>()
    onmessage: ((event: { data: unknown }) => void) | null = null
    constructor(readonly name: string) {
        FakeChannel.open.add(this)
    }
    postMessage(data: unknown) {
        for (const channel of FakeChannel.open) if (channel !== this && channel.name === this.name) queueMicrotask(() => channel.onmessage?.({ data }))
    }
}

async function load() {
    vi.resetModules()
    return import('./attention')
}

describe('page attention in a browser', () => {
    let focused = true

    beforeEach(() => {
        shell.current = null
        focused = true
        vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
        setVisibility('visible')
    })

    afterEach(() => vi.restoreAllMocks())

    it('follows the focus and the visibility of the tab', async () => {
        const { pageAttention, subscribePageAttention } = await load()
        const seen: string[] = []
        const stop = subscribePageAttention(() => seen.push(pageAttention()))
        expect(pageAttention()).toBe('focused')

        focused = false
        window.dispatchEvent(new Event('blur'))
        setVisibility('hidden')
        setVisibility('visible')
        focused = true
        window.dispatchEvent(new Event('focus'))
        stop()
        window.dispatchEvent(new Event('blur'))

        expect(seen).toEqual(['visible', 'hidden', 'visible', 'focused'])
    })

    it('tells a poll only when the page is hidden or shown again, not when the focus moves away', async () => {
        const { onPageShownOrHidden } = await load()
        const flips: boolean[] = []
        const stop = onPageShownOrHidden(shown => flips.push(shown))

        focused = false
        window.dispatchEvent(new Event('blur'))
        setVisibility('hidden')
        setVisibility('visible')
        stop()

        expect(flips).toEqual([false, true])
    })
})

describe('page attention in the desktop app', () => {
    beforeEach(() => {
        shell.current = { onState: () => {}, state: windowState({}) }
        vi.spyOn(document, 'hasFocus').mockReturnValue(true)
        setVisibility('visible')
        FakeChannel.open.clear()
        vi.stubGlobal('BroadcastChannel', FakeChannel)
    })

    afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
    })

    it('reads the window, whose document stays visible when it is hidden in the tray', async () => {
        const { pageAttention, onPageShownOrHidden } = await load()
        const flips: boolean[] = []
        onPageShownOrHidden(shown => flips.push(shown))
        await Promise.resolve()

        shell.current?.onState(windowState({ focused: false }))
        expect(pageAttention()).toBe('visible')
        shell.current?.onState(windowState({ focused: false, visible: false }))
        expect(pageAttention()).toBe('hidden')
        expect(document.visibilityState).toBe('visible')
        shell.current?.onState(windowState({}))
        expect(pageAttention()).toBe('focused')

        expect(flips).toEqual([false, true])
    })

    const settle = () => new Promise(resolve => setTimeout(resolve, 0))
    const settings = (animateWhenUnfocused?: boolean) => ({ openAtLogin: false, closeToTray: true, quickAsk: true, animateWhenUnfocused })

    it('pauses the animations behind another app, unless the person asked them to go on there', async () => {
        const { pageAnimates } = await load()
        pageAnimates()
        await settle()

        shell.current?.onState(windowState({ focused: false }))
        expect(pageAnimates()).toBe(false)
        shell.current?.onState(windowState({}))
        expect(pageAnimates()).toBe(true)
    })

    it('keeps them going on screen with animateWhenUnfocused, never once the window is hidden', async () => {
        shell.current = { onState: () => {}, state: windowState({ focused: false }), animateWhenUnfocused: true }
        const { pageAnimates } = await load()
        pageAnimates()
        await settle()

        expect(pageAnimates()).toBe(true)
        shell.current?.onState(windowState({ focused: false, visible: false }))
        expect(pageAnimates()).toBe(false)
    })

    it('follows the switch as soon as the settings change', async () => {
        shell.current = { onState: () => {}, state: windowState({ focused: false }) }
        const { applyDesktopSettings, pageAnimates, subscribePageAttention } = await load()
        let notified = 0
        subscribePageAttention(() => notified++)
        await settle()
        notified = 0
        expect(pageAnimates()).toBe(false)

        applyDesktopSettings(settings(true))
        expect(pageAnimates()).toBe(true)
        applyDesktopSettings(settings(true))
        expect(notified).toBe(1)
        applyDesktopSettings(settings(false))
        expect(pageAnimates()).toBe(false)
        expect(notified).toBe(2)
    })

    it('passes the switch on to the other windows of the app', async () => {
        shell.current = { onState: () => {}, state: windowState({ focused: false }) }
        const switched = await load()
        switched.pageAnimates()
        const other = await load()
        other.pageAnimates()
        await settle()
        expect(other.pageAnimates()).toBe(false)

        switched.applyDesktopSettings(settings(true))
        await settle()
        expect(other.pageAnimates()).toBe(true)

        switched.applyDesktopSettings(settings(false))
        await settle()
        expect(other.pageAnimates()).toBe(false)
    })

    it('leaves the floating windows moving when an app that predates the switch changes another setting', async () => {
        shell.current = { onState: () => {}, state: windowState({ focused: false }) }
        vi.spyOn(document, 'hasFocus').mockReturnValue(false)
        const main = await load()
        main.pageAnimates()
        const floating = await load()
        floating.floatingPageAnimates()
        await settle()

        main.applyDesktopSettings(settings())
        await settle()
        expect(floating.floatingPageAnimates()).toBe(true)
        expect(main.pageAnimates()).toBe(false)

        main.applyDesktopSettings(settings(false))
        await settle()
        expect(floating.floatingPageAnimates()).toBe(false)
    })
})
