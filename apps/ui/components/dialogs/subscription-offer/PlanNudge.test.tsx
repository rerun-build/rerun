// @vitest-environment happy-dom
import { PLAN_NUDGE_ACTIVE_MINUTES, RERUN_CONNECTION_ID } from '@rerun/contracts'
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type DialogProps = { open: boolean; plans: string[]; onConnect: (plan: string) => void; onApiKey: () => void; onLater: () => void }

const RERUN = { id: RERUN_CONNECTION_ID, provider: 'rerun', name: 'Rerun', connected: true }

const nudge = vi.hoisted(() => ({
    dialog: null as DialogProps | null,
    connections: [] as { id: string; provider: string; name: string; connected: boolean }[],
    loading: false,
    grokOffered: true,
    antigravityOffered: false,
    kimiOffered: false,
    claudePlanOffered: true,
    admin: true,
    needsPlan: false,
    workspace: { id: 7, onboarded_at: '2026-12-01T00:00:00Z' } as { id: number; onboarded_at: string | null },
    answers: {} as unknown,
    minutes: { activeMinutes: 0, sessionMinutes: 0, at: 0 },
    settings: { addAiProvider: vi.fn(), openAiProviders: vi.fn() },
    record: vi.fn(async () => ({ shownAt: ['2026-12-15T12:00:00Z'], recorded: true })),
    // What the list reads once the pop-in is due, as another tab or device may have changed it.
    refreshed: null as { id: string; provider: string; name: string; connected: boolean }[] | null,
    refreshAnswers: vi.fn(),
    track: vi.fn(),
}))

vi.mock('@rerun/cloud/edition', () => ({ RERUN_CLOUD: true }))
vi.mock('@rerun/analytics/client', () => ({ track: nudge.track }))
vi.mock('./PlanNudgeDialog', () => ({
    PlanNudgeDialog: (props: DialogProps) => {
        nudge.dialog = props
        return null
    },
}))
vi.mock('@/hooks/useActiveMinutes', () => ({ useActiveMinutes: () => nudge.minutes }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({
    useWorkspaceConnections: () => ({ connections: nudge.connections, loading: nudge.loading, opencodeOffered: false, grokOffered: nudge.grokOffered, antigravityOffered: nudge.antigravityOffered, kimiOffered: nudge.kimiOffered }),
    refreshWorkspaceConnections: async () => {
        if (nudge.refreshed) nudge.connections = nudge.refreshed
    },
}))
vi.mock('@/components/connections/NoPlanNotice', () => ({ useClaudePlanOffered: () => nudge.claudePlanOffered, useNeedsPlanToConnect: () => nudge.needsPlan }))
vi.mock('@/supabase/session/SessionProvider', () => ({
    useSession: () => ({ workspace: nudge.workspace, workspaceAnswers: nudge.answers, refreshWorkspaceAnswers: nudge.refreshAnswers }),
}))
vi.mock('@/hooks/useCan', () => ({ useCan: () => nudge.admin }))
vi.mock('@/stores/workspace-settings.store', () => ({ useWorkspaceSettingsStore: { getState: () => nudge.settings } }))
vi.mock('@/app/api/_actions/foreman-subscription-offer.actions', () => ({ recordPlanNudgeShownAction: nudge.record }))

const { PlanNudge } = await import('./PlanNudge')

// Lets the connections be read again and the show be kept before the dialog is looked at.
async function render(): Promise<DialogProps | null> {
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(createElement(StrictMode, null, createElement(PlanNudge))))
    await act(async () => {})
    return nudge.dialog
}

const due = { activeMinutes: PLAN_NUDGE_ACTIVE_MINUTES, sessionMinutes: 2, at: Date.parse('2026-12-15T12:00:00Z') }

