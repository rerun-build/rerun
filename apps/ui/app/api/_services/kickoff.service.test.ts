import { COWORKER_INTRO_MARKER } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, type FakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

// The first message of a coworker just created: its brief, its description reformulated, or, with
// neither, the hidden cue that has it introduce itself.

const mocks = vi.hoisted(() => ({
    chat: vi.fn(),
    createSessionRow: vi.fn(async () => 'session-1'),
    generateSessionTitle: vi.fn(async () => 'A title'),
    supportsCoworkerIntro: vi.fn(async () => true),
}))

vi.mock('@/app/api/_auth/permissions', async () => {
    const access = await import('@/app/api/_auth/access')
    return { personRunParams: async (actor: never) => ({ callableAgentIds: await access.callableEngineAgentIds(actor) }), personRunIn: <T,>(person: T) => person }
})
vi.mock('@/app/api/_auth/access', () => ({
    callableEngineAgentIds: async () => [],
    requireLightSessionActor: async () => ({ kind: 'user', userId: 'user-1', workspaceId: 7 }),
}))
vi.mock('@/app/api/_services/chat.service', () => ({
    resolveAgentTarget: async () => ({ conn: { host: 'engine', workspaceId: 7 }, engineAgentId: 'engine-ada' }),
    createSessionRow: mocks.createSessionRow,
    updateSessionStatus: vi.fn(async () => {}),
}))
vi.mock('@/app/api/_services/notification-audience.service', () => ({ participantIdOf: () => 'user-1', recordSessionParticipant: vi.fn(async () => {}) }))
vi.mock('@/lib/ai/generate-title', () => ({ generateSessionTitle: mocks.generateSessionTitle }))
// The workspace of these tests runs on the Europe route: what reads its content goes there.
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: vi.fn(async () => 'eu'), aiHelperOn: vi.fn(async () => true) }))
vi.mock('@/lib/ai/reformulate-kickoff', () => ({ reformulateKickoff: async (text: string) => `Reformulated: ${text}` }))
vi.mock('@/lib/brand/connection', () => ({ offersTeamRequests: async () => false }))
vi.mock('@/lib/engine/client', () => ({ chat: mocks.chat, supportsCoworkerIntro: mocks.supportsCoworkerIntro }))
vi.mock('@/lib/workspace/features.server', () => ({ turnRulesFor: async () => ({ privateSetup: false }) }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

const { startKickoff } = await import('./kickoff.service')

const AUTHOR = { id: 'user-1', name: 'Ada Lovelace' }

let db: FakeSupabase

function engineAnswers() {
    mocks.chat.mockResolvedValue(new Response('', { headers: { 'x-session-id': 'engine-session', 'x-run-id': 'run-1' } }))
}

describe('startKickoff', () => {
    beforeEach(() => {
        mocks.chat.mockReset()
        mocks.createSessionRow.mockClear()
        mocks.generateSessionTitle.mockClear()
        mocks.supportsCoworkerIntro.mockResolvedValue(true)
        engineAnswers()
        db = withServiceRole(fakeSupabase())
    })

    it('sends the brief as it is, and titles the conversation from it', async () => {
        expect(await startKickoff('ada', { kickoff: 'Sort my inbox' }, AUTHOR)).toEqual({ ok: true, sessionId: 'session-1', runId: 'run-1' })
        expect(mocks.chat).toHaveBeenCalledWith({ host: 'engine', workspaceId: 7 }, 'engine-ada', expect.objectContaining({ message: 'Sort my inbox' }))
        expect(mocks.chat.mock.calls[0][2]).not.toHaveProperty('userLanguage')
        expect(mocks.createSessionRow).toHaveBeenCalledWith('ada', 'engine-session', 'Sort my inbox', null, undefined, 'thread', 'Sort my inbox')
        expect(mocks.generateSessionTitle).toHaveBeenCalledWith('Sort my inbox', 'eu')
    })

    it('has a coworker with no job introduce itself, in the language of the app, under its own name', async () => {
        expect(await startKickoff('ada', { intro: { name: 'Ada', language: 'French' } }, AUTHOR)).toEqual({ ok: true, sessionId: 'session-1', runId: 'run-1' })
        expect(mocks.chat).toHaveBeenCalledWith({ host: 'engine', workspaceId: 7 }, 'engine-ada', expect.objectContaining({ message: COWORKER_INTRO_MARKER, userLanguage: 'French' }))
        expect(mocks.createSessionRow).toHaveBeenCalledWith('ada', 'engine-session', 'Ada', null, undefined, 'thread', null)
        expect(mocks.generateSessionTitle).not.toHaveBeenCalled()
    })

    it('prefers the job to the introduction when it has one', async () => {
        await startKickoff('ada', { description: 'Find leads', intro: { name: 'Ada' } }, AUTHOR)
        expect(mocks.chat).toHaveBeenCalledWith({ host: 'engine', workspaceId: 7 }, 'engine-ada', expect.objectContaining({ message: 'Reformulated: Find leads' }))
    })

    it('leaves the chat of a coworker empty when its engine cannot read the introduction cue', async () => {
        mocks.supportsCoworkerIntro.mockResolvedValue(false)
        expect(await startKickoff('ada', { intro: { name: 'Ada', language: 'French' } }, AUTHOR)).toEqual({ ok: false, error: 'Nothing to send', agentGone: true })
        expect(mocks.chat).not.toHaveBeenCalled()
    })

    it('writes the generated title only on a conversation still named after its brief', async () => {
        await startKickoff('ada', { kickoff: 'Sort my inbox' }, AUTHOR)

        await vi.waitFor(() => expect(db.writes('sessions')).toHaveLength(1))
        const [write] = db.writes('sessions')
        expect(write.payload).toEqual({ title: 'A title' })
        expect(write.filters.filter(call => call.method === 'eq').map(call => call.args)).toEqual([
            ['id', 'session-1'],
            ['title', 'Sort my inbox'],
        ])
    })

    it('keeps the brief as the title when the model writes none', async () => {
        mocks.generateSessionTitle.mockResolvedValueOnce('')
        await startKickoff('ada', { kickoff: 'Sort my inbox' }, AUTHOR)

        await new Promise(resolve => setTimeout(resolve, 0))
        expect(db.writes('sessions')).toEqual([])
    })

    it('sends nothing with neither a job nor an introduction', async () => {
        expect(await startKickoff('ada', {}, AUTHOR)).toEqual({ ok: false, error: 'Nothing to send', agentGone: true })
        expect(mocks.chat).not.toHaveBeenCalled()
    })
})
