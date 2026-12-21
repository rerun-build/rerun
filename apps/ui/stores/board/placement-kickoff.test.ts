import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const actions = vi.hoisted(() => ({ startKickoffAction: vi.fn(), createAgentWithSetupAction: vi.fn(), claimSpaceAction: vi.fn(), track: vi.fn() }))

vi.mock('@/app/api/_actions/chat.actions', () => ({ startKickoffAction: actions.startKickoffAction }))
vi.mock('@/app/api/_actions/agent.actions', () => ({ deleteAgentAction: vi.fn(), duplicateAgentAction: vi.fn(), moveAgentAction: vi.fn(), renameAgentAction: vi.fn() }))
vi.mock('@/app/api/_actions/services.actions', () => ({ createAgentWithSetupAction: actions.createAgentWithSetupAction }))
vi.mock('@/app/api/_actions/session.actions', () => ({ fetchSessionActiveRun: vi.fn() }))
vi.mock('@/app/api/_actions/space.actions', () => ({ claimSpaceAction: actions.claimSpaceAction, deleteSpaceAction: vi.fn(), renameSpaceAction: vi.fn() }))
vi.mock('@/app/api/_actions/agent-share.actions', () => ({ installSharedAgentAction: vi.fn() }))
vi.mock('@/app/api/_actions/template.actions', () => ({ installTemplateAction: vi.fn() }))
vi.mock('@/lib/confetti', () => ({ fireRerunConfetti: vi.fn() }))
vi.mock('@rerun/analytics/client', () => ({ track: actions.track }))
vi.mock('@/supabase/client', async () => {
    const { fakeSupabase } = await import('@/test/supabase-fake')
    const fake = fakeSupabase()
    return { createClient: () => fake.client }
})

import { useBoardStore } from '../board.store'

const INITIAL = useBoardStore.getState()

beforeEach(() => {
    vi.clearAllMocks()
    useBoardStore.setState(INITIAL, true)
})

