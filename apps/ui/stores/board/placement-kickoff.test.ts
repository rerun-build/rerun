import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const actions = vi.hoisted(() => ({ startKickoffAction: vi.fn() }))

vi.mock('@/app/api/_actions/chat.actions', () => ({ startKickoffAction: actions.startKickoffAction }))
vi.mock('@/app/api/_actions/agent.actions', () => ({ deleteAgentAction: vi.fn(), duplicateAgentAction: vi.fn(), moveAgentAction: vi.fn(), renameAgentAction: vi.fn() }))
vi.mock('@/app/api/_actions/services.actions', () => ({ createAgentWithSetupAction: vi.fn() }))
vi.mock('@/app/api/_actions/session.actions', () => ({ fetchSessionActiveRun: vi.fn() }))
vi.mock('@/app/api/_actions/space.actions', () => ({ claimSpaceAction: vi.fn(), deleteSpaceAction: vi.fn(), renameSpaceAction: vi.fn() }))
vi.mock('@/app/api/_actions/agent-share.actions', () => ({ installSharedAgentAction: vi.fn() }))
vi.mock('@/app/api/_actions/template.actions', () => ({ installTemplateAction: vi.fn() }))
vi.mock('@/lib/confetti', () => ({ fireRerunConfetti: vi.fn() }))
vi.mock('@rerun/analytics/client', () => ({ track: vi.fn() }))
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
})
