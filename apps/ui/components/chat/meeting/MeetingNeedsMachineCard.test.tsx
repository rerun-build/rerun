// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The container reads the session and the billing store, which open a Supabase client on import.
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null }) }))
vi.mock('@/stores/billing.store', () => ({ useBillingStore: () => () => {} }))
vi.mock('@/hooks/useCan', () => ({ useCan: () => false }))
vi.mock('@rerun/ui/motion', async original => ({ ...(await original<object>()), Appear: ({ children }: { children: ReactNode }) => createElement('div', null, children) }))

const { MeetingNeedsMachineView } = await import('./MeetingNeedsMachineCard')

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

describe('MeetingNeedsMachineView', () => {
    it('offers the machine that runs calls to whoever pays for it', () => {
        const onUpgrade = vi.fn()
        act(() => root.render(createElement(MeetingNeedsMachineView, { requiredSize: 'medium', onUpgrade })))
        expect(container.textContent).toContain('Available from Medium')
        act(() => [...container.querySelectorAll('button')].find(b => b.textContent === 'Switch to Medium')?.click())
        expect(onUpgrade).toHaveBeenCalled()
    })

    it('only says it to a member who cannot buy it', () => {
        act(() => root.render(createElement(MeetingNeedsMachineView, { requiredSize: 'medium' })))
        expect(container.textContent).toContain('Calls need a bigger machine')
        expect(container.querySelector('button')).toBeNull()
    })
})
