// @vitest-environment happy-dom
import { RERUN_CONNECTION_ID } from '@rerun/contracts'
import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type DialogProps = { open: boolean; plans: string[]; onConnect: (plan: string) => void; onLater: () => void }
type AiPlan = { provider: string; installed: boolean; signedIn: boolean }
type Connection = { id: string; provider: string; name: string; connected: boolean }

const RERUN: Connection = { id: RERUN_CONNECTION_ID, provider: 'rerun', name: 'Rerun', connected: true }

const found = vi.hoisted(() => ({
    dialog: null as DialogProps | null,
    plans: [] as AiPlan[],
    desktop: true,
    hasShell: true,
    connections: [] as Connection[],
    loading: false,
    admin: true,
    needsPlan: false,
    claudeOffered: true,
    refreshes: 0,
    workspace: { id: 7, onboarded_at: '2026-12-01T00:00:00Z' } as { id: number; onboarded_at: string | null },
    settings: { addAiProvider: vi.fn() },
    refreshed: null as Connection[] | null,
    track: vi.fn(),
}))

vi.mock('@rerun/cloud/edition', () => ({ RERUN_CLOUD: true }))
vi.mock('@rerun/analytics/client', () => ({ track: found.track }))
vi.mock('@rerun/ui/primitives', () => ({ useClientValue: (fn: () => unknown) => fn() }))
vi.mock('./FoundPlansPairDialog', () => ({
    FoundPlansPairDialog: (props: DialogProps) => {
        found.dialog = props
        return null
    },
}))
vi.mock('@/lib/desktop-shell/client', () => ({
    isDesktopShell: () => found.desktop,
    desktopShell: () => (found.hasShell ? { aiPlans: { get: async () => found.plans } } : null),
}))
// A store like the real one: a read lands as a new list and renders again, even when it is empty.
const listeners = new Set<() => void>()
vi.mock('@/hooks/useWorkspaceConnections', async () => {
    const { useSyncExternalStore } = await import('react')
    const subscribe = (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
    }
    return {
        useWorkspaceConnections: () => ({ connections: useSyncExternalStore(subscribe, () => found.connections), loading: found.loading }),
        refreshWorkspaceConnections: async () => {
            found.refreshes++
            found.connections = found.refreshed ?? [...found.connections]
            for (const listener of listeners) listener()
        },
    }
})
vi.mock('@/components/connections/NoPlanNotice', () => ({ useNeedsPlanToConnect: () => found.needsPlan, useClaudePlanOffered: () => found.claudeOffered }))
vi.mock('@/components/foreman/widgets/SubscriptionOfferCard', () => ({ isOfferedPlan: (plan: string) => ['claude', 'codex', 'grok', 'antigravity', 'opencode'].includes(plan) }))
vi.mock('@/supabase/session/SessionProvider', () => ({
    useSession: () => ({ workspace: found.workspace }),
}))
vi.mock('@/hooks/useCan', () => ({ useCan: () => found.admin }))
vi.mock('@/stores/workspace-settings.store', () => ({ useWorkspaceSettingsStore: { getState: () => found.settings } }))

const { FoundPlans } = await import('./FoundPlansMount')

const roots: Root[] = []

async function render(): Promise<DialogProps | null> {
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    await act(async () => root.render(createElement(StrictMode, null, createElement(FoundPlans))))
    await act(async () => {})
    await act(async () => {})
    return found.dialog
}

const signedIn = (provider: string): AiPlan => ({ provider, installed: true, signedIn: true })

