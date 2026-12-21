// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { adminActor, reached } from './conversation.harness'
import { assertAgentAccess } from '@/app/api/_auth/access'
import { createSessionRow, resolveAgentTarget } from '@/app/api/_services/chat.service'
import { getSession, listSessions } from '@/lib/engine/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { adoptEngineSession } from './conversation.service'

describe('adoptEngineSession', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        withServiceRole(fakeSupabase())
        vi.mocked(assertAgentAccess).mockResolvedValue(reached())
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: {}, engineAgentId: 'engine-agent' } as never)
        vi.mocked(createSessionRow).mockResolvedValue('new-session' as never)
    })

    it('returns the existing mirror row without asking the Box', async () => {
        vi.mocked(selectMaybeSingle).mockResolvedValueOnce({ data: { id: 'mirrored' }, error: null } as never)

        await expect(adoptEngineSession('agent-1', 'es-1', 'Title')).resolves.toBe('mirrored')
        expect(listSessions).not.toHaveBeenCalled()
        expect(createSessionRow).not.toHaveBeenCalled()
    })

    it("names a conversation adopted without a title after the machine's", async () => {
        vi.mocked(selectMaybeSingle).mockResolvedValueOnce({ data: null, error: null } as never)
        vi.mocked(getSession).mockResolvedValueOnce({ id: 'es-2', title: 'From the machine', source: 'agent', originAgentId: null } as never)

        await expect(adoptEngineSession('agent-1', 'es-2', '')).resolves.toBe('new-session')
        expect(createSessionRow).toHaveBeenCalledWith(expect.anything(), 'es-2', 'From the machine', null, 'agent')
    })

    const chiefOfStaff = () => {
        const reachedAgent = reached()
        return { ...reachedAgent, agent: { ...reachedAgent.agent, id: 'cos-row', kind: 'foreman', space_id: null, engine_agent_id: 'foreman' } }
    }

    it("finds the caller's Chief of Staff thread by its row, not by the foreman alias", async () => {
        vi.mocked(assertAgentAccess).mockResolvedValueOnce(chiefOfStaff() as never)
        vi.mocked(selectMaybeSingle).mockImplementationOnce((async (_client: unknown, _table: unknown, _columns: unknown, filter: { agent_id?: string; owner_user_id?: string }) => ({ data: filter.agent_id === 'cos-row' && filter.owner_user_id === 'admin' ? { id: 'routine-thread' } : null, error: null })) as never)

        await expect(adoptEngineSession('foreman', 'es-routine', 'Daily brief')).resolves.toBe('routine-thread')
        expect(createSessionRow).not.toHaveBeenCalled()
    })

    it("refuses another member's Chief of Staff thread without writing one", async () => {
        vi.mocked(assertAgentAccess).mockResolvedValueOnce(chiefOfStaff() as never)
        vi.mocked(selectMaybeSingle).mockResolvedValueOnce({ data: null, error: null } as never)

        await expect(adoptEngineSession('foreman', 'es-routine', 'Daily brief')).rejects.toThrow('Conversation not found')
        expect(getSession).not.toHaveBeenCalled()
        expect(createSessionRow).not.toHaveBeenCalled()
    })

    it('hands no Chief of Staff thread to an API key', async () => {
        vi.mocked(assertAgentAccess).mockResolvedValueOnce({ ...chiefOfStaff(), actor: { kind: 'workspace', workspaceId: 7 } } as never)

        await expect(adoptEngineSession('foreman', 'es-routine', 'Daily brief')).rejects.toThrow('Conversation not found')
        expect(selectMaybeSingle).not.toHaveBeenCalled()
    })

    it('mirrors no session the Box does not hold for this agent', async () => {
        vi.mocked(selectMaybeSingle).mockResolvedValueOnce({ data: null, error: null } as never)
        vi.mocked(getSession).mockResolvedValue(null as never)
        vi.mocked(listSessions).mockResolvedValue([] as never)

        await expect(adoptEngineSession('agent-1', 'someone-elses-session', 'Title')).rejects.toThrow('Conversation not found')
        expect(createSessionRow).not.toHaveBeenCalled()
    })

    it('refuses an agent from another workspace before any read', async () => {
        vi.mocked(assertAgentAccess).mockRejectedValueOnce(new Error('Agent not found'))

        await expect(adoptEngineSession('agent-1', 'es-1', 'Title')).rejects.toThrow('Agent not found')
        expect(selectMaybeSingle).not.toHaveBeenCalled()
    })

    it('resolves the origin agent within the workspace only', async () => {
        vi.mocked(selectMaybeSingle)
            .mockResolvedValueOnce({ data: null, error: null } as never)
            .mockResolvedValueOnce({ data: { id: 'origin-agent' }, error: null } as never)
        vi.mocked(getSession).mockResolvedValue({ id: 'es-1', originAgentId: 'engine-origin', source: 'agent' } as never)

        await expect(adoptEngineSession('agent-1', 'es-1', 'Title')).resolves.toBe('new-session')

        expect(assertAgentAccess).toHaveBeenCalledWith('agent-1', 'use', undefined)
        expect(resolveAgentTarget).toHaveBeenCalledWith('agent-1', 'use', adminActor)
        expect(listSessions).not.toHaveBeenCalled()

        expect(vi.mocked(selectMaybeSingle).mock.calls[1][1]).toBe('agents')
        expect(vi.mocked(selectMaybeSingle).mock.calls[1][3]).toEqual({ engine_agent_id: 'engine-origin', workspace_id: 7 })
        expect(createSessionRow).toHaveBeenCalledWith('agent-1', 'es-1', 'Title', 'origin-agent', 'agent')
    })

    it('adopts a session with no origin agent without looking one up', async () => {
        vi.mocked(selectMaybeSingle).mockResolvedValueOnce({ data: null, error: null } as never)
        vi.mocked(getSession).mockResolvedValue(null)
        vi.mocked(listSessions).mockResolvedValue([{ id: 'es-1', source: 'dashboard' }] as never)

        await adoptEngineSession('agent-1', 'es-1', 'Title')

        expect(selectMaybeSingle).toHaveBeenCalledTimes(1)
        expect(createSessionRow).toHaveBeenCalledWith('agent-1', 'es-1', 'Title', null, 'dashboard')
    })
})
