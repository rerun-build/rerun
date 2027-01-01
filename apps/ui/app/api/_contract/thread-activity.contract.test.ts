// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { COS, SCOUT, THREAD, engine, resetCoworkerContract, restoreCoworkerContract, state } from './coworker-contract.harness'
import { mobileApi } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { callRoute, expectContract } from '@/test/mobile-contract'

const readActivity = async (id: string) => {
    const { GET } = await import('@/app/api/v1/agents/[id]/threads/activity/route')
    return expectContract(mobileApi.listThreadActivities, await callRoute(GET, mobileApi.listThreadActivities, { params: { id } }))
}

describe("what a coworker is doing in its running threads, in the mobile app", () => {
    beforeEach(() => {
        resetCoworkerContract()
        engine.listLiveRuns.mockResolvedValue([
            { sessionId: 'eng-thread', doing: { phase: 'tool', tool: 'web_search' } },
            { sessionId: 'eng-general', doing: { phase: 'writing' } },
            { sessionId: 'eng-unknown', doing: { phase: 'thinking' } },
        ])
    })
    afterEach(restoreCoworkerContract)

    it('names the running threads by the ids of the list, and nothing else the machine runs', async () => {
        for (const row of state.rows.sessions as { status?: string }[]) row.status = 'working'
        expect(await readActivity(SCOUT)).toEqual({ activities: [{ threadId: THREAD, doing: { phase: 'tool', tool: 'web_search' } }] })
        expect(engine.listLiveRuns).toHaveBeenCalledWith(expect.anything(), 'scout')
    })

    it('leaves the machine alone while no thread runs', async () => {
        expect(await readActivity(SCOUT)).toEqual({ activities: [] })
        expect(engine.listLiveRuns).not.toHaveBeenCalled()
    })

    it("answers only the caller's own conversations with the Chief of Staff", async () => {
        const thread = { agent_id: COS, title: 'Plan', source: 'dashboard', kind: 'thread', status: 'working', archived_at: null }
        state.rows.sessions.push({ ...thread, id: 'cos-mine', engine_session_id: 'eng-mine', owner_user_id: 'user-ada' }, { ...thread, id: 'cos-theirs', engine_session_id: 'eng-theirs', owner_user_id: 'user-bob' })
        engine.listLiveRuns.mockResolvedValue([
            { sessionId: 'eng-mine', doing: { phase: 'thinking' } },
            { sessionId: 'eng-theirs', doing: { phase: 'writing' } },
        ])
        expect(await readActivity(COS)).toEqual({ activities: [{ threadId: 'cos-mine', doing: { phase: 'thinking' } }] })
    })
})
