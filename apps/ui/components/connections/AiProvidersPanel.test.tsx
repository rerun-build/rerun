// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dayAndMonth } from '@rerun/i18n/format'
import type { BoxConnection } from '@/lib/engine/types'
import type { RerunCredit } from '@/lib/engine/ai-sources'
import { TooltipProvider } from '@/components/ui/tooltip'

function connection(id: string, name: string, provider: BoxConnection['provider'], models: string[]): BoxConnection {
    return { id, name, provider, models, extraModels: [], createdAt: '2026-01-01T00:00:00.000Z', connected: true, credentialRejected: false, planLimits: null, cliModels: null, providerModels: null, discoveredModels: null, customHeaders: [] }
}

const state = vi.hoisted(() => ({ claude: {} as Partial<BoxConnection>, credit: { usedMicros: 4, budgetMicros: 10, resetAt: null, percent: 40, paused: false } as RerunCredit, extra: [] as BoxConnection[] }))

vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null, role: 'admin' }) }))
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
            connections: [connection('rerun', 'Rerun', 'rerun', ['rerun-max']), { ...connection('claude', 'Claude', 'claude', ['claude-opus-5-5']), ...state.claude }, ...state.extra],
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
    state.extra = []
    state.claude = {}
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

    // RER-2009: signing in again with the same account fails the same way.
    it('says a plan that ended is to renew, on Claude\'s own billing page', () => {
        state.claude = { credentialRejected: true, planEnded: true }
        render(<AiProvidersPanel initialConnection={{ connectionId: 'claude', reconnect: false }} />)
        expect(container.textContent).toContain('No active plan')
        expect(container.textContent).not.toContain('Sign in again')
        expect(container.textContent).not.toContain('sign-in was rejected')
        expect(container.querySelector('a[href="https://claude.ai/settings/billing"]')).not.toBeNull()
    })

    it('keeps asking for a sign-in when the sign-in was turned away', () => {
        state.claude = { credentialRejected: true }
        render(<AiProvidersPanel initialConnection={{ connectionId: 'claude', reconnect: false }} />)
        expect(container.textContent).toContain('sign-in was rejected')
        expect(container.querySelector('a[href="https://claude.ai/settings/billing"]')).toBeNull()
    })

    // RER-2097: Claude ends a sign-in after about a month, and every routine on it with it.
    it('asks to sign in again in the last days of a sign-in that still works, not before', () => {
        const endingIn = (days: number) => ({ signInEndsAt: new Date(Date.now() + days * 86_400_000).toISOString() })
        state.claude = endingIn(4)
        render(<AiProvidersPanel key="early" initialConnection={{ connectionId: 'claude', reconnect: false }} />)
        expect(container.textContent).toContain('Ready')
        expect(container.textContent).not.toContain('Sign in again')

        const ending = endingIn(2)
        state.claude = ending
        render(<AiProvidersPanel key="ending" initialConnection={{ connectionId: 'claude', reconnect: true }} />)
        expect(container.textContent).toContain(`This sign-in ends around ${dayAndMonth(ending.signInEndsAt, 'en')}.`)
        expect(container.textContent).not.toContain('sign-in was rejected')
        expect(container.textContent).not.toContain('Ready')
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

    it('warns once on a Google AI plan, connected or turned away, and leads to the Google API key', () => {
        const plan = { ...connection('agy', 'Google AI', 'antigravity', ['agy/gemini-4-hydrogen']), accountTier: { id: 'g1-pro-tier', name: 'Google AI Pro' } }
        const warnings = () => container.textContent!.split('Google can suspend your Antigravity access').length - 1
        state.extra = [plan]
        render(<AiProvidersPanel key="connected" initialConnection={{ connectionId: 'agy', reconnect: false }} />)
        expect(warnings()).toBe(1)

        state.extra = [{ ...plan, credentialRejected: true }]
        render(<AiProvidersPanel key="rejected" initialConnection={{ connectionId: 'agy', reconnect: false }} />)
        expect(warnings()).toBe(1)
        act(() => [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Use an API key')!.click())
        expect(current()).toBe('API keys')
        expect(warnings()).toBe(0)
    })
})
