// @vitest-environment happy-dom
import { act, createElement, type ReactNode, type RefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VaultCatalogApp } from '@/lib/vault/types'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string, values?: Record<string, unknown>) => (values?.count !== undefined ? `${key}:${values.count}` : key), useLocale: () => 'en' }))
// The tiles animate; happy-dom cancels each animation with an AbortError: lists and motion elements render still.
vi.mock('@rerun/ui/motion', async original => ({
    ...(await original<object>()),
    AnimatedList: ({ className, children }: { className?: string; children: ReactNode }) => createElement('div', { className }, children),
    AnimatedListItem: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
vi.mock('motion/react', async original => ({
    ...(await original<object>()),
    AnimatePresence: ({ children }: { children: ReactNode }) => children,
    motion: new Proxy({}, { get: (_target, tag: string) => ({ className, children }: { className?: string; children?: ReactNode }) => createElement(tag, { className }, children) }),
}))
vi.mock('@/components/ui/shader-band', () => ({ ShaderBand: () => null, BRAND_BAND_COLORS: ['#000'] }))
vi.mock('@rerun/ui/new-agent', () => ({ AppCoin: () => null }))
vi.mock('@/components/services/ThirdPartyFilter', () => ({
    CatalogSearchBar: ({ children }: { children: ReactNode }) => children,
    CatalogAppTitle: ({ name }: { name: string }) => name,
}))
vi.mock('@rerun/ui/primitives', async original => ({
    ...(await original<object>()),
    ScrollFade: ({ scrollRef, children }: { scrollRef?: RefObject<HTMLDivElement | null>; children: ReactNode }) => createElement('div', { ref: scrollRef }, children),
}))

type Observed = { callback: IntersectionObserverCallback; disconnected: boolean; target: Element | null }
let observers: Observed[] = []
class FakeIntersectionObserver {
    private observed: Observed
    constructor(callback: IntersectionObserverCallback) {
        this.observed = { callback, disconnected: false, target: null }
        observers.push(this.observed)
    }
    observe(target: Element) {
        this.observed.target = target
    }
    unobserve() {}
    disconnect() {
        this.observed.disconnected = true
    }
}

const { VaultCategoryApps, VaultDiscover, VaultSearchApps } = await import('./VaultAppsPage')
const { VaultAppsAside } = await import('./VaultAppsAside')

const app = (slug: string, category: string, featuredRank: number | null = null): VaultCatalogApp => ({ slug, name: slug, icon: null, category, summary: '', multiInstance: false, thirdParty: false, authMethods: [], featuredRank })

// The size of the production catalog on 11/12/2026, when drawing it whole froze the app (RER-1004).
const CATALOG = Array.from({ length: 269 }, (_, i) => app(`app-${i}`, 'productivity'))

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    observers = []
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
})

const buttons = (text: string) => [...container.querySelectorAll('button')].filter(button => button.textContent === text)
const tiles = () => buttons('apps.connect').length

function render(element: ReactNode) {
    act(() => root.render(element))
}

async function reachTheEnd() {
    // An observer left on a sentinel React has already removed never sees the end of the list again.
    const live = observers.filter(observer => !observer.disconnected && observer.target?.isConnected).at(-1)
    await act(async () => live?.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver))
}

const search = (apps: VaultCatalogApp[]) => createElement(VaultSearchApps, { apps, connected: [], onConnect: () => {}, empty: 'empty' })

describe('the tiles of the catalog', () => {
    it('draws one page of apps, not the whole catalog, and the next one once its end comes into view', async () => {
        render(search(CATALOG))
        expect(tiles()).toBe(60)
        await reachTheEnd()
        expect(tiles()).toBe(120)
    })

    it('keeps the tiles in place as the search narrows, and starts again at its first page', async () => {
        render(search(CATALOG))
        await reachTheEnd()
        expect(tiles()).toBe(120)
        const first = buttons('apps.connect')[0]
        render(search(CATALOG.slice(0, 200)))
        expect(tiles()).toBe(60)
        expect(buttons('apps.connect')[0]).toBe(first)
    })

    it('says what is wrong when nothing is found', () => {
        render(search([]))
        expect(container.textContent).toBe('empty')
    })
})

describe('Discover', () => {
    const catalog = [app('gmail', 'productivity', 2), app('notion', 'productivity', 1), ...Array.from({ length: 7 }, (_, i) => app(`pay-${i}`, 'payments'))]

    it('puts the featured apps first in their order, then five apps of each category and the way into the others', () => {
        const onCategory = vi.fn()
        render(createElement(VaultDiscover, { catalog, connected: [], onConnect: () => {}, onCategory }))
        const names = [...container.querySelectorAll('h3')].map(title => title.textContent)
        expect(names[0]).toBe('apps.featured')
        expect(container.textContent?.indexOf('notion')).toBeLessThan(container.textContent?.indexOf('gmail') ?? 0)
        expect(buttons('apps.moreApps:2')).toHaveLength(1)
        act(() => buttons('apps.moreApps:2')[0].click())
        expect(onCategory).toHaveBeenCalledWith('payments')
    })

    it('opens an app the Vault holds instead of connecting it again', () => {
        const onOpen = vi.fn()
        const held = { key: 'e1', group: 'apps' as const, appKey: 'gmail', app: 'Gmail', account: 'me', icon: () => null, status: null, attention: false, usage: { sharedWithAll: false, coworkers: [], hiddenCoworkers: 0 }, onOpen }
        render(createElement(VaultDiscover, { catalog, connected: [held], onConnect: () => {}, onCategory: () => {} }))
        act(() => buttons('apps.manage')[0].click())
        expect(onOpen).toHaveBeenCalled()
    })
})

describe('the column of the Vault', () => {
    const props = { section: 'discover' as const, onSection: () => {}, query: '', onQuery: () => {}, filters: { directOnly: false, premiumOnly: false }, onFilters: () => {}, premium: false, catalog: [app('a', 'crm'), app('b', 'crm')], custom: false, onCustom: () => {} }

    it('hides Installed while the Vault holds nothing, and counts the apps of each category', () => {
        render(createElement(VaultAppsAside, { ...props, installed: 0 }))
        expect(container.textContent).not.toContain('apps.installed')
        expect(container.textContent).toContain('categories.crm2')
        render(createElement(VaultAppsAside, { ...props, installed: 3 }))
        expect(container.textContent).toContain('apps.installed3')
    })
})

describe('a category', () => {
    const withLogo = (slug: string) => ({ ...app(slug, 'crm'), icon: `https://logos.test/${slug}.png` })
    const category = (onConnect: () => void, addReason?: string) => createElement(VaultCategoryApps, { category: 'crm', apps: [withLogo('hubspot'), withLogo('pipedrive')], connected: [], onConnect, addReason })
    const logo = () => container.querySelector<HTMLButtonElement>('button[aria-label="hubspot"]')

    it('connects an app from its logo', () => {
        const onConnect = vi.fn()
        render(category(onConnect))
        act(() => logo()?.click())
        expect(onConnect).toHaveBeenCalled()
    })

    it('never opens the form from a logo for a member who cannot add an app', () => {
        const onConnect = vi.fn()
        render(category(onConnect, 'Only a manager can add an app'))
        act(() => logo()?.click())
        expect(onConnect).not.toHaveBeenCalled()
    })
})