describe('FoundPlans', () => {
    afterEach(() => {
        for (const root of roots.splice(0)) act(() => root.unmount())
    })

    beforeEach(() => {
        vi.clearAllMocks()
        document.body.innerHTML = ''
        localStorage.clear()
        Object.assign(found, {
            dialog: null,
            plans: [signedIn('codex')],
            desktop: true,
            hasShell: true,
            connections: [RERUN],
            loading: false,
            admin: true,
            needsPlan: false,
            claudeOffered: true,
            refreshes: 0,
            refreshed: null,
        })
        found.workspace = { id: 7, onboarded_at: '2026-12-01T00:00:00Z' }
    })

    it('offers the plan found signed in on this computer', async () => {
        const dialog = (await render())!
        expect(dialog.open).toBe(true)
        expect(dialog.plans).toEqual(['codex'])
        expect(found.track).toHaveBeenCalledWith('found_plans_shown', { plans: ['codex'] })
        expect(localStorage.getItem('rerun.foundPlans.seen.7')).toBe('1')
    })

    it('shows nothing outside the desktop app', async () => {
        found.desktop = false
        expect(await render()).toBeNull()
    })

    it('shows nothing without the aiPlans capability', async () => {
        found.hasShell = false
        expect(await render()).toBeNull()
    })

    it('shows nothing to a member, before onboarding, or when the workspace cannot connect a plan', async () => {
        found.admin = false
        expect(await render()).toBeNull()
        Object.assign(found, { admin: true, needsPlan: true })
        expect(await render()).toBeNull()
        Object.assign(found, { needsPlan: false })
        found.workspace = { id: 7, onboarded_at: null }
        expect(await render()).toBeNull()
    })

    it('leaves out a plan already connected, and opens nothing when none is left', async () => {
        found.plans = [signedIn('codex'), signedIn('claude')]
        found.connections = [RERUN, { id: 'c1', provider: 'codex', name: 'ChatGPT', connected: true }]
        expect((await render())!.plans).toEqual(['claude'])
    })

    it('opens nothing when every found plan is already connected', async () => {
        found.connections = [RERUN, { id: 'c1', provider: 'codex', name: 'ChatGPT', connected: true }]
        expect(await render()).toBeNull()
        expect(localStorage.getItem('rerun.foundPlans.seen.7')).toBe('1')
    })

    it('ignores an installed but signed-out CLI', async () => {
        found.plans = [{ provider: 'codex', installed: true, signedIn: false }]
        expect(await render()).toBeNull()
    })

    it('waits for the machine to answer, asking it again only once', async () => {
        // A workspace without a machine answers an empty list every time, a new array each read.
        found.connections = []
        expect(await render()).toBeNull()
        await act(async () => {})
        expect(found.refreshes).toBe(1)
    })

    it('opens once the machine answers', async () => {
        found.connections = []
        found.refreshed = [RERUN]
        expect((await render())!.plans).toEqual(['codex'])
    })

    it('never offers the Claude plan to a workspace that is not offered it', async () => {
        found.claudeOffered = false
        found.plans = [signedIn('claude'), signedIn('codex')]
        expect((await render())!.plans).toEqual(['codex'])
    })

    it('opens nothing when the only plan found is a Claude plan the workspace is not offered', async () => {
        found.claudeOffered = false
        found.plans = [signedIn('claude')]
        expect(await render()).toBeNull()
    })

    it('waits for another dialog to close, then opens the next minute', async () => {
        vi.useFakeTimers()
        try {
            const other = document.createElement('div')
            other.setAttribute('role', 'dialog')
            document.body.append(other)
            expect(await render()).toBeNull()
            other.remove()
            await act(async () => {
                vi.advanceTimersByTime(60_000)
            })
            expect(found.dialog?.open).toBe(true)
        } finally {
            vi.useRealTimers()
        }
    })

    it('does not offer again once seen', async () => {
        localStorage.setItem('rerun.foundPlans.seen.7', '1')
        expect(await render()).toBeNull()
    })

    it('connects the plan picked through AI providers', async () => {
        const dialog = (await render())!
        act(() => dialog.onConnect('codex'))
        expect(found.settings.addAiProvider).toHaveBeenCalledWith('codex')
        expect(found.track).toHaveBeenCalledWith('connection_cta_clicked', { source: 'found_plans_codex' })
        expect(found.dialog!.open).toBe(false)
    })

    it('closes on Not now', async () => {
        await render()
        act(() => found.dialog!.onLater())
        expect(found.track).toHaveBeenCalledWith('found_plans_later', { plans: ['codex'] })
        expect(found.dialog!.open).toBe(false)
    })
})
