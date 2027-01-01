// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { COS, CREATED, GENERAL, SCOUT, STRANGER, THREAD, engine, resetCoworkerContract, restoreCoworkerContract, routineRuns, schedules, scoutDetail, state } from './coworker-contract.harness'
import { DEFAULT_ROLE_PERMISSIONS, FOREMAN_AGENT_ID, mobileApi } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EngineRequestError } from '@/lib/engine/client'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'

describe('a coworker in the mobile app', () => {
    beforeEach(resetCoworkerContract)
    afterEach(restoreCoworkerContract)

    it('lists its conversations, one another coworker opened on it included', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/conversations/route')
        const conversations = (await expectContract(mobileApi.listAgentConversations, await callRoute(GET, mobileApi.listAgentConversations, { params: { id: SCOUT } }))) as { id: string | null; unseen?: boolean; ask?: string | null; originAgentName: string | null; limitResumesAt?: string | null }[]
        expect(conversations.map(c => ({ id: c.id, unseen: c.unseen, ask: c.ask, originAgentName: c.originAgentName, limitResumesAt: c.limitResumesAt ?? null }))).toEqual([
            { id: THREAD, unseen: false, ask: 'Should I include the bakeries of Villeurbanne?', originAgentName: null, limitResumesAt: null },
            { id: GENERAL, unseen: true, ask: null, originAgentName: null, limitResumesAt: '2026-11-18T11:00:00.000Z' },
            { id: null, unseen: false, ask: null, originAgentName: 'Ledger', limitResumesAt: null },
        ])
    })

    it('lists the threads of its General a page at a time, newest first, General left out', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/threads/route')
        expect(await expectContract(mobileApi.listGeneralThreads, await callRoute(GET, mobileApi.listGeneralThreads, { params: { id: SCOUT } }))).toEqual({
            threads: [{ id: THREAD, title: 'Bakeries in Lyon', status: 'awaiting_question', source: 'dashboard', createdAt: '2026-11-18T09:00:00.000Z', updatedAt: '2026-11-18T09:30:00.000Z', originAgentId: null, originAgentName: null, automationName: null, outcome: null, firstMessage: 'Find bakeries in Lyon', unseen: false }],
            before: null,
        })
        const older = await callRoute(GET, mobileApi.listGeneralThreads, { params: { id: SCOUT }, query: { before: '2026-11-18T08:00:00.000Z' } })
        expect(await expectContract(mobileApi.listGeneralThreads, older)).toEqual({ threads: [], before: null })
    })

    it('lists only the threads of the origin asked for', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/threads/route')
        const chats = await callRoute(GET, mobileApi.listGeneralThreads, { params: { id: SCOUT }, query: { origin: 'chat' } })
        expect(await expectContract(mobileApi.listGeneralThreads, chats)).toMatchObject({ threads: [{ id: THREAD }], before: null })
        const webhooks = await callRoute(GET, mobileApi.listGeneralThreads, { params: { id: SCOUT }, query: { origin: 'webhook' } })
        expect(await expectContract(mobileApi.listGeneralThreads, webhooks)).toEqual({ threads: [], before: null })
    })

    it('lists the runs of one routine, a page at a time', async () => {
        state.rows.sessions.push(...routineRuns.map(row => ({ ...row })))
        const { GET } = await import('@/app/api/v1/agents/[id]/threads/route')
        const weekly = await callRoute(GET, mobileApi.listGeneralThreads, { params: { id: SCOUT }, query: { routine: 'Weekly leads' } })
        expect(await expectContract(mobileApi.listGeneralThreads, weekly)).toMatchObject({ threads: [{ id: 'run-2', automationName: 'Weekly leads' }], before: null })
        const byTitle = await callRoute(GET, mobileApi.listGeneralThreads, { params: { id: SCOUT }, query: { routine: 'Daily digest', routineByTitle: 'true' } })
        expect(await expectContract(mobileApi.listGeneralThreads, byTitle)).toMatchObject({ threads: [{ id: 'run-1' }], before: null })
    })

    it('counts the threads of each place of its Threads sheet, one place per routine', async () => {
        state.rows.sessions.push(...routineRuns.map(row => ({ ...row })))
        const { GET } = await import('@/app/api/v1/agents/[id]/thread-places/route')
        expect(await expectContract(mobileApi.listThreadPlaces, await callRoute(GET, mobileApi.listThreadPlaces, { params: { id: SCOUT } }))).toEqual({
            chats: 1,
            fromCoworkers: 0,
            routines: [
                { name: 'Weekly leads', byTitle: false, source: 'schedule', runs: 1, lastFailed: false },
                { name: 'Daily digest', byTitle: true, source: 'trigger', runs: 1, lastFailed: true },
            ],
        })
    })

    it('lists its files, newest first, without the hidden folders nor the dependencies', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/files/route')
        expect(await expectContract(mobileApi.listAgentFiles, await callRoute(GET, mobileApi.listAgentFiles, { params: { id: SCOUT } }))).toEqual({
            files: [
                { path: 'leads/lyon.csv', name: 'lyon.csv', size: 1_204, modifiedAt: '2026-11-18T09:20:00.000Z', kind: 'doc' },
                { path: 'report.pdf', name: 'report.pdf', size: 48_213, modifiedAt: '2026-11-17T18:00:00.000Z', kind: 'doc' },
                { path: 'leads/storefront.jpg', name: 'storefront.jpg', size: 310_552, modifiedAt: '2026-11-16T12:00:00.000Z', kind: 'media' },
            ],
            truncated: false,
        })
    })

    it('reads the first rows of one of its tables, without the rowid the web edits by', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/tables/[table]/route')
        expect(await expectContract(mobileApi.readAgentTable, await callRoute(GET, mobileApi.readAgentTable, { params: { id: SCOUT, table: 'leads' } }))).toEqual({
            table: 'leads',
            scope: 'agent',
            columns: ['name', 'company'],
            rows: [{ name: 'Boulangerie Paul', company: 'Paul SAS' }],
            total: 24,
        })
        expect(engine.readDbTableRows).toHaveBeenCalledWith(expect.anything(), '/agents/scout/data', 'leads', { limit: 50, offset: 0 })
    })

    it('reads a table of the Box database its coworkers share', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/tables/[table]/route')
        const res = await callRoute(GET, mobileApi.readAgentTable, { params: { id: SCOUT, table: 'deals' }, query: { scope: 'shared' } })
        expect(await expectContract(mobileApi.readAgentTable, res)).toMatchObject({ table: 'deals', scope: 'shared' })
        expect(engine.readDbTableRows).toHaveBeenCalledWith(expect.anything(), '/shared/data', 'deals', expect.anything())
    })

    it('keeps the shared database to a role that reads the Brain, and leaves the tables of the coworker open', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/tables/[table]/route')
        const readAs = (role: 'billing' | 'viewer', table: string, scope: 'agent' | 'shared') => {
            state.ctx = contractContext(state.db!, { role: 'member', permissions: new Set(DEFAULT_ROLE_PERMISSIONS[role]) })
            return callRoute(GET, mobileApi.readAgentTable, { params: { id: SCOUT, table }, query: { scope } })
        }
        expect((await readAs('billing', 'deals', 'shared')).status).toBe(403)
        expect(engine.readDbTableRows).not.toHaveBeenCalled()
        expect((await readAs('viewer', 'deals', 'shared')).status).toBe(200)
        expect((await readAs('billing', 'leads', 'agent')).status).toBe(200)
    })

    it('answers a table the database no longer has, or a coworker of another workspace, as missing', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/tables/[table]/route')
        // What the engine answers for a table it does not have: a 400 that names it.
        const path = '/agents/scout/data/tables/gone/rows'
        engine.readDbTableRows.mockRejectedValueOnce(new EngineRequestError(`rerun-engine GET ${path} failed: 400`, 400, { method: 'GET', path, body: { error: 'Table not found: gone' } }))
        const gone = await callRoute(GET, mobileApi.readAgentTable, { params: { id: SCOUT, table: 'gone' } })
        expect(gone.status).toBe(404)
        await expectContract(mobileApi.readAgentTable, gone, 404)
        const stranger = await callRoute(GET, mobileApi.readAgentTable, { params: { id: STRANGER, table: 'leads' } })
        expect(stranger.status).toBe(404)
        expect(engine.readDbTableRows).toHaveBeenCalledTimes(1)
    })

    it('lists the apps it has, named from the catalog', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/services/route')
        expect(await expectContract(mobileApi.listAgentServices, await callRoute(GET, mobileApi.listAgentServices, { params: { id: SCOUT } }))).toEqual([
            { key: 'hubspot', slug: 'hubspot', name: 'HubSpot', icon: 'https://cdn.rerun.build/services/hubspot.svg', category: 'crm', status: 'active', toolNames: ['hubspot'], authMethodId: 'oauth', installedAt: '2026-11-06T11:00:00.000Z' },
        ])
    })

    describe('the MCP servers it registered itself', () => {
        const withOwnServer = () => engine.getAgent.mockResolvedValue({
            ...scoutDetail,
            config: { ...scoutDetail.config, mcpServers: [{ name: 'ByDesign', transport: 'http', url: 'https://mcp.bydesign.io/mcp', headers: {}, env: {}, args: [] }] },
        } as typeof scoutDetail)

        it('lists them beside its apps, with how each one answers', async () => {
            withOwnServer()
            engine.getMcpServerStatuses.mockResolvedValue([{ name: 'ByDesign', status: 'connected', transport: 'http', toolCount: 56 }])
            const { GET } = await import('@/app/api/v1/agents/[id]/mcp/route')
            expect(await expectContract(mobileApi.listAgentMcpServers, await callRoute(GET, mobileApi.listAgentMcpServers, { params: { id: SCOUT } }))).toMatchObject([
                { name: 'ByDesign', host: 'mcp.bydesign.io', status: 'connected' },
            ])
        })

        it('removes one, and its sign-in with it', async () => {
            withOwnServer()
            const { DELETE } = await import('@/app/api/v1/agents/[id]/mcp/[name]/route')
            const removed = await callRoute(DELETE, mobileApi.removeMcpServer, { params: { id: SCOUT, name: 'ByDesign' } })
            await expectContract(mobileApi.removeMcpServer, removed)
            expect(engine.patchMcpServers).toHaveBeenCalledWith(expect.anything(), 'scout', { remove: ['ByDesign'] })
            expect(engine.deleteMcpToken).toHaveBeenCalledWith(expect.anything(), 'scout', 'ByDesign')
        })

        it('answers a server of an app, or one it does not have, as missing', async () => {
            const { DELETE } = await import('@/app/api/v1/agents/[id]/mcp/[name]/route')
            for (const name of ['hubspot', 'Unknown']) {
                const answer = await callRoute(DELETE, mobileApi.removeMcpServer, { params: { id: SCOUT, name } })
                expect(answer.status).toBe(404)
                await expectContract(mobileApi.removeMcpServer, answer, 404)
            }
            expect(engine.patchMcpServers).not.toHaveBeenCalled()
        })
    })

    it('lists its skills', async () => {
        engine.listSkillSummaries.mockResolvedValue([{ slug: 'qualify-lead', name: 'Qualify a lead', description: 'Scores a bakery on its website and its reviews' }])
        const { GET } = await import('@/app/api/v1/agents/[id]/skills/route')
        expect(await expectContract(mobileApi.listAgentSkills, await callRoute(GET, mobileApi.listAgentSkills, { params: { id: SCOUT } }))).toEqual({ skills: [{ slug: 'qualify-lead', name: 'Qualify a lead', description: 'Scores a bakery on its website and its reviews' }] })
    })

    describe('its routines', () => {
        it('lists its scheduled tasks and its triggers as one list, the cron put in words', async () => {
            const { GET } = await import('@/app/api/v1/agents/[id]/routines/route')
            const { routines } = (await expectContract(mobileApi.listAgentRoutines, await callRoute(GET, mobileApi.listAgentRoutines, { params: { id: SCOUT } }))) as { routines: { kind: string; slug: string; enabled: boolean; cronLabel: string | null }[] }
            expect(routines.map(routine => [routine.kind, routine.slug, routine.enabled])).toEqual([
                ['schedule', 'weekly-leads', true],
                ['trigger', 'new-lead', false],
            ])
            expect(routines[0].cronLabel).toMatch(/Monday/)
        })

        it('switches a scheduled task off', async () => {
            const { PATCH } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            expect(await expectContract(mobileApi.setAgentRoutineEnabled, await callRoute(PATCH, mobileApi.setAgentRoutineEnabled, { params: { id: SCOUT, kind: 'schedule', slug: 'weekly-leads' }, body: { enabled: false } }))).toBeUndefined()
            expect(engine.updateSchedule).toHaveBeenCalledWith(expect.anything(), 'scout', 'weekly-leads', { enabled: false })
        })

        it('switches a trigger on', async () => {
            const { PATCH } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            expect(await expectContract(mobileApi.setAgentRoutineEnabled, await callRoute(PATCH, mobileApi.setAgentRoutineEnabled, { params: { id: SCOUT, kind: 'trigger', slug: 'new-lead' }, body: { enabled: true } }))).toBeUndefined()
            expect(engine.updateTrigger).toHaveBeenCalledWith(expect.anything(), 'scout', 'new-lead', { enabled: true })
        })

        it('reads one scheduled task as the phone edits it', async () => {
            const { GET } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            const res = await callRoute(GET, mobileApi.getAgentRoutine, { params: { id: SCOUT, kind: 'schedule', slug: 'weekly-leads' } })
            expect(await expectContract(mobileApi.getAgentRoutine, res)).toMatchObject({ kind: 'schedule', slug: 'weekly-leads', name: 'Weekly leads', cron: '0 9 * * 1', body: 'List 20 new bakeries in Lyon.', script: false, canRename: true })
        })

        it('reads one trigger, with no cron', async () => {
            const { GET } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            const res = await callRoute(GET, mobileApi.getAgentRoutine, { params: { id: SCOUT, kind: 'trigger', slug: 'new-lead' } })
            expect(await expectContract(mobileApi.getAgentRoutine, res)).toMatchObject({ kind: 'trigger', cron: null, body: 'Qualify the lead in the payload.', addon: null })
        })

        it('names Teams as the owner of a trigger only to the builds that know it', async () => {
            vi.stubEnv('MOBILE_IOS_TEAMS_BUILD', '150')
            state.rows.app_connection_agents = [{ agent_id: SCOUT, connection_id: 'cnx-teams', app_slug: 'teams', wake_on_events: ['dm'], trigger_slug: 'new-lead', trigger_token: 'tok_9f8e7d' }]
            const list = await import('@/app/api/v1/agents/[id]/routines/route')
            const one = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            const ownerFor = async (client: string) => {
                const { routines } = (await expectContract(mobileApi.listAgentRoutines, await callRoute(list.GET, mobileApi.listAgentRoutines, { params: { id: SCOUT }, client }))) as { routines: { slug: string; addon: string | null }[] }
                const routine = (await expectContract(mobileApi.getAgentRoutine, await callRoute(one.GET, mobileApi.getAgentRoutine, { params: { id: SCOUT, kind: 'trigger', slug: 'new-lead' }, client }))) as { addon: string | null }
                return [routines.find(({ slug }) => slug === 'new-lead')?.addon, routine.addon]
            }
            expect(await ownerFor('ios/1.6.0 (149)')).toEqual([null, null])
            expect(await ownerFor('ios/1.6.0 (150)')).toEqual(['teams', 'teams'])
            vi.unstubAllEnvs()
        })

        it('answers a routine the engine does not have as missing', async () => {
            engine.getSchedule.mockRejectedValue(new EngineRequestError('rerun-engine GET /schedules/gone failed: 404', 404))
            const { GET } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            const res = await callRoute(GET, mobileApi.getAgentRoutine, { params: { id: SCOUT, kind: 'schedule', slug: 'gone' } })
            expect(res.status).toBe(404)
            await expectContract(mobileApi.getAgentRoutine, res, 404)
        })

        it('changes the name, the rhythm and the instructions of a scheduled task', async () => {
            engine.updateSchedule.mockResolvedValue({ ...schedules[0], name: 'Daily leads', cron: '30 8 * * 1-5' })
            const { PATCH } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            const body = { name: 'Daily leads', cron: '30 8 * * 1-5', body: 'List 5 new bakeries in Lyon.' }
            expect(await expectContract(mobileApi.setAgentRoutineEnabled, await callRoute(PATCH, mobileApi.setAgentRoutineEnabled, { params: { id: SCOUT, kind: 'schedule', slug: 'weekly-leads' }, body }))).toBeUndefined()
            expect(engine.updateSchedule).toHaveBeenCalledWith(expect.anything(), 'scout', 'weekly-leads', body)
        })

        it('gives a scheduled task a date, or a rhythm every few weeks', async () => {
            engine.updateSchedule.mockResolvedValue(schedules[0])
            const { PATCH } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            for (const body of [{ runAt: '2027-01-04T14:00:00.000Z' }, { cron: '0 9 * * 1,3', everyWeeks: 2 }]) {
                expect(await expectContract(mobileApi.setAgentRoutineEnabled, await callRoute(PATCH, mobileApi.setAgentRoutineEnabled, { params: { id: SCOUT, kind: 'schedule', slug: 'weekly-leads' }, body }))).toBeUndefined()
                expect(engine.updateSchedule).toHaveBeenLastCalledWith(expect.anything(), 'scout', 'weekly-leads', body)
            }
        })

        it('refuses weeks to an engine that would run them every week, and a time to a trigger', async () => {
            engine.supportsScheduleWeeks.mockResolvedValue(false)
            const { PATCH } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            const weeks = await callRoute(PATCH, mobileApi.setAgentRoutineEnabled, { params: { id: SCOUT, kind: 'schedule', slug: 'weekly-leads' }, body: { cron: '0 9 * * 1', everyWeeks: 2 } })
            expect(weeks.status).toBe(409)
            expect(engine.updateSchedule).not.toHaveBeenCalled()
            const trigger = await callRoute(PATCH, mobileApi.setAgentRoutineEnabled, { params: { id: SCOUT, kind: 'trigger', slug: 'new-lead' }, body: { runAt: '2027-01-04T14:00:00.000Z' } })
            expect(trigger.status).toBe(400)
        })

        it('deletes a scheduled task', async () => {
            const { DELETE } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            expect(await expectContract(mobileApi.deleteAgentRoutine, await callRoute(DELETE, mobileApi.deleteAgentRoutine, { params: { id: SCOUT, kind: 'schedule', slug: 'weekly-leads' } }))).toBeUndefined()
            expect(engine.deleteSchedule).toHaveBeenCalledWith(expect.anything(), 'scout', 'weekly-leads')
        })

        it('answers a routine of an unknown kind as missing', async () => {
            const { PATCH } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/route')
            const res = await callRoute(PATCH, mobileApi.setAgentRoutineEnabled, { params: { id: SCOUT, kind: 'cron', slug: 'weekly-leads' }, body: { enabled: false } })
            expect(res.status).toBe(404)
            await expectContract(mobileApi.setAgentRoutineEnabled, res, 404)
        })

        it('runs a scheduled task now and hands back the conversation it writes in', async () => {
            const { POST } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/run/route')
            const res = await callRoute(POST, mobileApi.runAgentRoutine, { params: { id: SCOUT, kind: 'schedule', slug: 'weekly-leads' } })
            expect(await expectContract(mobileApi.runAgentRoutine, res)).toEqual({ runId: 'run_01JDWEEK', sessionId: CREATED.sessions })
            expect(engine.runScheduleNow).toHaveBeenCalledWith(expect.anything(), 'scout', 'weekly-leads')
            expect(state.rows.sessions).toContainEqual(expect.objectContaining({ agent_id: SCOUT, engine_session_id: 'eng-weekly-run' }))
        })

        it('runs a script and opens no conversation: it writes in none', async () => {
            engine.runScheduleNow.mockResolvedValue({ runId: 'run_01JDSCRIPT', sessionId: '' })
            const before = state.rows.sessions.length
            const { POST } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/run/route')
            const res = await callRoute(POST, mobileApi.runAgentRoutine, { params: { id: SCOUT, kind: 'schedule', slug: 'weekly-leads' } })
            expect(await expectContract(mobileApi.runAgentRoutine, res)).toEqual({ runId: 'run_01JDSCRIPT', sessionId: null })
            expect(state.rows.sessions).toHaveLength(before)
        })

        it("opens a run of the Chief of Staff only when its thread is the caller's", async () => {
            const thread = (id: string, owner: string): (typeof routineRuns)[number] => ({ id, agent_id: COS, owner_user_id: owner, engine_session_id: `eng-${id}`, title: 'Monday brief', status: 'working', source: 'schedule', kind: 'thread', origin_agent_id: null, automation_name: 'Monday brief', outcome: null, first_message: null, created_at: '2026-11-18T10:00:00.000Z', updated_at: '2026-11-18T10:00:00.000Z' })
            state.rows.sessions.push(thread('cos-ada', 'user-ada'), thread('cos-grace', 'user-grace'))
            const { POST } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/run/route')
            const run = async (sessionId: string) => {
                engine.runScheduleNow.mockResolvedValue({ runId: 'run_01JDBRIEF', sessionId })
                return expectContract(mobileApi.runAgentRoutine, await callRoute(POST, mobileApi.runAgentRoutine, { params: { id: FOREMAN_AGENT_ID, kind: 'schedule', slug: 'monday-brief' } }))
            }
            expect(await run('eng-cos-ada')).toEqual({ runId: 'run_01JDBRIEF', sessionId: 'cos-ada' })
            expect(await run('eng-cos-grace')).toEqual({ runId: 'run_01JDBRIEF', sessionId: null })
            // A check-in opens its thread only once it speaks.
            const before = state.rows.sessions.length
            expect(await run('eng-checkin')).toEqual({ runId: 'run_01JDBRIEF', sessionId: null })
            expect(state.rows.sessions).toHaveLength(before)
            expect(engine.runScheduleNow).toHaveBeenCalledWith(expect.anything(), 'foreman', 'monday-brief')
        })

        it('runs no trigger: it fires on its webhook', async () => {
            const { POST } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/run/route')
            const res = await callRoute(POST, mobileApi.runAgentRoutine, { params: { id: SCOUT, kind: 'trigger', slug: 'new-lead' } })
            expect(res.status).toBe(404)
            await expectContract(mobileApi.runAgentRoutine, res, 404)
            expect(engine.runScheduleNow).not.toHaveBeenCalled()
        })

        it('keeps a paused routine from starting a second install while its coworker is not set up', async () => {
            engine.getSchedule.mockResolvedValue({ ...schedules[0], enabled: false })
            engine.getAgent.mockResolvedValue({ ...scoutDetail, install: 'Ask for the CRM to read.', config: { ...scoutDetail.config, setup: { required: true, completedAt: null, sessionId: null } } })
            const { POST } = await import('@/app/api/v1/agents/[id]/routines/[kind]/[slug]/run/route')
            const res = await callRoute(POST, mobileApi.runAgentRoutine, { params: { id: SCOUT, kind: 'schedule', slug: 'weekly-leads' } })
            expect(res.status).toBe(409)
            await expectContract(mobileApi.runAgentRoutine, res, 409)
            expect(engine.runScheduleNow).not.toHaveBeenCalled()
        })
    })
})
