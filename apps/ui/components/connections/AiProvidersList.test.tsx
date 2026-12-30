// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoxBackupModels, BoxConnection } from '@/lib/engine/types'
import type { AddableProvider, RerunCredit } from '@/lib/engine/ai-sources'
import { TooltipProvider } from '@/components/ui/tooltip'

vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null, role: 'admin' }) }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({ useWorkspaceConnections: () => ({}) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))

const { AiProvidersAside, AiSectionBody } = await import('./AiProvidersList')

function connection(id: string, name: string, provider: BoxConnection['provider'], models: string[]): BoxConnection {
    return { id, name, provider, models, extraModels: [], createdAt: '2026-01-01T00:00:00.000Z', connected: true, credentialRejected: false, planLimits: null, cliModels: null, providerModels: null, discoveredModels: null, customHeaders: [] }
}

const RERUN = connection('rerun', 'Rerun', 'rerun', ['rerun-max'])
const CLAUDE = connection('claude', 'Claude', 'claude', ['claude-opus-5-5'])
const CREDIT = { budgetMicros: 10, usedMicros: 4, percent: 40, resetAt: null, paused: false } as unknown as RerunCredit
const BACKUPS: BoxBackupModels = { backups: [], rerunCreditLastResort: false }
const KEYS: AddableProvider[] = ['anthropic', 'openai', 'custom']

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

const render = (node: ReactNode) => act(() => root.render(createElement(TooltipProvider, null, node)))

function body(section: 'models' | 'plans' | 'keys', onAdd?: (provider: AddableProvider) => void, readOnlyReason?: string, claude: Partial<BoxConnection> = {}) {
    return createElement(AiSectionBody, {
        section,
        connections: [RERUN, { ...CLAUDE, ...claude }],
        current: { connectionId: 'claude', model: 'claude-opus-5-5' },
        credit: CREDIT,
        backups: BACKUPS,
        readOnlyReason,
        onAdd,
        plans: ['claude', 'codex'],
        keys: KEYS,
        onOpen: vi.fn(),
        onPickDefault: vi.fn(),
        onSaveBackups: vi.fn(),
    })
}

const buttonWith = (text: string) => {
    const found = [...container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.includes(text))
    if (!found) throw new Error(`no button with "${text}"`)
    return found
}

describe('AiSectionBody', () => {
    it('offers one tile per provider, and a click opens that provider', () => {
        const onAdd = vi.fn()
        render(body('keys', onAdd))
        expect(container.textContent).toContain('Add API key')
        act(() => buttonWith('OpenAI').click())
        expect(onAdd).toHaveBeenCalledWith('openai')
        act(() => buttonWith('Custom endpoint').click())
        expect(onAdd).toHaveBeenLastCalledWith('custom')
    })

    it('lists the subscriptions already connected above the tiles', () => {
        render(body('plans', vi.fn()))
        expect(container.textContent).toContain('Claude')
        expect(container.textContent).toContain('Add subscription')
    })

    it('keeps the tiles in sight but disabled for a member', () => {
        const onAdd = vi.fn()
        render(body('keys', onAdd, 'Only an admin can change the AI providers'))
        const tile = buttonWith('Anthropic')
        expect(tile.disabled).toBe(true)
        act(() => tile.click())
        expect(onAdd).not.toHaveBeenCalled()
    })

    it('shows the plan notice instead of the tiles for a workspace with no plan', () => {
        render(body('keys'))
        expect(container.textContent).not.toContain('Add API key')
        expect(container.textContent).toContain('connect your own Claude plan')
    })

    it('puts the default model, the backups and the last resort under Routing', () => {
        render(body('models', vi.fn()))
        expect(container.textContent).toContain('Default model')
        expect(container.textContent).toContain('Add backup')
        expect(container.textContent).toContain('Last resort')
    })

    const billingLink = () => container.querySelector('a[href="https://claude.ai/settings/billing"]')

    // RER-2009: signing in again changes nothing for a plan that ended.
    it('renews the plan of the default model rather than sign in again when it ended', () => {
        render(body('models', vi.fn(), undefined, { credentialRejected: true, planEnded: true }))
        expect(billingLink()?.textContent).toContain('Renew on claude.ai')
        expect(container.textContent).not.toContain('Sign in again')
    })

    it('signs in again when the sign-in of the default model was turned away', () => {
        render(body('models', vi.fn(), undefined, { credentialRejected: true }))
        expect(buttonWith('Sign in again')).toBeDefined()
        expect(billingLink()).toBeNull()
    })
})

describe('AiProvidersAside', () => {
    const aside = (credit: RerunCredit, onSelect = vi.fn()) => <AiProvidersAside active="models" onSelect={onSelect} connections={[RERUN, CLAUDE]} credit={credit}>{null}</AiProvidersAside>

    it('opens the Rerun credit from the foot of the menu', () => {
        const onSelect = vi.fn()
        render(aside(CREDIT, onSelect))
        act(() => buttonWith('40%').click())
        expect(onSelect).toHaveBeenCalledWith('included')
    })

    const tabs = () => [...container.querySelectorAll('[role="tab"]')].map(tab => tab.textContent)

    it('names the Rerun tab of a phone after the brand, whatever its credit says', () => {
        render(aside(CREDIT))
        expect(tabs()).toEqual(['Routing', 'Subscriptions', 'API keys', 'Rerun'])
    })

    it('leaves Rerun out when an organization gave the workspace no credit', () => {
        render(aside({ ...(CREDIT as object), managed: true, none: true } as unknown as RerunCredit))
        expect(container.textContent).not.toContain('40%')
        expect(tabs()).toEqual(['Routing', 'Subscriptions', 'API keys'])
    })
})
