// @vitest-environment happy-dom
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { STATIC_ASSET_RECOVERY_KEY, STATIC_ASSET_RETRY_DELAYS_MS, StaticAssetRecovery } from './StaticAssetRecovery'

const [FIRST_DELAY_MS] = STATIC_ASSET_RETRY_DELAYS_MS

let reload: ReturnType<typeof vi.fn<() => void>>
let listeners: Array<[string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined]>

function runScript() {
    const markup = renderToStaticMarkup(createElement(StaticAssetRecovery))
    new Function(markup.replace(/^<script>|<\/script>$/g, ''))()
}

// The type keeps happy-dom from fetching the file: only the src matters to the script.
function failToLoad(tag: 'script' | 'link' | 'img', url: string) {
    const element = document.createElement(tag)
    element.setAttribute('type', 'text/plain')
    element.setAttribute(tag === 'link' ? 'href' : 'src', url)
    document.head.appendChild(element)
    element.dispatchEvent(new Event('error'))
}

const loaded = () => window.dispatchEvent(new Event('load'))

beforeEach(() => {
    vi.useFakeTimers()
    sessionStorage.clear()
    reload = vi.fn<() => void>()
    vi.spyOn(window.location, 'reload').mockImplementation(reload)
    listeners = []
    const add = window.addEventListener.bind(window)
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
        listeners.push([type, listener!, options])
        add(type, listener, options)
    })
})

afterEach(() => {
    for (const [type, listener, options] of listeners) window.removeEventListener(type, listener, options)
    document.head.innerHTML = ''
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('StaticAssetRecovery', () => {
    it('reloads a page whose build files answered 404 before React started', () => {
        runScript()
        failToLoad('script', '/_next/static/chunks/0a1b2c.js')
        failToLoad('link', '/_next/static/css/3d4e5f.css')

        vi.advanceTimersByTime(FIRST_DELAY_MS - 1)
        expect(reload).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(reload).toHaveBeenCalledTimes(1)
        expect(sessionStorage.getItem(STATIC_ASSET_RECOVERY_KEY)).toBe('1')
    })

    it('finds a 404 that came before it listened, once the page has loaded', () => {
        vi.spyOn(window.performance, 'getEntriesByType').mockReturnValue([
            { name: 'https://app.rerun.build/_next/static/chunks/0a1b2c.js', responseStatus: 404 } as unknown as PerformanceEntry,
        ])
        runScript()
        loaded()

        vi.runAllTimers()
        expect(reload).toHaveBeenCalledTimes(1)
    })

    it('leaves alone a file that is not one of the build', () => {
        runScript()
        failToLoad('img', '/_next/static/media/avatar.webp')
        failToLoad('script', 'https://cdn.example.com/widget.js')

        vi.runAllTimers()
        expect(reload).not.toHaveBeenCalled()
    })

    it('reloads a page whose entry started but one of its files is missing', () => {
        runScript()
        failToLoad('script', '/_next/static/chunks/layout-0a1b2c.js')
        loaded()

        vi.advanceTimersByTime(FIRST_DELAY_MS)
        expect(reload).toHaveBeenCalledTimes(1)
    })

    it('leaves alone a build file that fails once the page has loaded, the deploy watcher’s job', () => {
        runScript()
        loaded()
        failToLoad('script', '/_next/static/chunks/lazy.js')

        vi.runAllTimers()
        expect(reload).not.toHaveBeenCalled()
    })

    it('waits longer each time, then gives up after the last try', () => {
        STATIC_ASSET_RETRY_DELAYS_MS.forEach((delay, done) => {
            sessionStorage.setItem(STATIC_ASSET_RECOVERY_KEY, String(done))
            runScript()
            failToLoad('script', '/_next/static/chunks/0a1b2c.js')
            vi.advanceTimersByTime(delay)
            expect(reload).toHaveBeenCalledTimes(done + 1)
        })

        runScript()
        failToLoad('script', '/_next/static/chunks/0a1b2c.js')
        vi.runAllTimers()
        expect(reload).toHaveBeenCalledTimes(STATIC_ASSET_RETRY_DELAYS_MS.length)
    })

    it('starts the count again once a page loads cleanly', () => {
        sessionStorage.setItem(STATIC_ASSET_RECOVERY_KEY, '2')
        runScript()
        loaded()

        expect(sessionStorage.getItem(STATIC_ASSET_RECOVERY_KEY)).toBeNull()
        expect(reload).not.toHaveBeenCalled()
    })

    it('never reloads in a loop when the session storage is refused', () => {
        vi.stubGlobal('sessionStorage', {
            getItem: () => { throw new Error('SecurityError') },
            setItem: () => { throw new Error('SecurityError') },
            removeItem: () => { throw new Error('SecurityError') },
        })
        runScript()
        failToLoad('script', '/_next/static/chunks/0a1b2c.js')
        loaded()

        vi.runAllTimers()
        expect(reload).not.toHaveBeenCalled()
    })
})
