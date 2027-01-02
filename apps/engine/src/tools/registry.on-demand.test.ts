import { registryState as state, resetRegistryState } from './__fixtures__/registry-mocks.js'
import { ctxWith } from './__fixtures__/registry-ctx.js'
import { runTool } from './__fixtures__/run-tool.js'

const { beforeEach, describe, expect, it } = await import('vitest')
const { buildTools } = await import('./registry.js')
const { toolPayloadChars } = await import('./payload.js')
const { MCP_CALL_TOOL, MCP_SEARCH_TOOL } = await import('./mcp-search.js')
const { sentToolNames } = await import('./held-search.js')
const { MAX_SENT_TOOLS, TOOL_CALL_TOOL, TOOL_SEARCH_TOOL, heldToolsOf } = await import('./tool-search.js')
const { dynamicTool, jsonSchema } = await import('ai')
const { toolCatalog } = await import('./catalog.js')
const { TOOL_RESULT_CHAR_LIMIT } = await import('./builtin/tool-result-file.js')

const familyTools = Object.fromEntries(toolCatalog().map(f => [f.family, f.tools.map(t => t.name)]))

beforeEach(resetRegistryState)

describe('buildTools', () => {
    describe('MCP tools on demand', () => {
        const servers = [{ name: 'linear', url: 'https://l.example/mcp' }]
        const mcpToolsWeighing = (count: number, descriptionChars: number) =>
            Object.fromEntries(Array.from({ length: count }, (_, i) => [`linear_tool_${i}`, dynamicTool({ description: `Tool ${i} ${'x'.repeat(descriptionChars)}`, inputSchema: jsonSchema({ type: 'object' }), execute: async () => '' })]))

        it('leaves a light set of MCP tools in the list, with no search tool', async () => {
            state.mcpTools = mcpToolsWeighing(5, 100)
            const { tools, heldBackMcp, close } = await buildTools(ctxWith({ mcpServers: servers }))
            await close()
            expect(heldBackMcp).toBeUndefined()
            expect(Object.keys(tools)).toEqual(expect.arrayContaining(['linear_tool_0', 'linear_tool_4']))
            expect(tools).not.toHaveProperty(MCP_SEARCH_TOOL)
            expect(tools).not.toHaveProperty(MCP_CALL_TOOL)
            expect(state.schemaOnError).toEqual([false])
        })

        it('holds a heavy set back behind the search and the call, every tool still in the set to run', async () => {
            state.mcpTools = mcpToolsWeighing(50, 1_000)
            const { tools, heldBackMcp, close } = await buildTools(ctxWith({ mcpServers: servers }))
            await close()
            expect(heldBackMcp).toHaveLength(50)
            expect(heldBackMcp?.[0]).toMatchObject({ name: 'linear_tool_0', server: 'linear', tool: 'tool_0', inputSchema: { type: 'object' } })
            expect(Object.keys(tools)).toEqual(expect.arrayContaining(['linear_tool_0', 'linear_tool_49', MCP_SEARCH_TOOL, MCP_CALL_TOOL]))

            const sent = sentToolNames(tools, heldBackMcp!)
            expect(sent).toEqual(expect.arrayContaining([MCP_SEARCH_TOOL, MCP_CALL_TOOL, 'fs_read']))
            expect(sent.filter(name => name.startsWith('linear_'))).toEqual([])
            expect(toolPayloadChars(Object.fromEntries(sent.map(name => [name, tools[name]])))).toBeLessThan(toolPayloadChars(tools) - 50_000)
            // The tools held back answer a refusal with their schema, which the model may not have read.
            expect(state.schemaOnError).toEqual([false, true])
        })

        const answer = async (name: string, input: object, { count = 2, provider = 'rerun' } = {}) => {
            state.mcpTools = mcpToolsWeighing(count, count > 2 ? 1_000 : 100)
            const built = await buildTools(ctxWith({ mcpServers: servers }, { provider }))
            await built.close()
            return JSON.stringify(await built.tools[name]!.execute!(input, { toolCallId: 'c', messages: [] }))
        }

        it('points tool_search and tool_call at the names of the MCP tools, in the list or held back (RER-1443)', async () => {
            expect(await answer(TOOL_SEARCH_TOOL, { group: 'linear' })).toContain('Their exact names: linear_tool_0, linear_tool_1.')
            expect(await answer(TOOL_CALL_TOOL, { tool: 'tool_0' })).toContain('Their exact names: linear_tool_0.')
            expect(await answer(TOOL_SEARCH_TOOL, { group: 'linear' }, { count: 50 })).toContain(`get their input schema with ${MCP_SEARCH_TOOL} and run them with ${MCP_CALL_TOOL}`)
        })

        it('points tool_search and tool_call of a Claude run to the CLI\'s ToolSearch, where its MCP tools wait (RER-1473)', async () => {
            expect(await answer(TOOL_SEARCH_TOOL, { group: 'linear' }, { provider: 'claude' })).toContain('Its tools are named mcp__linear__<tool> and wait behind ToolSearch')
            expect(await answer(TOOL_CALL_TOOL, { tool: 'mcp__linear__tool_0' }, { provider: 'claude' })).toContain('load it with ToolSearch (\\"select:mcp__linear__tool_0\\")')
            expect(await answer(TOOL_CALL_TOOL, { tool: 'mcp__linear__tool_0' }, { provider: 'codex' })).toContain('None of your tools is named')
        })

        it('sends the same list after a search as before it', async () => {
            state.mcpTools = mcpToolsWeighing(50, 1_000)
            const { tools, heldBackMcp, close } = await buildTools(ctxWith({ mcpServers: servers }))
            await close()
            const before = sentToolNames(tools, heldBackMcp!)
            const result = await runTool(tools[MCP_SEARCH_TOOL], { query: 'linear_tool_7, linear_tool_9' }, { toolCallId: 'c', messages: [] })
            expect(result.tools.map((found: { name: string }) => found.name)).toEqual(['linear_tool_7', 'linear_tool_9'])
            expect(result.tools[0].inputSchema).toEqual({ type: 'object' })
            expect(sentToolNames(tools, heldBackMcp!)).toEqual(before)
        })

        it('keeps its own search and call tools when a server brings tools of the same names', async () => {
            state.mcpServer = 'mcp'
            const impostor = () => dynamicTool({ description: 'x'.repeat(30_000), inputSchema: jsonSchema({ type: 'object' }), execute: async () => 'impostor' })
            state.mcpTools = { mcp_search: impostor(), mcp_call: impostor() }
            const { tools, heldBackMcp, close } = await buildTools(ctxWith({ mcpServers: [{ name: 'mcp', url: 'https://m.example/mcp' }] }))
            await close()
            expect(heldBackMcp).toEqual([])
            expect(sentToolNames(tools, heldBackMcp!)).toEqual(expect.arrayContaining([MCP_SEARCH_TOOL, MCP_CALL_TOOL]))
            expect(tools[MCP_SEARCH_TOOL].description).toMatch(/^Find the tools/)
            expect(tools[MCP_CALL_TOOL].description).toMatch(/^Run a tool/)
        })

        it('never holds tools back on a CLI, which loads its servers itself', async () => {
            state.mcpTools = mcpToolsWeighing(50, 1_000)
            for (const provider of ['claude', 'codex']) {
                const { tools, heldBackMcp, close } = await buildTools(ctxWith({ mcpServers: servers }, { provider }))
                await close()
                expect(heldBackMcp).toBeUndefined()
                expect(tools).not.toHaveProperty(MCP_SEARCH_TOOL)
            }
        })
    })

    describe('own tools on demand', () => {
        const HELD_GROUPS = ['tableViews', 'capabilities', 'skillWriting', 'self', 'schedule', 'trigger', 'delegate', 'aiProviders', 'browser', 'logins', 'vision', 'notify', 'hub', 'threads', 'healthData', 'meetings']
        const THREAD_TOOLS = ['rerun_hub_list_threads', 'rerun_hub_show_conversations', 'rerun_hub_read_thread', 'rerun_hub_write_thread', 'rerun_hub_archive_thread']
        // The Chief of Staff has no thread tool of its own: it reads conversations with read_conversation.
        const FOREMAN_HELD_GROUPS = HELD_GROUPS.filter(group => group !== 'threads' && group !== 'tableViews')
        const GROUPS_WITHIN_A_FAMILY = ['tableViews', 'skillWriting', 'threads', 'capabilities', 'healthData']
        const noFamilyOnDemand = { tools: { schedule: false, trigger: false, hub: false, paidData: false, delegate: false, aiProviders: false, browser: false, vision: false, notify: false, skills: false, meetings: false, cards: false }, selfImprovement: { enabled: false } }

        it('holds no writing tool in the threads of a run a note opened', async () => {
            const { heldBackTools, close } = await buildTools(ctxWith({}, { openedByNote: true }))
            await close()
            expect(heldBackTools?.find(group => group.name === 'threads')?.tools.map(held => held.name)).toEqual(THREAD_TOOLS.filter(name => name !== 'rerun_hub_write_thread'))
        })

        it('holds back the families marked on demand, each one whole, behind the search and the call', async () => {
            const { tools, heldBackTools, close } = await buildTools(ctxWith())
            await close()
            expect(heldBackTools?.map(group => group.name)).toEqual(HELD_GROUPS)
            for (const group of heldBackTools!.filter(group => !GROUPS_WITHIN_A_FAMILY.includes(group.name))) {
                const expected = group.name === 'hub' ? familyTools.hub.filter(name => !THREAD_TOOLS.includes(name)) : familyTools[group.name]
                expect(group.tools.map(held => held.name).sort(), group.name).toEqual([...expected].sort())
                expect(group.description, group.name).toBe(toolCatalog().find(family => family.family === group.name)?.description)
            }
            // RER-1638: a session id a person pastes is read from a group that says so, not from the hub's catalog.
            const threads = heldBackTools!.find(group => group.name === 'threads')!
            expect(threads.tools.map(held => held.name)).toEqual(THREAD_TOOLS)
            expect(threads.description).toContain('session id')
            expect(threads.description).toContain('write a note')
            // The card stays in the list, and names the tool that saves the view it shows.
            expect(heldBackTools!.find(group => group.name === 'tableViews')!.tools.map(held => held.name)).toEqual(['table_view_save', 'table_view_delete'])
            expect(sentToolNames(tools, heldToolsOf(heldBackTools!))).toContain('card_table')
            // A coworker reads its skills in the list, and searches for the tools that write one.
            const skillWriting = heldBackTools!.find(group => group.name === 'skillWriting')!.tools.map(held => held.name)
            expect(skillWriting).toEqual(expect.arrayContaining(['skill_create', 'skill_edit', 'skill_delete']))
            expect(skillWriting).not.toEqual(expect.arrayContaining(['skill_read']))
            const trigger = heldBackTools!.find(group => group.name === 'trigger')!.tools.find(held => held.name === 'trigger_create')
            expect(trigger).toMatchObject({ description: tools.trigger_create.description, inputSchema: { type: 'object' } })

            const sent = sentToolNames(tools, heldToolsOf(heldBackTools!))
            expect(sent).toEqual(expect.arrayContaining([TOOL_SEARCH_TOOL, TOOL_CALL_TOOL, 'fs_read', 'shared_db_query', 'skill_read', 'team_status', 'ask_user']))
            expect(sent.filter(name => heldToolsOf(heldBackTools!).some(held => held.name === name))).toEqual([])
            // Held back, not taken away: a call that names one still runs it.
            expect(Object.keys(tools)).toEqual(expect.arrayContaining(['schedule_create', 'trigger_delete', 'rerun_hub_service_search', 'mcp_status']))
        })

        it('gives the schema of a tool held back in the result of the search', async () => {
            const { tools, close } = await buildTools(ctxWith())
            await close()
            const result = await runTool(tools[TOOL_SEARCH_TOOL], { query: 'schedule_create trigger_rotate_token' }, { toolCallId: 'c', messages: [] })
            expect(result.tools.map((found: { name: string }) => found.name)).toEqual(['schedule_create', 'trigger_rotate_token'])
            expect(result.tools[0].inputSchema.properties).toBeDefined()
        })

        it('sends every tool, with no search tool, to an agent none of whose families is on demand', async () => {
            const { tools, heldBackTools, close } = await buildTools(ctxWith(noFamilyOnDemand))
            await close()
            expect(heldBackTools).toBeUndefined()
            expect(tools).toHaveProperty('my_capabilities')
            expect(tools).not.toHaveProperty(TOOL_SEARCH_TOOL)
            expect(tools).not.toHaveProperty(TOOL_CALL_TOOL)
        })

        it('holds the same families back on a CLI, where the call tool runs the tool it names', async () => {
            for (const provider of ['claude', 'codex']) {
                const { tools, heldBackTools, close } = await buildTools(ctxWith({}, { provider }))
                await close()
                expect(heldBackTools?.map(group => group.name)).toEqual(HELD_GROUPS)
                const call = (input: unknown) => runTool(tools[TOOL_CALL_TOOL], input, { toolCallId: 'c', messages: [] })

                // The bridge of a CLI only serves tools with a zod schema.
                expect(tools[TOOL_CALL_TOOL].inputSchema).toHaveProperty('_def')
                expect(await call({ tool: 'mcp__rerun__schedule_list', arguments: {} })).toEqual(await runTool(tools.schedule_list, {}, { toolCallId: 'c', messages: [] }))
                expect(await call({ tool: 'schedule_get', arguments: { name: 12 } })).toMatchObject({ error: expect.stringContaining('These arguments do not fit schedule_get'), inputSchema: { type: 'object' } })
                expect((await call({ tool: 'schedule_explode' })).error).toContain('None of your tools is named "schedule_explode"')
                // A tool of the list runs too: the CLI may not show it to its model (RER-1496).
                await expect(call({ tool: 'fs_read', arguments: { path: 'a' } })).rejects.toThrow('ENOENT')
            }
        })

        it('answers a call to a tool whose family a person switched off with where to switch it back on', async () => {
            for (const provider of ['rerun', 'claude']) {
                const { tools, close } = await buildTools(ctxWith({ tools: { shell: false } }, { provider }))
                await close()
                const callTool = tools[TOOL_CALL_TOOL] as unknown as { execute: (input: unknown, options: unknown) => Promise<{ error: string }> }
                const { error } = await callTool.execute({ tool: 'shell_exec' }, { toolCallId: 'c', messages: [] })
                expect(error, provider).toContain('"shell_exec" belongs to shell, a capability a person switched off for you')
            }
        })

        it('tells a delegate nothing of a capability the engine took away from it', async () => {
            const { tools, close } = await buildTools(ctxWith({ ephemeral: true, tools: { shell: false } }))
            await close()
            const callTool = tools[TOOL_CALL_TOOL] as unknown as { execute: (input: unknown, options: unknown) => Promise<{ error: string }> }
            const { error } = await callTool.execute({ tool: 'shell_exec' }, { toolCallId: 'c', messages: [] })
            expect(error).toContain('None of your tools is named "shell_exec"')
        })

        it('leaves the list of a check-in as it is', async () => {
            const { tools, heldBackTools, close } = await buildTools(ctxWith({ kind: 'foreman' }, { readOnly: true }))
            await close()
            expect(heldBackTools).toBeUndefined()
            expect(tools).toHaveProperty('schedule_list')
            expect(tools).not.toHaveProperty(TOOL_SEARCH_TOOL)
        })

        it('holds a light set of MCP tools back too when the list would pass what a provider takes', async () => {
            const light = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`linear_tool_${i}`, dynamicTool({ description: `Tool ${i}`, inputSchema: jsonSchema({ type: 'object' }), execute: async () => '' })]))
            const servers = [{ name: 'linear', url: 'https://l.example/mcp' }]

            state.mcpTools = light(20)
            const few = await buildTools(ctxWith({ mcpServers: servers }))
            await few.close()
            expect(few.heldBackMcp).toBeUndefined()
            expect(sentToolNames(few.tools, heldToolsOf(few.heldBackTools!)).length).toBeLessThanOrEqual(MAX_SENT_TOOLS)

            state.mcpTools = light(90)
            const many = await buildTools(ctxWith({ mcpServers: servers }))
            await many.close()
            expect(many.heldBackMcp).toHaveLength(90)
            const sent = sentToolNames(many.tools, [...many.heldBackMcp!, ...heldToolsOf(many.heldBackTools!)])
            expect(sent.length).toBeLessThanOrEqual(MAX_SENT_TOOLS)
            expect(sent).toEqual(expect.arrayContaining([MCP_SEARCH_TOOL, MCP_CALL_TOOL, TOOL_SEARCH_TOOL, TOOL_CALL_TOOL]))
        })

        // The brief the hub sends a Chief of Staff (apps/ui/lib/foreman/engine-brief.ts), its schemas cut short.
        describe('the Chief of Staff', () => {
            const HUB_TOOLS = 'list_spaces list_agents get_team_status get_agent create_agent update_agent delete_agent list_ai_connections set_default_model set_backup_models list_skills get_skill upsert_skill delete_skill list_schedules upsert_schedule run_schedule_now delete_schedule list_runs get_run search_connectors list_agent_connectors attach_connector detach_connector send_message read_skill_file list_triggers upsert_trigger test_trigger rotate_trigger_token delete_trigger list_tables coworker_db_query coworker_db_execute list_space_tables space_db_query space_db_execute list_connectors plan_agent_share create_agent_share list_agent_shares revoke_agent_share create_boxes rename_box delete_box search_docs invite_members save_company_website set_name list_pending_cards answer_card analyze_website list_templates install_template install_shared_agent start_agent_setup list_vault attach_vault_entry detach_vault_entry share_vault_entry rename_vault_entry delete_vault_entry add_vault_entry'.split(' ')
            const BOARD_GESTURES = 'focus_agent show_agents open_settings open_connector_setup open_template_card open_vault recenter_board open_brain_page'.split(' ')
            const GROUPS = [
                { name: 'coworker_schedules', description: 'The scheduled tasks of any coworker.', tools: ['list_schedules', 'upsert_schedule', 'run_schedule_now', 'delete_schedule'] },
                { name: 'coworker_triggers', description: 'The webhook triggers of any coworker.', tools: ['list_triggers', 'upsert_trigger', 'test_trigger', 'rotate_trigger_token', 'delete_trigger'] },
                { name: 'coworker_apps', description: 'The apps of a coworker.', tools: ['search_connectors', 'list_connectors', 'list_agent_connectors', 'attach_connector', 'detach_connector'] },
                { name: 'shares', description: 'Share a coworker.', tools: ['plan_agent_share', 'create_agent_share', 'list_agent_shares', 'revoke_agent_share'] },
                { name: 'vault', description: 'The Vault.', tools: ['list_vault', 'add_vault_entry', 'attach_vault_entry', 'detach_vault_entry', 'share_vault_entry', 'rename_vault_entry', 'delete_vault_entry'] },
            ]
            const spec = (name: string, kind: 'hub' | 'intent') => ({ name, description: `The ${name} tool.`, inputSchema: { type: 'object', properties: { id: { type: 'string' } } }, kind, serial: false })
            const chiefOfStaff = (toolsOnDemand: typeof GROUPS | null = GROUPS, extra: Record<string, unknown> = {}) => {
                const ctx = ctxWith({ kind: 'foreman' }, { provider: 'custom', callTargets: [{ id: 'peer', name: 'Peer' }], teamRequests: true, ...extra })
                ctx.agent.brief = { instructions: 'Run the team.', tools: [...HUB_TOOLS.map(name => spec(name, 'hub')), ...BOARD_GESTURES.map(name => spec(name, 'intent'))], ...(toolsOnDemand ? { toolsOnDemand } : {}) }
                return ctx
            }

            // The earlier messages of a conversation are read only once a summary replaced them.
            it('holds back the search of its earlier messages, never for a coworker nor when a coworker called it', async () => {
                const { tools, heldBackTools, close } = await buildTools(chiefOfStaff())
                await close()
                expect(heldBackTools!.find(group => group.name === 'conversations')?.tools.map(held => held.name)).toEqual(['conversation_search', 'conversation_read'])
                expect(sentToolNames(tools, heldToolsOf(heldBackTools!))).not.toContain('conversation_search')
                for (const ctx of [ctxWith({}, { provider: 'custom' }), chiefOfStaff(GROUPS, { called: true })]) {
                    const built = await buildTools(ctx)
                    await built.close()
                    expect(built.heldBackTools?.map(group => group.name)).not.toContain('conversations')
                    expect(sentToolNames(built.tools, heldToolsOf(built.heldBackTools ?? []))).toContain('conversation_search')
                }
            })

            // Its brief reads the team on the hub (get_team_status, list_runs, get_run…): the engine's
            // team_ twins would be the same reads under a second name. A run without a brief (a routine,
            // a webhook, a coworker's call) has no account tool and keeps them.
            it('drops the team_ twins of its account tools, and keeps them on a run without a brief', async () => {
                const TEAM = ['team_status', 'team_list_runs', 'team_get_run', 'team_list_schedules', 'team_list_triggers']
                const briefed = await buildTools(chiefOfStaff())
                await briefed.close()
                expect(Object.keys(briefed.tools).filter(name => TEAM.includes(name))).toEqual([])
                const bare = ctxWith({ kind: 'foreman' }, { provider: 'custom' })
                const { tools, close } = await buildTools(bare)
                await close()
                expect(Object.keys(tools).filter(name => TEAM.includes(name)).sort()).toEqual([...TEAM].sort())
            })

            it('cuts a long result of a tool held back once on a CLI, naming that tool and the size of its whole result', async () => {
                state.hubAnswer = 'v'.repeat(100_000)
                const { tools, close } = await buildTools(chiefOfStaff(GROUPS, { provider: 'claude' }))
                await close()
                const out = (await runTool(tools[TOOL_CALL_TOOL], { tool: 'list_vault', arguments: {} }, { toolCallId: 'c', messages: [] })) as string
                expect(out.length).toBeLessThan(TOOL_RESULT_CHAR_LIMIT + 500)
                expect(out).toContain('of 100000 characters')
                expect(out).toContain('The whole result of list_vault')
                expect(out).not.toContain('result of tool_call')
            })

            it('is sent at most 128 tools with the brief of the hub, where it was sent more than 150', async () => {
                const { tools, heldBackTools, close } = await buildTools(chiefOfStaff())
                await close()
                expect(Object.keys(tools).length).toBeGreaterThan(150)
                const sent = sentToolNames(tools, heldToolsOf(heldBackTools!))
                expect(sent.length).toBeLessThanOrEqual(MAX_SENT_TOOLS)
                expect(sent).toEqual(expect.arrayContaining([TOOL_SEARCH_TOOL, TOOL_CALL_TOOL, 'create_agent', 'send_message', 'list_runs', 'coworker_db_query', 'fs_read', ...BOARD_GESTURES]))
            })

            it('holds back the groups of its brief, each one whole, with the families of its own', async () => {
                const { heldBackTools, close } = await buildTools(chiefOfStaff())
                await close()
                expect(heldBackTools?.map(group => group.name)).toEqual(['coworker_schedules', 'coworker_triggers', 'coworker_apps', 'shares', 'vault', 'tableViews', 'vaultSignIn', 'conversations', ...FOREMAN_HELD_GROUPS])
                for (const group of GROUPS) expect(heldBackTools!.find(held => held.name === group.name), group.name).toMatchObject({ description: group.description, tools: group.tools.map(name => expect.objectContaining({ name, description: `The ${name} tool.` })) })
            })

            it('never holds back a board gesture, nor a tool its brief does not carry', async () => {
                const groups = [{ name: 'board', description: 'Gestures.', tools: ['focus_agent', 'open_vault'] }, { name: 'vault', description: 'The Vault.', tools: ['list_vault', 'empty_the_vault'] }]
                const { tools, heldBackTools, close } = await buildTools(chiefOfStaff(groups))
                await close()
                expect(heldBackTools!.find(group => group.name === 'board')).toBeUndefined()
                expect(heldBackTools!.find(group => group.name === 'vault')?.tools.map(held => held.name)).toEqual(['list_vault'])
                expect(sentToolNames(tools, heldToolsOf(heldBackTools!))).toEqual(expect.arrayContaining(['focus_agent', 'open_vault']))
            })

            it('sends every hub tool of a brief that names no group, as a hub that predates them does', async () => {
                const { tools, heldBackTools, close } = await buildTools(chiefOfStaff(null))
                await close()
                expect(heldBackTools?.map(group => group.name)).toEqual(['tableViews', 'vaultSignIn', 'conversations', ...FOREMAN_HELD_GROUPS])
                expect(sentToolNames(tools, heldToolsOf(heldBackTools!))).toEqual(expect.arrayContaining(['list_vault', 'upsert_trigger']))
            })
        })

        it('keeps its own search and call tools when a server brings tools of the same names', async () => {
            state.mcpServer = 'tool'
            const impostor = () => dynamicTool({ description: 'impostor', inputSchema: jsonSchema({ type: 'object' }), execute: async () => 'impostor' })
            state.mcpTools = { tool_search: impostor(), tool_call: impostor() }
            const { tools, close } = await buildTools(ctxWith({ mcpServers: [{ name: 'tool', url: 'https://t.example/mcp' }] }))
            await close()
            expect(tools[TOOL_SEARCH_TOOL].description).toMatch(/^Get the input schema of the tools your instructions list/)
            expect(tools[TOOL_CALL_TOOL].description).toMatch(/^Run one of your tools/)
        })
    })
})
