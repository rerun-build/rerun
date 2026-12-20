// @vitest-environment happy-dom
import { REDUCE_MOTION_ATTRIBUTE, REDUCE_MOTION_STORAGE_KEY, ReduceMotionBootstrap, setBatteryReducesMotion, setReduceMotion, usePrefersReducedMotion } from '@rerun/ui/motion'
import type { Tile, TileLink } from '@rerun/ui/iso-grid'
import { MotionGlobalConfig } from 'motion'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TileLinks } from '../../../../packages/ui/src/iso-grid/components/TileLinks'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const { ReduceMotionField } = await import('@/components/settings/ReduceMotionField')
const { TooltipProvider } = await import('@/components/ui/tooltip')

let container: HTMLDivElement
let root: Root

function mockSystem(reduces: boolean) {
    vi.spyOn(window, 'matchMedia').mockImplementation(
        query =>
            ({
                matches: reduces && query.includes('prefers-reduced-motion'),
                media: query,
                addEventListener: () => {},
                removeEventListener: () => {},
            }) as unknown as MediaQueryList
    )
}

async function render(element: React.ReactElement) {
    await act(async () => root.render(createElement(TooltipProvider, null, element)))
}

function Probe() {
    return createElement('output', null, String(usePrefersReducedMotion()))
}

// happy-dom's Storage ignores a spy on its prototype: the whole object is swapped instead.
const refuseToSave = () => vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') }, removeItem: () => {}, clear: () => {} })

const appReduces = () => document.documentElement.hasAttribute(REDUCE_MOTION_ATTRIBUTE)
const toggle = () => container.querySelector<HTMLButtonElement>('[role="switch"]')!

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    mockSystem(false)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
    setReduceMotion(false)
    setBatteryReducesMotion(false)
    document.documentElement.removeAttribute(REDUCE_MOTION_ATTRIBUTE)
    localStorage.clear()
    MotionGlobalConfig.skipAnimations = false
    vi.restoreAllMocks()
})

describe('usePrefersReducedMotion', () => {
    it('is false when neither the system nor the app asks for less motion', async () => {
        await render(createElement(Probe))
        expect(container.textContent).toBe('false')
    })

    it('follows the system setting', async () => {
        mockSystem(true)
        await render(createElement(Probe))
        expect(container.textContent).toBe('true')
    })

    it('follows the app switch as soon as it flips', async () => {
        await render(createElement(Probe))
        await act(async () => setReduceMotion(true))
        expect(container.textContent).toBe('true')
        await act(async () => setReduceMotion(false))
        expect(container.textContent).toBe('false')
    })
})

describe('setReduceMotion', () => {
    it('keeps the choice on the device and drops it when turned off', () => {
        setReduceMotion(true)
        expect(appReduces()).toBe(true)
        expect(localStorage.getItem(REDUCE_MOTION_STORAGE_KEY)).toBe('1')
        setReduceMotion(false)
        expect(appReduces()).toBe(false)
        expect(localStorage.getItem(REDUCE_MOTION_STORAGE_KEY)).toBeNull()
    })

    it('skips every motion animation, mounted ones included, while it is on', () => {
        setReduceMotion(true)
        expect(MotionGlobalConfig.skipAnimations).toBe(true)
        setReduceMotion(false)
        expect(MotionGlobalConfig.skipAnimations).toBe(false)
    })

    it('skips motion animations from the first render after a reload with the setting saved', async () => {
        localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, '1')
        vi.resetModules()
        const { MotionGlobalConfig: config } = await import('motion')
        await import('@rerun/ui/motion')
        expect(config.skipAnimations).toBe(true)
        config.skipAnimations = false
    })

    it('applies the switch even when the device cannot save it', () => {
        refuseToSave()
        setReduceMotion(true)
        expect(appReduces()).toBe(true)
        expect(MotionGlobalConfig.skipAnimations).toBe(true)
    })

    it('follows the choice made in another tab', () => {
        localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, '1')
        window.dispatchEvent(new StorageEvent('storage', { key: REDUCE_MOTION_STORAGE_KEY, newValue: '1' }))
        expect(appReduces()).toBe(true)
        expect(MotionGlobalConfig.skipAnimations).toBe(true)
        localStorage.removeItem(REDUCE_MOTION_STORAGE_KEY)
        window.dispatchEvent(new StorageEvent('storage', { key: REDUCE_MOTION_STORAGE_KEY, newValue: null }))
        expect(appReduces()).toBe(false)
        expect(MotionGlobalConfig.skipAnimations).toBe(false)
    })
})

