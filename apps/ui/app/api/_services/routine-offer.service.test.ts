import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createSchedule, getSessionMessages, listSchedules } from '@/lib/engine/client'
import type { StoredNotification } from '@/lib/notifications/inbound'
import { fakeSupabase, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { prependQuote } from '@rerun/contracts'

import { resolveAgentTarget } from './chat.service'
import { decideRoutineOffer, offerRoutineAfterRun, readRoutineOffer, type RoutineOffer } from './routine-offer.service'
import { findWorkspaceEngine } from './workspace-engine.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/engine/client', () => ({ createSchedule: vi.fn(), getSessionMessages: vi.fn(), listSchedules: vi.fn() }))
vi.mock('./workspace-engine.service', () => ({ findWorkspaceEngine: vi.fn() }))
vi.mock('./chat.service', () => ({ resolveAgentTarget: vi.fn() }))

const CONN = { baseUrl: 'http://engine', apiKey: 'k' }
const OFFER: RoutineOffer = { sessionId: 'session-1', request: 'Find 10 founders hiring in Paris', offeredAt: '2026-12-16T09:00:00.000Z' }
const RUN = { event: 'agent.message.completed', kind: 'done', sessionId: 'engine-session-1', metadata: { stepCount: 4, status: 'done', authorId: 'user-1' } } as unknown as StoredNotification

let agentOffer: unknown
let status: string
let claimed: { id: string }[]
let db: FakeSupabase

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    agentOffer = null
    status = 'trialing'
    claimed = [{ id: 'agent-1' }]
    db = fakeSupabase((table, calls) => {
        if (table === 'agents') return writeMethodOf(calls) ? { data: claimed, error: null } : { data: { routine_offer: agentOffer, name: 'Scout' } }
        if (table === 'workspaces') return { data: { subscription_status: status } }
        if (table === 'sessions') return { data: { id: 'session-1', title: 'Founders hiring in Paris' } }
        return undefined
    })
    withServiceRole(db)
    vi.mocked(findWorkspaceEngine).mockResolvedValue({ conn: CONN } as never)
    vi.mocked(listSchedules).mockResolvedValue([])
    vi.mocked(getSessionMessages).mockResolvedValue([
        { id: 'm1', sessionId: 'engine-session-1', role: 'user', contentJson: JSON.stringify('Find 10 founders hiring in Paris'), toolCallsJson: null, createdAt: '2026-12-16T08:59:00.000Z' },
        { id: 'm2', sessionId: 'engine-session-1', role: 'assistant', contentJson: JSON.stringify('Here are 10.'), toolCallsJson: null, createdAt: '2026-12-16T09:00:00.000Z' },
    ] as never)
    vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: CONN, engineAgentId: 'lead-scout' } as never)
    vi.mocked(createSchedule).mockResolvedValue({ slug: 'founders-hiring-in-paris' } as never)
})

const written = () => db.writes('agents').map(write => write.payload as { routine_offer: RoutineOffer })

