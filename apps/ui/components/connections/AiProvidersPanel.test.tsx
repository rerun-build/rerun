// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoxConnection } from '@/lib/engine/types'
import type { RerunCredit } from '@/lib/engine/ai-sources'
import { TooltipProvider } from '@/components/ui/tooltip'

function connection(id: string, name: string, provider: BoxConnection['provider'], models: string[]): BoxConnection {
    return { id, name, provider, models, extraModels: [], createdAt: '2026-01-01T00:00:00.000Z', connected: true, credentialRejected: false, planLimits: null, cliModels: null, providerModels: null, discoveredModels: null, customHeaders: [] }
}

const state = vi.hoisted(() => ({ credit: { usedMicros: 4, budgetMicros: 10, resetAt: null, percent: 40, paused: false } as RerunCredit }))

vi.mock('@/supabase/session/SessionProvider', () => ({ useIsWorkspaceAdmin: () => true, useSession: () => ({ workspace: null }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/hooks/useRerunCredit', () => ({ useRerunCredit: () => state.credit }))
vi.mock('@/app/api/_actions/workspace-connection.actions', () => ({ enableSmartRoutingForAllAction: vi.fn() }))
// The slide between pages waits on an exit animation that never ends outside a browser.
vi.mock('@/components/ui/panel-steps', () => ({ PanelSteps: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/connections/NoPlanNotice', () => ({ NoPlanNotice: () => null, useNeedsPlanToConnect: () => false, useClaudePlanOffered: () => true }))
vi.mock('@/hooks/useWorkspaceConnections', () => {
    const done = async () => ({ success: true })
    return {
        useWorkspaceConnections: () => ({
            connections: [connection('rerun', 'Rerun', 'rerun', ['rerun-max']), connection('claude', 'Claude', 'claude', ['claude-opus-5-5'])],
            boxDefault: null,
            backups: { backups: [], rerunCreditLastResort: false },
            opencodeOffered: false,
            customOffered: true,
            grokOffered: false,
            loading: false,
            create: done,
            update: done,
            updateKeys: done,
            signedIn: async () => null,
            remove: done,
            setDefault: done,
            setBackups: done,
        }),
    }
})

const { AiProvidersPanel } = await import('./AiProvidersPanel')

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
    state.credit = { usedMicros: 4, budgetMicros: 10, resetAt: null, percent: 40, paused: false }
})

// The header's title needs a dialog around it: a closed root gives it one without opening anything.
const render = (node: ReactNode) =>
    act(() =>
        root.render(
            <TooltipProvider>
                <DialogPrimitive.Root open={false}>{node}</DialogPrimitive.Root>
            </TooltipProvider>
        )
    )

const menuItem = (label: string) => {
    const found = [...container.querySelectorAll<HTMLButtonElement>('nav button')].find(button => button.textContent?.includes(label))
    if (!found) throw new Error(`no menu item "${label}"`)
    return found
}
// The label alone, without the count of connections beside it.
const current = () => container.querySelector('nav [aria-current="page"] .truncate')?.textContent

describe('AiProvidersPanel', () => {
    it('opens on the section a shortcut asks for', () => {
        const consumed = vi.fn()
        render(<AiProvidersPanel initialSection="keys" onInitialSectionConsumed={consumed} />)
        expect(current()).toBe('API keys')
        expect(container.textContent).toContain('Add API key')
        expect(consumed).toHaveBeenCalled()
    })

    it('shows in the menu where a form opened from a link lives, and goes back there', () => {
        render(<AiProvidersPanel initialAddProvider="anthropic" />)
        expect(current()).toBe('API keys')
        act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Back to AI providers"]')!.click())
        expect(current()).toBe('API keys')
        expect(container.textContent).toContain('Add API key')
    })

    it('goes back to the section of a connection opened from another one', () => {
        render(<AiProvidersPanel initialConnection={{ connectionId: 'claude', reconnect: false }} />)
        expect(current()).toBe('Subscriptions')
        act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Back to AI providers"]')!.click())
        expect(current()).toBe('Subscriptions')
    })

    it('titles the Rerun page with what its credit really is', () => {
        state.credit = { usedMicros: 0, budgetMicros: 0, resetAt: null, percent: 0, paused: false, none: true }
        render(<AiProvidersPanel />)
        act(() => [...container.querySelectorAll<HTMLButtonElement>('nav button')].at(-1)!.click())
        expect(container.textContent).toContain('Not included in your plan')
        expect(container.textContent).not.toContain('The credits that come with your plan')
    })

    it('moves to the section picked in the menu from a page opened below another', () => {
        render(<AiProvidersPanel initialConnection={{ connectionId: 'claude', reconnect: false }} />)
        act(() => menuItem('Routing').click())
        expect(current()).toBe('Routing')
        expect(container.textContent).toContain('Default model')
    })
})
