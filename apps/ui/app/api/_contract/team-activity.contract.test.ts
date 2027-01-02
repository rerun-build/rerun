// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { COS, GENERAL, LEDGER, SCOUT, STRANGER, engine, resetCoworkerContract, restoreCoworkerContract, state } from './coworker-contract.harness'
import { mobileApi, teamActivitiesSchema, type RunDoing } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'

const readTeam = async () => {
    const { GET } = await import('@/app/api/v1/agents/activity/route')
    return expectContract(mobileApi.listTeamActivities, await callRoute(GET, mobileApi.listTeamActivities))
}

const working = (id: string, agentId: string, updatedAt: string, more: object = {}) => ({ id, agent_id: agentId, engine_session_id: `eng-${id}`, title: id, source: 'dashboard', kind: 'thread', status: 'working', archived_at: null, owner_user_id: null, updated_at: updatedAt, ...more })
const live = (runs: Record<string, RunDoing>) => engine.listLiveRuns.mockResolvedValue(Object.entries(runs).map(([sessionId, doing]) => ({ sessionId, doing })))

describe('what each coworker of the list is doing, in the mobile app', () => {
    beforeEach(() => {
        resetCoworkerContract()
        live({})
    })
    afterEach(restoreCoworkerContract)

    it('leaves the machine alone while nobody works', async () => {
        expect(await readTeam()).toEqual({ activities: [] })
        expect(engine.listLiveRuns).not.toHaveBeenCalled()
    })

    it('asks the machine once for every coworker, General included, and names them by the ids of the list', async () => {
        for (const row of state.rows.sessions as { id: string; status: string }[]) if (row.id === GENERAL) row.status = 'working'
        state.rows.sessions.push(working('ledger', LEDGER, '2026-11-18T10:00:00.000Z'), working('elsewhere', STRANGER, '2026-11-18T10:00:00.000Z'))
        live({ 'eng-general': { phase: 'writing' }, 'eng-ledger': { phase: 'tool', tool: 'web_search' }, 'eng-elsewhere': { phase: 'thinking' } })
        const { activities } = teamActivitiesSchema.parse(await readTeam())
        expect(activities).toHaveLength(2)
        expect(activities).toEqual(expect.arrayContaining([{ agentId: SCOUT, doing: { phase: 'writing' } }, { agentId: LEDGER, doing: { phase: 'tool', tool: 'web_search' } }]))
        expect(engine.listLiveRuns.mock.calls).toEqual([[expect.anything()]])
    })

    it('tells the most recent conversation of a coworker that has several at work', async () => {
        state.rows.sessions.push(working('older', SCOUT, '2026-11-18T10:00:00.000Z'), working('newer', SCOUT, '2026-11-18T11:00:00.000Z'))
        live({ 'eng-older': { phase: 'thinking' }, 'eng-newer': { phase: 'writing' } })
        expect(await readTeam()).toEqual({ activities: [{ agentId: SCOUT, doing: { phase: 'writing' } }] })
    })

    it("answers only the caller's own conversations with the Chief of Staff", async () => {
        state.rows.sessions.push(working('theirs', COS, '2026-11-18T11:00:00.000Z', { owner_user_id: 'user-bob' }))
        live({ 'eng-theirs': { phase: 'writing' }, 'eng-mine': { phase: 'thinking' } })
        expect(await readTeam()).toEqual({ activities: [] })
        state.rows.sessions.push(working('mine', COS, '2026-11-18T10:00:00.000Z', { owner_user_id: 'user-ada' }))
        expect(await readTeam()).toEqual({ activities: [{ agentId: COS, doing: { phase: 'thinking' } }] })
    })

    it('says nothing of a coworker in a Box the caller does not reach', async () => {
        state.rows.sessions.push(working('scout', SCOUT, '2026-11-18T10:00:00.000Z'))
        live({ 'eng-scout': { phase: 'writing' } })
        state.rows.spaces = (state.rows.spaces as object[]).map(space => ({ ...space, visibility: 'restricted' }))
        state.ctx = contractContext(state.db!, { role: 'member' })
        expect(await readTeam()).toEqual({ activities: [] })
        expect(engine.listLiveRuns).not.toHaveBeenCalled()
    })
})