describe('offerRoutineAfterRun', () => {
    it('offers the first chat run of a trial that did something, with what was asked, in its conversation', async () => {
        await offerRoutineAfterRun(db.client, 7, { id: 'agent-1', engineAgentId: 'lead-scout' }, RUN)
        expect(written()).toEqual([{ routine_offer: expect.objectContaining({ sessionId: 'session-1', request: 'Find 10 founders hiring in Paris' }) }])
        expect(written()[0].routine_offer.decision).toBeUndefined()
    })

    it('offers nothing for a plain reply, outside a trial, or once an offer was made', async () => {
        await offerRoutineAfterRun(db.client, 7, { id: 'agent-1', engineAgentId: 'lead-scout' }, { ...RUN, metadata: { ...RUN.metadata, stepCount: 1 } } as never)
        status = 'active'
        await offerRoutineAfterRun(db.client, 7, { id: 'agent-1', engineAgentId: 'lead-scout' }, RUN)
        status = 'trialing'
        agentOffer = OFFER
        await offerRoutineAfterRun(db.client, 7, { id: 'agent-1', engineAgentId: 'lead-scout' }, RUN)
        expect(written()).toEqual([])
    })

    it('offers nothing for a run someone stopped, nor for one another coworker asked for', async () => {
        await offerRoutineAfterRun(db.client, 7, { id: 'agent-1', engineAgentId: 'lead-scout' }, { ...RUN, metadata: { ...RUN.metadata, status: 'cancelled' } } as never)
        await offerRoutineAfterRun(db.client, 7, { id: 'agent-1', engineAgentId: 'lead-scout' }, { ...RUN, metadata: { stepCount: 4, status: 'done' } } as never)
        expect(written()).toEqual([])
        expect(getSessionMessages).not.toHaveBeenCalled()
    })

    it.each([
        ['an install guide', '<agent_install agent="Scout">\nConnect LinkedIn, then say hello.\n</agent_install>'],
        ['the cue that has a new coworker speak first', '[[coworker:intro]]'],
        ['the start of the Chief of Staff', '[[foreman:start]]'],
        ['a message with nothing written', '   '],
    ])('leaves the coworker free for its next mission after %s', async (_what, text) => {
        vi.mocked(getSessionMessages).mockResolvedValue([{ id: 'm1', sessionId: 'engine-session-1', role: 'user', contentJson: JSON.stringify(text), toolCallsJson: null, createdAt: '2026-12-16T08:59:00.000Z' }] as never)
        await offerRoutineAfterRun(db.client, 7, { id: 'agent-1', engineAgentId: 'lead-scout' }, RUN)
        expect(written()).toEqual([])
    })

    it('keeps the words of the person, without the passage they quoted', async () => {
        vi.mocked(getSessionMessages).mockResolvedValue([{ id: 'm1', sessionId: 'engine-session-1', role: 'user', contentJson: JSON.stringify(prependQuote('Find 10 more in Lyon', { from: 'Scout', messageId: 'm0', text: 'Here are 10.' })), toolCallsJson: null, createdAt: '2026-12-16T08:59:00.000Z' }] as never)
        await offerRoutineAfterRun(db.client, 7, { id: 'agent-1', engineAgentId: 'lead-scout' }, RUN)
        expect(written()[0].routine_offer.request).toBe('Find 10 more in Lyon')
    })

    it('marks a coworker that already has a routine, so it is never asked again', async () => {
        vi.mocked(listSchedules).mockResolvedValue([{ slug: 'daily' }] as never)
        await offerRoutineAfterRun(db.client, 7, { id: 'agent-1', engineAgentId: 'lead-scout' }, RUN)
        expect(written()[0].routine_offer).toMatchObject({ decision: 'not_needed' })
        expect(getSessionMessages).not.toHaveBeenCalled()
    })
})

describe('the offer of a conversation', () => {
    it('shows only in the conversation the mission ran in, until it is answered', async () => {
        agentOffer = OFFER
        expect(await readRoutineOffer('agent-1', 'session-1')).toEqual({ coworkerName: 'Scout' })
        expect(await readRoutineOffer('agent-1', 'session-2')).toBeNull()
        agentOffer = { ...OFFER, decision: 'dismissed' }
        expect(await readRoutineOffer('agent-1', 'session-1')).toBeNull()
    })

    it('makes the routine every morning at 8 in the person\'s time, named after the conversation', async () => {
        agentOffer = OFFER
        expect(await decideRoutineOffer('agent-1', 'session-1', 'create', { timezone: 'Europe/Paris' })).toEqual({ slug: 'founders-hiring-in-paris' })
        expect(createSchedule).toHaveBeenCalledWith(CONN, 'lead-scout', { name: 'Founders hiring in Paris', body: OFFER.request, cron: '0 8 * * *', timezone: 'Europe/Paris' })
        expect(written()[0].routine_offer).toMatchObject({ decision: 'created' })
    })

    it('makes it once when two clicks race, and gives the offer back if the routine could not be made', async () => {
        agentOffer = OFFER
        claimed = []
        expect(await decideRoutineOffer('agent-1', 'session-1', 'create', { timezone: 'UTC' })).toBeNull()
        expect(createSchedule).not.toHaveBeenCalled()

        claimed = [{ id: 'agent-1' }]
        vi.mocked(createSchedule).mockRejectedValueOnce(new Error('engine down'))
        await expect(decideRoutineOffer('agent-1', 'session-1', 'create', { timezone: 'UTC' })).rejects.toThrow('engine down')
        expect(written().at(-1)?.routine_offer).toEqual(OFFER)
    })

    it('is answered only from the conversation it was offered in', async () => {
        agentOffer = OFFER
        expect(await decideRoutineOffer('agent-1', 'session-2', 'dismiss', { timezone: 'UTC' })).toBeNull()
        expect(await decideRoutineOffer('agent-1', 'session-2', 'create', { timezone: 'UTC' })).toBeNull()
        expect(written()).toEqual([])
        expect(createSchedule).not.toHaveBeenCalled()
    })

    it('puts the offer away on "Not now", making nothing', async () => {
        agentOffer = OFFER
        expect(await decideRoutineOffer('agent-1', 'session-1', 'dismiss', { timezone: 'UTC' })).toEqual({ slug: null })
        expect(createSchedule).not.toHaveBeenCalled()
        expect(written()[0].routine_offer).toMatchObject({ decision: 'dismissed' })
    })
})
