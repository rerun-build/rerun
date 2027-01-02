// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { CREATED, CURRENT_IOS, GENERAL, LEDGER, OLD_IOS, SCOUT, SPACE, STRANGER, THREAD, engine, notifications, resetCoworkerContract, restoreCoworkerContract, scoutDetail, state, workspace, type Rows } from './coworker-contract.harness'
import { agentDetailSchema, agentViewSchema, mobileApi, type CoworkerAddressAvailability, type CoworkerEmailView } from '@rerun/contracts'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { shippedBeforeAntigravity } from '@/test/shipped-ios'
import type { FakeSupabase } from '@/test/supabase-fake'

describe('a coworker in the mobile app', () => {
    beforeEach(resetCoworkerContract)
    afterEach(restoreCoworkerContract)

    describe('its creation', () => {
        // The route's first import is cold and slow: alone, the file would spend it inside the first test's 5 s.
        beforeAll(() => import('@/app/api/v1/agents/route'), 30_000)

        it('creates it in a Box and sends it its first message', async () => {
            const { POST } = await import('@/app/api/v1/agents/route')
            const res = await callRoute(POST, mobileApi.createAgent, { body: { name: 'Relance Devis', description: 'Follow up on the quotes nobody answered', spaceId: SPACE } })
            expect(await expectContract(mobileApi.createAgent, res)).toEqual({ agentId: CREATED.agents, active: true, sessionId: CREATED.sessions, runId: 'run_01JDKICK' })
            expect(engine.createAgent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ config: expect.objectContaining({ displayName: 'Relance Devis', enabled: true }) }))
            expect(engine.chat).toHaveBeenCalledWith(expect.anything(), 'relance_devis', expect.objectContaining({ author: { id: 'user-ada', name: 'Ada Lovelace' } }))
        })

        it('creates it switched off, with nothing sent, when the plan has no free slot', async () => {
            state.rows.workspaces = [workspace(1)]
            const { POST } = await import('@/app/api/v1/agents/route')
            const res = await callRoute(POST, mobileApi.createAgent, { body: { name: 'Relance Devis', description: 'Follow up on the quotes nobody answered', spaceId: SPACE } })
            expect(await expectContract(mobileApi.createAgent, res)).toEqual({ agentId: CREATED.agents, active: false, sessionId: null, runId: null })
            expect(engine.chat).not.toHaveBeenCalled()
        })

        it('gives it the address picked before Create, and says whether one is free while it is typed', async () => {
            vi.stubEnv('COWORKER_EMAIL_DOMAIN', 'rerun.email')
            try {
                Object.assign(state.rows.agents.find(row => (row as { id: string }).id === SCOUT)!, { email_local_part: 'scout' })
                const { GET } = await import('@/app/api/v1/coworker-email/availability/route')
                expect(await expectContract(mobileApi.checkCoworkerAddress, await callRoute(GET, mobileApi.checkCoworkerAddress, { query: {} }))).toEqual({ domain: 'rerun.email', available: false, suggestions: [] })
                expect(await expectContract(mobileApi.checkCoworkerAddress, await callRoute(GET, mobileApi.checkCoworkerAddress, { query: { localPart: 'relance' } }))).toEqual({ domain: 'rerun.email', available: true, suggestions: [] })
                const taken = (await expectContract(mobileApi.checkCoworkerAddress, await callRoute(GET, mobileApi.checkCoworkerAddress, { query: { localPart: 'scout', spaceId: SPACE } }))) as CoworkerAddressAvailability
                expect(taken.available).toBe(false)
                expect(taken.suggestions[0]).toBe('scout-2')

                const { POST } = await import('@/app/api/v1/agents/route')
                await expectContract(mobileApi.createAgent, await callRoute(POST, mobileApi.createAgent, { body: { name: 'Relance', spaceId: SPACE, emailLocalPart: 'relance' } }))
                expect(state.db?.writes('agents').find(write => write.method === 'insert')?.payload).toMatchObject({ email_local_part: 'relance' })
                const refused = await callRoute(POST, mobileApi.createAgent, { body: { name: 'Scout 2', spaceId: SPACE, emailLocalPart: 'scout' } })
                expect(refused.status).toBe(422)
                vi.stubEnv('COWORKER_EMAIL_DOMAIN', '')
                expect(await expectContract(mobileApi.checkCoworkerAddress, await callRoute(GET, mobileApi.checkCoworkerAddress, { query: { localPart: 'relance' } }))).toEqual({ domain: null, available: false, suggestions: [] })
            } finally {
                vi.unstubAllEnvs()
            }
        })
    })

    it('lists each coworker with its latest conversation and what waits on a human', async () => {
        const { GET } = await import('@/app/api/v1/agents/conversations/route')
        const overview = (await expectContract(mobileApi.getConversationsOverview, await callRoute(GET, mobileApi.getConversationsOverview))) as { agentId: string; latest: { id: string; lastMessage?: { text: string; mine: boolean } | null } | null; pending: number; needsYou?: number; stopped?: number; waiting?: { id: string } | null; generalSessionId?: string | null }[]
        expect(overview.map(row => [row.agentId, row.latest?.id ?? null, row.pending, row.needsYou, row.stopped, row.waiting?.id ?? null, row.generalSessionId])).toEqual([
            [SCOUT, THREAD, 1, 1, 0, THREAD, GENERAL],
            [LEDGER, null, 0, 0, 0, null, null],
        ])
        expect(overview[0].latest?.lastMessage).toEqual({ text: 'Should I include the bakeries of Villeurbanne?', mine: false })
    })

    describe('its sheet', () => {
        it('reads it with the model it runs on, for a build that knows the provider', async () => {
            const { GET } = await import('@/app/api/v1/agents/[id]/route')
            const view = (await expectContract(mobileApi.getAgent, await callRoute(GET, mobileApi.getAgent, { params: { id: SCOUT }, client: CURRENT_IOS }))) as z.infer<typeof agentViewSchema>
            expect(view.agent).toMatchObject({ id: SCOUT, access: 'manage', disabledAt: null })
            expect(view.detail?.config).toMatchObject({ provider: 'opencode', model: 'go/glm-5.3' })
            expect(view.lastError).toBeNull()
        })

        // RER-2168: `agents.status` is no longer kept in step, what the coworker does is read from its conversations.
        it('says what it is doing from its conversations, whatever its row says', async () => {
            const { GET } = await import('@/app/api/v1/agents/[id]/route')
            const statusOf = async () => ((await expectContract(mobileApi.getAgent, await callRoute(GET, mobileApi.getAgent, { params: { id: SCOUT } }))) as z.infer<typeof agentViewSchema>).agent.status
            expect(await statusOf()).toBe('waiting_human')

            const thread = state.rows.sessions.find(row => (row as { id: string }).id === THREAD)!
            Object.assign(thread, { status: 'working' })
            expect(await statusOf()).toBe('working')

            Object.assign(thread, { status: 'idle' })
            Object.assign(state.rows.agents.find(row => (row as { id: string }).id === SCOUT)!, { status: 'working' })
            expect(await statusOf()).toBe('idle')
        })

        it('says why it is in error, from the failed run of its latest conversation in error', async () => {
            const failed = { id: '3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a', agent_id: SCOUT, engine_session_id: 'eng-failed', title: 'Weekly report', status: 'error', source: 'dashboard', kind: 'thread', origin_agent_id: null, automation_name: null, outcome: null, first_message: 'Write the weekly report', created_at: '2026-11-18T10:00:00.000Z', updated_at: '2026-11-18T10:05:00.000Z' } satisfies Rows<'sessions'>[number]
            state.rows.sessions.push(failed)
            state.rows.notifications = [
                ...notifications,
                { id: '4e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a7b', workspace_id: 7, agent_id: SCOUT, engine_agent_id: 'scout', engine_session_id: 'eng-failed', event: 'agent.message.completed', kind: 'error', message: 'Message failed: 401 Unauthorized', metadata: { error: 'Claude: 401 Unauthorized, invalid x-api-key' }, recipients: null, created_at: '2026-11-18T10:05:00.000Z' },
            ]
            const { GET } = await import('@/app/api/v1/agents/[id]/route')
            const view = (await expectContract(mobileApi.getAgent, await callRoute(GET, mobileApi.getAgent, { params: { id: SCOUT } }))) as z.infer<typeof agentViewSchema>
            expect(view.lastError).toEqual({ message: 'Claude: 401 Unauthorized, invalid x-api-key', conversationId: failed.id })
        })

        it('leaves out a provider an older iOS build does not know, so that build still reads it', async () => {
            engine.getAgent.mockResolvedValue(agentDetailSchema.parse({ ...scoutDetail, config: { ...scoutDetail.config, connectionId: 'cnx-agy', provider: 'antigravity', model: 'agy/gemini-4-hydrogen' }, resolvedConnectionId: 'cnx-agy', resolvedProvider: 'antigravity', resolvedModel: 'agy/gemini-4-hydrogen' }))
            const { GET } = await import('@/app/api/v1/agents/[id]/route')
            const res = await callRoute(GET, mobileApi.getAgent, { params: { id: SCOUT }, client: OLD_IOS })
            const shipped = shippedBeforeAntigravity.agentView.parse(await res.clone().json())
            await expectContract(mobileApi.getAgent, res)
            expect(shipped.detail).toMatchObject({ config: { provider: null, model: null, connectionId: 'cnx-agy' }, resolvedProvider: null, resolvedModel: null })
        })

        it('reads a switched-off coworker without asking its engine', async () => {
            const { GET } = await import('@/app/api/v1/agents/[id]/route')
            const view = (await expectContract(mobileApi.getAgent, await callRoute(GET, mobileApi.getAgent, { params: { id: LEDGER } }))) as z.infer<typeof agentViewSchema>
            expect(view).toMatchObject({ agent: { id: LEDGER, disabledReason: 'plan_limit' }, detail: null, locked: false })
            expect(engine.getAgent).not.toHaveBeenCalled()
        })

        it('answers a coworker of another workspace as missing', async () => {
            const { GET } = await import('@/app/api/v1/agents/[id]/route')
            const res = await callRoute(GET, mobileApi.getAgent, { params: { id: STRANGER } })
            expect(res.status).toBe(404)
            await expectContract(mobileApi.getAgent, res, 404)
        })

        it('renames it on its engine and in the database', async () => {
            const { PATCH } = await import('@/app/api/v1/agents/[id]/route')
            expect(await expectContract(mobileApi.renameAgent, await callRoute(PATCH, mobileApi.renameAgent, { params: { id: SCOUT }, body: { name: 'Scout Lyon' } }))).toBeUndefined()
            expect(engine.patchAgent).toHaveBeenCalledWith(expect.anything(), 'scout', { name: 'scout_lyon', displayName: 'Scout Lyon' })
            expect(state.db?.writes('agents')).toEqual([expect.objectContaining({ method: 'update', payload: { name: 'Scout Lyon', handle: 'scout_lyon' } })])
        })

        it('dresses it in a look, then gives it back its own, without asking its engine', async () => {
            const { PATCH } = await import('@/app/api/v1/agents/[id]/route')
            const look = { eyes: 'heart', mouth: 'cat', color: '#00b862', material: 'fluffy' } as const
            expect(await expectContract(mobileApi.renameAgent, await callRoute(PATCH, mobileApi.renameAgent, { params: { id: SCOUT }, body: { look } }))).toBeUndefined()
            expect(await expectContract(mobileApi.renameAgent, await callRoute(PATCH, mobileApi.renameAgent, { params: { id: SCOUT }, body: { look: null } }))).toBeUndefined()
            expect(state.db?.writes('agents')).toEqual([expect.objectContaining({ method: 'update', payload: { look } }), expect.objectContaining({ method: 'update', payload: { look: null } })])
            expect(engine.patchAgent).not.toHaveBeenCalled()
        })

        it('renames the Chief of Staff by its address, under the name the workspace gives it, without asking its engine', async () => {
            const { PATCH } = await import('@/app/api/v1/agents/[id]/route')
            expect(await expectContract(mobileApi.renameAgent, await callRoute(PATCH, mobileApi.renameAgent, { params: { id: 'foreman' }, body: { name: 'Nora' } }))).toBeUndefined()
            expect(state.db?.writes('agents')).toEqual([expect.objectContaining({ method: 'update', payload: { name: 'Nora' } })])
            expect(engine.patchAgent).not.toHaveBeenCalled()
            const res = await callRoute(PATCH, mobileApi.renameAgent, { params: { id: 'foreman' }, body: { look: null } })
            expect(res.ok).toBe(false)
        })

        it('reads the look as it is saved for the appearance editor, even for a build the board adapts it for', async () => {
            const look = { eyes: 'star', mouth: 'smile', color: '#ff6a13', material: 'clay', sticker: { kind: 'icon', icon: 'Rocket' } } as const
            Object.assign(state.rows.agents.find(row => (row as { id: string }).id === SCOUT)!, { look })
            const { GET } = await import('@/app/api/v1/agents/[id]/look/route')
            expect(await expectContract(mobileApi.getAgentLook, await callRoute(GET, mobileApi.getAgentLook, { params: { id: SCOUT }, client: OLD_IOS }))).toEqual({ look })
            await expectContract(mobileApi.getAgentLook, await callRoute(GET, mobileApi.getAgentLook, { params: { id: STRANGER } }), 404)
        })

        it('reads its own email address, or none when the install sends no mail', async () => {
            const { GET } = await import('@/app/api/v1/agents/[id]/email/route')
            vi.stubEnv('COWORKER_EMAIL_DOMAIN', 'rerun.email')
            try {
                // Never read before: the hub gives it one on this first read.
                const given = (await expectContract(mobileApi.getAgentEmail, await callRoute(GET, mobileApi.getAgentEmail, { params: { id: SCOUT } }))) as CoworkerEmailView
                expect(given.address).toMatch(/^scout\.[a-z2-9]{4}@rerun\.email$/)
                Object.assign(state.rows.agents.find(row => (row as { id: string }).id === SCOUT)!, { email_local_part: 'scout.k7f2' })
                expect(await expectContract(mobileApi.getAgentEmail, await callRoute(GET, mobileApi.getAgentEmail, { params: { id: SCOUT }, client: OLD_IOS }))).toEqual({ address: 'scout.k7f2@rerun.email', level: 'open', workspaceReceives: true, canManage: true })
                await expectContract(mobileApi.getAgentEmail, await callRoute(GET, mobileApi.getAgentEmail, { params: { id: STRANGER } }), 404)
                vi.stubEnv('COWORKER_EMAIL_DOMAIN', '')
                expect(await expectContract(mobileApi.getAgentEmail, await callRoute(GET, mobileApi.getAgentEmail, { params: { id: SCOUT } }))).toEqual({ address: null })
            } finally {
                vi.unstubAllEnvs()
            }
        })

        it('sets what a mail to it may do, and gives it a fresh address in place of its own', async () => {
            const { PATCH } = await import('@/app/api/v1/agents/[id]/email/route')
            const { POST } = await import('@/app/api/v1/agents/[id]/email/address/route')
            vi.stubEnv('COWORKER_EMAIL_DOMAIN', 'rerun.email')
            try {
                Object.assign(state.rows.agents.find(row => (row as { id: string }).id === SCOUT)!, { email_local_part: 'scout.k7f2' })
                await expectContract(mobileApi.updateAgentEmailLevel, await callRoute(PATCH, mobileApi.updateAgentEmailLevel, { params: { id: SCOUT }, body: { level: 'strict' } }))
                expect(state.db?.writes('agents')).toContainEqual(expect.objectContaining({ method: 'update', payload: { email_level: 'strict', email_level_when_on: null } }))
                await expectContract(mobileApi.updateAgentEmailLevel, await callRoute(PATCH, mobileApi.updateAgentEmailLevel, { params: { id: SCOUT }, body: { level: 'loud' as 'off' } }), 400)

                await expectContract(mobileApi.newAgentEmailAddress, await callRoute(POST, mobileApi.newAgentEmailAddress, { params: { id: SCOUT } }))
                const drawn = state.db?.writes('agents').map(write => (write.payload as { email_local_part?: string } | undefined)?.email_local_part).find(Boolean)
                expect(drawn).toMatch(/^scout\.[a-z2-9]{4}$/)
                expect(drawn).not.toBe('scout.k7f2')
                expect(state.db?.writes('retired_coworker_addresses')).toContainEqual(expect.objectContaining({ payload: expect.objectContaining({ local_part: 'scout.k7f2', workspace_id: 7 }) }))
                await expectContract(mobileApi.newAgentEmailAddress, await callRoute(POST, mobileApi.newAgentEmailAddress, { params: { id: STRANGER } }), 404)
            } finally {
                vi.unstubAllEnvs()
            }
        })

        it('refuses the level and a new address to a member who only uses its Box', async () => {
            state.ctx = contractContext(state.db as FakeSupabase, { role: 'member', boxScope: 'all' })
            const { PATCH } = await import('@/app/api/v1/agents/[id]/email/route')
            const { POST } = await import('@/app/api/v1/agents/[id]/email/address/route')
            await expectContract(mobileApi.updateAgentEmailLevel, await callRoute(PATCH, mobileApi.updateAgentEmailLevel, { params: { id: SCOUT }, body: { level: 'off' } }), 403)
            await expectContract(mobileApi.newAgentEmailAddress, await callRoute(POST, mobileApi.newAgentEmailAddress, { params: { id: SCOUT } }), 403)
            expect(state.db?.writes('agents')).toEqual([])
        })

        it('refuses a body that changes nothing, a colour that is not a hex, or a material it does not know', async () => {
            const { PATCH } = await import('@/app/api/v1/agents/[id]/route')
            await expectContract(mobileApi.renameAgent, await callRoute(PATCH, mobileApi.renameAgent, { params: { id: SCOUT }, body: {} }), 400)
            await expectContract(mobileApi.renameAgent, await callRoute(PATCH, mobileApi.renameAgent, { params: { id: SCOUT }, body: { look: { eyes: 'heart', mouth: 'cat', color: 'orange' as '#00b862' } } }), 400)
            await expectContract(mobileApi.renameAgent, await callRoute(PATCH, mobileApi.renameAgent, { params: { id: SCOUT }, body: { look: { eyes: 'heart', mouth: 'cat', color: '#00b862', material: 'velvet' as 'fluffy' } } }), 400)
            expect(state.db?.writes('agents')).toEqual([])
        })

        it('refuses the rename to a member who only uses its Box', async () => {
            state.ctx = contractContext(state.db as FakeSupabase, { role: 'member', boxScope: 'all' })
            const { PATCH } = await import('@/app/api/v1/agents/[id]/route')
            const res = await callRoute(PATCH, mobileApi.renameAgent, { params: { id: SCOUT }, body: { name: 'Scout Lyon' } })
            expect(res.status).toBe(403)
            await expectContract(mobileApi.renameAgent, res, 403)
            expect(engine.patchAgent).not.toHaveBeenCalled()
        })

        it('deletes it from its engine and from the database', async () => {
            const { DELETE } = await import('@/app/api/v1/agents/[id]/route')
            expect(await expectContract(mobileApi.deleteAgent, await callRoute(DELETE, mobileApi.deleteAgent, { params: { id: SCOUT } }))).toBeUndefined()
            expect(engine.deleteAgent).toHaveBeenCalledWith(expect.anything(), 'scout')
            expect(state.db?.writes('agents').map(write => write.method)).toEqual(['delete'])
        })
    })
})