describe('kickoff of a coworker created right after another one', () => {
    const storage = new Map<string, string>()
    type Kickoff = { ok: true; sessionId: string; runId: string } | { ok: false; error: string; agentGone: boolean }

    beforeEach(() => {
        storage.clear()
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => void storage.set(key, value),
            removeItem: (key: string) => void storage.delete(key),
        })
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    const flush = () => new Promise(resolve => setTimeout(resolve, 0))

    function deferredKickoffs() {
        const answers = new Map<string, (result: Kickoff) => void>()
        actions.startKickoffAction.mockImplementation((agentId: string) => new Promise<Kickoff>(resolve => answers.set(agentId, resolve)))
        return (agentId: string, result: Kickoff) => answers.get(agentId)!(result)
    }

    function openedSessions() {
        const opened: unknown[] = []
        useBoardStore.subscribe((state, previous) => {
            if (state.pendingOpenSession && state.pendingOpenSession !== previous.pendingOpenSession) opened.push(state.pendingOpenSession)
        })
        return opened
    }

    it('sends each kickoff and opens each panel on its own conversation', async () => {
        const answer = deferredKickoffs()
        const opened = openedSessions()

        useBoardStore.getState().finalizeAgentCreation('gig', undefined, 'You are Gig Applier')
        useBoardStore.getState().finalizeAgentCreation('tracker', undefined, 'You are Tracker')
        answer('gig', { ok: true, sessionId: 'gig-session', runId: 'gig-run' })
        answer('tracker', { ok: true, sessionId: 'tracker-session', runId: 'tracker-run' })
        await flush()

        expect(actions.startKickoffAction.mock.calls).toEqual([
            ['gig', { kickoff: 'You are Gig Applier', description: undefined }],
            ['tracker', { kickoff: 'You are Tracker', description: undefined }],
        ])
        expect(opened).toEqual([
            { agentId: 'gig', sessionId: 'gig-session', runId: 'gig-run' },
            { agentId: 'tracker', sessionId: 'tracker-session', runId: 'tracker-run' },
        ])
        expect(storage.get('rerun:pending-kickoffs')).toBeUndefined()
    })

    it('has a coworker created with only a name speak first, and parks that until it is sent', async () => {
        const answer = deferredKickoffs()
        useBoardStore.getState().finalizeAgentCreation('ada', undefined, undefined, 'Ada')
        expect(JSON.parse(storage.get('rerun:pending-kickoffs')!)).toEqual({ ada: { introName: 'Ada' } })
        answer('ada', { ok: true, sessionId: 'ada-session', runId: 'ada-run' })
        await flush()

        expect(actions.startKickoffAction.mock.calls).toEqual([['ada', { introName: 'Ada' }]])
        expect(useBoardStore.getState().pendingOpenSession).toEqual({ agentId: 'ada', sessionId: 'ada-session', runId: 'ada-run' })
    })

    it('sends a kickoff once when the wizard and the boot replay ask for it together', async () => {
        const answer = deferredKickoffs()
        useBoardStore.getState().finalizeAgentCreation('gig', undefined, 'You are Gig Applier')
        const replay = useBoardStore.getState().sendPendingKickoff()
        answer('gig', { ok: true, sessionId: 'gig-session', runId: 'gig-run' })

        expect(await replay).toEqual({ agentId: 'gig', sessionId: 'gig-session' })
        expect(actions.startKickoffAction).toHaveBeenCalledTimes(1)
    })

    it('replays at boot every kickoff still parked, and keeps the one that failed on a transient error', async () => {
        storage.set('rerun:pending-kickoffs', JSON.stringify({ gig: { kickoff: 'Gig brief' }, tracker: { kickoff: 'Tracker brief' } }))
        const answer = deferredKickoffs()
        const replay = useBoardStore.getState().sendPendingKickoff()
        answer('gig', { ok: false, error: 'engine unreachable', agentGone: false })
        answer('tracker', { ok: true, sessionId: 'tracker-session', runId: 'tracker-run' })

        expect(await replay).toEqual({ agentId: 'tracker', sessionId: 'tracker-session' })
        expect(JSON.parse(storage.get('rerun:pending-kickoffs')!)).toEqual({ gig: { kickoff: 'Gig brief' } })
        expect(useBoardStore.getState().pendingOpenSession).toEqual({ agentId: 'tracker', sessionId: 'tracker-session', runId: 'tracker-run' })
    })

    it('opens at boot the conversation of the coworker it selects, whichever kickoff answers last', async () => {
        storage.set('rerun:pending-kickoffs', JSON.stringify({ gig: { kickoff: 'Gig brief' }, tracker: { kickoff: 'Tracker brief' } }))
        const answer = deferredKickoffs()
        const replay = useBoardStore.getState().sendPendingKickoff()
        answer('tracker', { ok: true, sessionId: 'tracker-session', runId: 'tracker-run' })
        answer('gig', { ok: true, sessionId: 'gig-session', runId: 'gig-run' })

        const selected = await replay
        expect(selected).toEqual({ agentId: 'tracker', sessionId: 'tracker-session' })
        expect(useBoardStore.getState().pendingOpenSession).toEqual({ agentId: 'tracker', sessionId: 'tracker-session', runId: 'tracker-run' })
    })

    describe('a blank coworker created in a workspace without a Box yet', () => {
        function createBlank(active: boolean) {
            actions.claimSpaceAction.mockResolvedValue({ ok: true, spaceId: 'box-1' })
            actions.createAgentWithSetupAction.mockResolvedValue({ ok: true, agentId: 'eve', active, agents: [], checklist: [] })
            useBoardStore.setState({ creationFrame: { boxesOnly: 1 }, spaces: [] })
            useBoardStore.getState().requestCreation({ kind: 'scratch', draft: { name: 'Eve', serviceSlugs: [] } }, { userId: 'user-1', role: 'admin', boxScope: null })
        }

        const runEvents = () => actions.track.mock.calls.filter(([event]) => String(event).startsWith('agent_run'))

        it('speaks first when the plan has a slot for it', async () => {
            actions.startKickoffAction.mockResolvedValue({ ok: true, sessionId: 'eve-session', runId: 'eve-run' })
            createBlank(true)
            await flush()
            await flush()

            expect(actions.startKickoffAction.mock.calls).toEqual([['eve', { introName: 'Eve' }]])
            expect(useBoardStore.getState().selectedAgentId).toBe('eve')
        })

        // RER-1536: switched off at birth for want of a slot, it could not run a first message, and the hub
        // refused it as a coworker gone.
        it('is sent no first message when the plan has no slot for it', async () => {
            createBlank(false)
            await flush()
            await flush()

            expect(actions.startKickoffAction).not.toHaveBeenCalled()
            expect(runEvents()).toEqual([])
            expect(storage.get('rerun:pending-kickoffs')).toBeUndefined()
            expect(useBoardStore.getState().selectedAgentId).toBe('eve')
        })
    })
})