describe('setBatteryReducesMotion', () => {
    it('stops animations on battery and brings them back on the charger', () => {
        setBatteryReducesMotion(true)
        expect(appReduces()).toBe(true)
        expect(MotionGlobalConfig.skipAnimations).toBe(true)
        setBatteryReducesMotion(false)
        expect(appReduces()).toBe(false)
        expect(MotionGlobalConfig.skipAnimations).toBe(false)
    })

    it('never saves anything, nor drops the choice made by hand', () => {
        setReduceMotion(true)
        setBatteryReducesMotion(true)
        setBatteryReducesMotion(false)
        expect(appReduces()).toBe(true)
        expect(localStorage.getItem(REDUCE_MOTION_STORAGE_KEY)).toBe('1')
        setReduceMotion(false)
        setBatteryReducesMotion(true)
        expect(localStorage.getItem(REDUCE_MOTION_STORAGE_KEY)).toBeNull()
    })

    it('stops them before the first render of a desktop window opened on battery', async () => {
        const { DESKTOP_SHELL_API_VERSION } = await import('@rerun/contracts')
        window.rerunShell = { apiVersion: DESKTOP_SHELL_API_VERSION, capabilities: ['batteryMotion'], batteryMotion: { reducesMotion: true, get: async () => true, onChange: () => () => {} } } as unknown as Window['rerunShell']
        try {
            vi.resetModules()
            const { MotionGlobalConfig: config } = await import('motion')
            await import('@/components/layout/MotionPreference')
            expect(appReduces()).toBe(true)
            expect(config.skipAnimations).toBe(true)
            config.skipAnimations = false
        } finally {
            delete window.rerunShell
        }
    })

    it('hands the switch to the desktop shell, for its own pages', async () => {
        const { DESKTOP_SHELL_API_VERSION } = await import('@rerun/contracts')
        const published: boolean[] = []
        window.rerunShell = { apiVersion: DESKTOP_SHELL_API_VERSION, capabilities: ['reduceMotion'], reduceMotion: { publish: (on: boolean) => published.push(on) } } as unknown as Window['rerunShell']
        try {
            const { MotionPreference } = await import('@/components/layout/MotionPreference')
            // The same copy of the store as MotionPreference: a test above reset the modules.
            const motion = await import('@rerun/ui/motion')
            await render(createElement(MotionPreference, null, null))
            await act(async () => motion.setReduceMotion(true))
            await act(async () => motion.setReduceMotion(false))
            expect(published).toEqual([false, true, false])
        } finally {
            delete window.rerunShell
        }
    })

    it('keeps animations stopped when Reduce motion is turned off on battery', () => {
        setReduceMotion(true)
        setBatteryReducesMotion(true)
        setReduceMotion(false)
        expect(appReduces()).toBe(true)
        setBatteryReducesMotion(false)
        expect(appReduces()).toBe(false)
    })
})

describe('ReduceMotionBootstrap', () => {
    const runScript = () => {
        const markup = renderToStaticMarkup(createElement(ReduceMotionBootstrap))
        new Function(markup.replace(/^<script>|<\/script>$/g, ''))()
    }

    it('puts the saved choice back on <html> before React runs', () => {
        localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, '1')
        runScript()
        expect(appReduces()).toBe(true)
    })

    it('leaves <html> alone when nothing was saved', () => {
        runScript()
        expect(appReduces()).toBe(false)
    })
})

describe('ReduceMotionField', () => {
    it('turns Reduce motion on and off at once, on this device only', async () => {
        await render(createElement(ReduceMotionField))
        expect(container.textContent).toContain('Reduce motion')
        expect(container.textContent).toContain('Windows and lists appear without movement.')
        expect(toggle().getAttribute('aria-checked')).toBe('false')
        await act(async () => toggle().click())
        expect(appReduces()).toBe(true)
        expect(localStorage.getItem(REDUCE_MOTION_STORAGE_KEY)).toBe('1')
        expect(toggle().getAttribute('aria-checked')).toBe('true')
        await act(async () => toggle().click())
        expect(appReduces()).toBe(false)
    })

    it('shows the choice made by hand, not the battery', async () => {
        await render(createElement(ReduceMotionField))
        await act(async () => setBatteryReducesMotion(true))
        expect(appReduces()).toBe(true)
        expect(toggle().getAttribute('aria-checked')).toBe('false')
        await act(async () => toggle().click())
        expect(toggle().getAttribute('aria-checked')).toBe('true')
        await act(async () => toggle().click())
        expect(toggle().getAttribute('aria-checked')).toBe('false')
        expect(appReduces()).toBe(true)
    })

    it('stays on when the device cannot save the choice', async () => {
        refuseToSave()
        await render(createElement(ReduceMotionField))
        await act(async () => toggle().click())
        expect(toggle().getAttribute('aria-checked')).toBe('true')
        expect(appReduces()).toBe(true)
    })

    it('is on and greyed out when the system already reduces motion', async () => {
        mockSystem(true)
        await render(createElement(ReduceMotionField))
        expect(toggle().getAttribute('aria-checked')).toBe('true')
        expect(toggle().disabled).toBe(true)
        await act(async () => toggle().click())
        expect(appReduces()).toBe(false)
    })
})

describe('TileLinks', () => {
    const tile = (id: string, col: number): Tile => ({ id, position: { col, row: 0 }, style: { color: '#888' } }) as Tile
    const tiles = [tile('a', 0), tile('b', 6)]
    const links: TileLink[] = [
        { source: 'a', target: 'b', variant: 'cable' },
        { source: 'a', target: 'b', variant: 'beam' },
    ]
    const renderLinks = (reducedMotion: boolean) =>
        render(createElement(TileLinks, { tiles, liveLinks: links, containers: [], worldOffset: { left: 0, top: 0 }, svgHalfW: 400, svgHalfH: 300, reducedMotion }))

    it('lets the current flow along the links by default', async () => {
        await renderLinks(false)
        expect(container.querySelector('.iso-cable-comet')).not.toBeNull()
        expect(container.querySelector('.iso-link-current')).not.toBeNull()
    })

    it('draws still links under reduced motion', async () => {
        await renderLinks(true)
        expect(container.querySelector('path')).not.toBeNull()
        expect(container.querySelector('.iso-cable-comet')).toBeNull()
        expect(container.querySelector('.iso-link-current')).toBeNull()
    })
})
