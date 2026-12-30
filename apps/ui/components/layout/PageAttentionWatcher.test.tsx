// @vitest-environment happy-dom
import { PAGE_UNATTENDED_ATTRIBUTE } from '@rerun/ui/primitives'
import { act, isValidElement, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const settings = vi.hoisted((): { animateWhenUnfocused?: boolean } => ({ animateWhenUnfocused: false }))
const shellWindow = vi.hoisted(() => ({ focused: false, visible: true, fullscreen: false, maximized: false }))

// The shell tells its floating windows their state once, when they load: they are never focused then.
vi.mock('@/lib/desktop-shell/client', () => ({
    desktopShell: () => ({
        window: { getState: async () => shellWindow, onState: () => () => {} },
        settings: { get: async () => settings },
    }),
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/coworker-dock' }))
vi.mock('@/components/i18n/RouteMessages', () => ({ RouteMessages: ({ children }: { children: ReactNode }) => children }))

const FLOATING_LAYOUTS = {
    'coworker dock': () => import('@/app/coworker-dock/layout'),
    'notch island': () => import('@/app/notch-island/layout'),
}

let root: Root
let pageFocused: boolean

const unattended = () => document.documentElement.hasAttribute(PAGE_UNATTENDED_ATTRIBUTE)

async function render(element: ReactElement) {
    await act(async () => root.render(element))
}

async function setFocus(focused: boolean) {
    pageFocused = focused
    await act(async () => void window.dispatchEvent(new Event(focused ? 'focus' : 'blur')))
}

beforeEach(() => {
    vi.resetModules()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    pageFocused = false
    settings.animateWhenUnfocused = false
    shellWindow.visible = true
    vi.spyOn(document, 'hasFocus').mockImplementation(() => pageFocused)
    root = createRoot(document.createElement('div'))
})

afterEach(async () => {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
})

// `AppChrome`, which holds the watcher of every other page, renders nothing in these two windows.
describe.each(Object.entries(FLOATING_LAYOUTS))('the %s', (_name, load) => {
    async function open() {
        const { default: Layout } = await load()
        const page = Layout({ children: null })
        if (!isValidElement(page)) throw new Error('the layout renders nothing')
        await render(page)
    }

    it('pauses its animations when the person turned them off in the background', async () => {
        await open()
        expect(unattended()).toBe(true)
    })

    it('keeps them going otherwise', async () => {
        settings.animateWhenUnfocused = true
        await open()
        expect(unattended()).toBe(false)
    })

    it('keeps them going when the page loaded before its window was shown', async () => {
        settings.animateWhenUnfocused = true
        shellWindow.visible = false
        await open()
        expect(unattended()).toBe(false)
    })

    it('keeps them going on an app that predates the switch', async () => {
        settings.animateWhenUnfocused = undefined
        await open()
        expect(unattended()).toBe(false)
    })

    it('plays them while the person types in it', async () => {
        await open()
        await setFocus(true)
        expect(unattended()).toBe(false)
        await setFocus(false)
        expect(unattended()).toBe(true)
    })
})