describe('PlanNudge', async () => {
    beforeEach(() => {
        vi.clearAllMocks()
        document.body.innerHTML = ''
        Object.assign(nudge, { dialog: null, connections: [RERUN], refreshed: null, loading: false, grokOffered: true, antigravityOffered: false, kimiOffered: false, claudePlanOffered: true, admin: true, needsPlan: false, answers: {}, minutes: due })
        nudge.workspace = { id: 7, onboarded_at: '2026-12-01T00:00:00Z' }
    })

    it('offers a Google AI plan on a machine that runs it', async () => {
        nudge.antigravityOffered = true
        expect((await render())!.plans).toEqual(['claude', 'codex', 'grok', 'antigravity'])
    })

    it('offers a Kimi Code plan on a machine that runs it', async () => {
        nudge.kimiOffered = true
        expect((await render())!.plans).toEqual(['claude', 'codex', 'grok', 'kimi'])
    })

    it('opens once the active minutes are reached, and keeps it on the workspace', async () => {
        const dialog = (await render())!
        expect(dialog.open).toBe(true)
        expect(dialog.plans).toEqual(['claude', 'codex', 'grok'])
        expect(nudge.record).toHaveBeenCalledOnce()
        expect(nudge.track).toHaveBeenCalledWith('plan_nudge_shown', { show: 1, plans: ['claude', 'codex', 'grok'] })
    })

    it('waits for the minutes', async () => {
        nudge.minutes = { ...due, activeMinutes: PLAN_NUDGE_ACTIVE_MINUTES - 1 }
        expect((await render())!.open).toBe(false)
        expect(nudge.record).not.toHaveBeenCalled()
    })

    it('opens nothing when another tab or device already had the show', async () => {
        nudge.record.mockResolvedValueOnce({ shownAt: ['2026-12-15T11:59:00Z'], recorded: false })
        expect((await render())!.open).toBe(false)
        expect(nudge.track).not.toHaveBeenCalledWith('plan_nudge_shown', expect.anything())
        expect(nudge.refreshAnswers).toHaveBeenCalled()
    })

    it('reads the connections again before opening', async () => {
        nudge.refreshed = [RERUN, { id: 'c1', provider: 'claude', name: 'Claude', connected: true }]
        expect((await render())!.open).toBe(false)
        expect(nudge.record).not.toHaveBeenCalled()
    })

    it('never opens on a workspace with its own plan or key', async () => {
        nudge.connections = [RERUN, { id: 'c1', provider: 'codex', name: 'ChatGPT', connected: true }]
        expect((await render())!.open).toBe(false)
    })

    it('never opens while the machine has not answered', async () => {
        nudge.connections = []
        expect((await render())!.open).toBe(false)
    })

    it('leaves Claude out of a restricted lifetime workspace', async () => {
        nudge.claudePlanOffered = false
        expect((await render())!.plans).toEqual(['codex', 'grok'])
    })

    it('shows nothing to a member, before the onboarding ends, or to a workspace that cannot connect a plan', async () => {
        nudge.admin = false
        expect(await render()).toBeNull()
        Object.assign(nudge, { admin: true, needsPlan: true })
        expect(await render()).toBeNull()
        nudge.needsPlan = false
        nudge.workspace = { id: 7, onboarded_at: null }
        expect(await render()).toBeNull()
    })

    it('stops after the one return', async () => {
        nudge.answers = { foreman: { subscriptionOffer: { nudgeShownAt: ['2026-01-01T00:00:00Z', '2026-01-05T00:00:00Z'] } } }
        expect((await render())!.open).toBe(false)
    })

    it('waits for another dialog to close', async () => {
        const other = document.createElement('div')
        other.setAttribute('role', 'dialog')
        document.body.append(other)
        expect((await render())!.open).toBe(false)
    })

    it('opens AI providers on the plan picked, and on the API keys for a key', async () => {
        const dialog = (await render())!
        act(() => dialog.onConnect('codex'))
        expect(nudge.settings.addAiProvider).toHaveBeenCalledWith('codex')
        expect(nudge.track).toHaveBeenCalledWith('connection_cta_clicked', { source: 'plan_nudge_codex' })
        expect(nudge.dialog!.open).toBe(false)
        act(() => nudge.dialog!.onApiKey())
        expect(nudge.settings.openAiProviders).toHaveBeenCalledWith('keys')
    })

    it('closes on Later and does not reopen in the same visit', async () => {
        await render()
        act(() => nudge.dialog!.onLater())
        expect(nudge.track).toHaveBeenCalledWith('plan_nudge_later', { show: 1 })
        expect(nudge.dialog!.open).toBe(false)
        expect(nudge.record).toHaveBeenCalledOnce()
    })
})
