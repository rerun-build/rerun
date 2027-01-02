// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AddonAccountStatus, AddonSlug, AddonView } from '@/components/addons/addon'

const WORKSPACE = 3

const mocks = vi.hoisted(() => ({ addons: [] as unknown[] }))

vi.mock('next-intl', () => ({ useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}` }))
vi.mock('@/stores/addons.store', () => ({
    useAddonsStore: (select: (state: unknown) => unknown) => select({ workspaceId: WORKSPACE, addons: mocks.addons, glance: async () => {} }),
}))
vi.mock('@/stores/paid-apps.store', () => ({ usePaidAppsStore: (select: (state: unknown) => unknown) => select({ revision: 0 }) }))
vi.mock('@/stores/settings.store', () => ({ useSettingsStore: (select: (state: unknown) => unknown) => select({ openSettings: () => {} }) }))
vi.mock('@/components/addons/AddonIcon', () => ({ AddonIcon: ({ slug }: { slug: string }) => <i data-logo={slug} /> }))
vi.mock('@/components/ui/dropdown-menu', () => ({
    DropdownMenuIcon: () => null,
    DropdownMenuItem: ({ children }: { children: ReactNode }) => <div role="menuitem">{children}</div>,
}))

const { WorkspaceMenuAddons } = await import('./WorkspaceMenuAddons')

const addon = (slug: AddonSlug, status: AddonAccountStatus = 'connected'): AddonView => ({ slug, connected: true, accounts: [{ id: slug, name: null, status }], coworkers: [], team: [], rules: {}, cost: null })

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

function show(...addons: AddonView[]) {
    mocks.addons = addons
    act(() => root.render(<WorkspaceMenuAddons workspaceId={WORKSPACE} needsPlan={false} needsPlanReason="" />))
    const logos = [...container.querySelectorAll<HTMLElement>('[data-logo]')].map(logo => logo.parentElement as HTMLElement)
    return { logos, dot: container.querySelector<HTMLElement>('[role=img]') }
}

const shiftOf = (element: HTMLElement | null) => element?.style.getPropertyValue('--shift')

describe('the fan of the add-ons in the workspace menu', () => {
    it('moves each logo by the number of logos after it, so the last one stays by the chevron', () => {
        const { logos } = show(addon('linkedin'), addon('slack'), addon('x'))
        expect(logos.map(shiftOf)).toEqual(['2', '1', '0'])
    })

    it('carries the signed-out dot along with the first logo', () => {
        const { logos, dot } = show(addon('linkedin', 'signedOut'), addon('slack'), addon('x'))
        expect(shiftOf(dot)).toBe('2')
        expect(shiftOf(dot)).toBe(shiftOf(logos[0]))
    })

    // A margin that changes widens the group: the label wrapped and the chevron was pushed out of the row.
    it('changes no margin while the row is lit', () => {
        const { logos } = show(addon('linkedin'), addon('slack'))
        for (const logo of logos) expect(logo.className).not.toMatch(/group-focus\/addons:-?m/)
    })

    it('cuts a long label rather than wrapping it', () => {
        show(addon('linkedin'))
        const label = [...container.querySelectorAll('span')].find(span => span.textContent === 'addons.title')
        expect(label?.classList.contains('truncate')).toBe(true)
    })
})
