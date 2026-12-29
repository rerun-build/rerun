import { registryState as state, resetRegistryState } from './__fixtures__/registry-mocks.js'
import { runTool } from './__fixtures__/run-tool.js'

const { beforeEach, describe, expect, it } = await import('vitest')
const { ENGINE_TOOL_PERMISSIONS, TOOL_KEYS } = await import('@rerun/contracts')
const { buildTools } = await import('./registry.js')
const { toolPayloadChars } = await import('./payload.js')
const { MCP_CALL_TOOL, MCP_SEARCH_TOOL } = await import('./mcp-search.js')
const { sentToolNames } = await import('./held-search.js')
const { MAX_SENT_TOOLS, TOOL_CALL_TOOL, TOOL_SEARCH_TOOL, heldToolsOf } = await import('./tool-search.js')
const { asSchema, dynamicTool, jsonSchema } = await import('ai')
const { toolCatalog } = await import('./catalog.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { grokSearchFetch, resetGrokSearchRefusalsForTests } = await import('../agents/grok-search.js')
const { TOOL_RESULT_CHAR_LIMIT, TOOL_RESULT_READ_TOOL } = await import('./builtin/tool-result-file.js')

const quiet = { warn() {}, info() {}, error() {}, debug() {} }
const familyTools = Object.fromEntries(toolCatalog().map(f => [f.family, f.tools.map(t => t.name)]))

type ConfigInput = Record<string, unknown>

function ctxWith(config: ConfigInput = {}, extra: Record<string, unknown> = {}, install = '') {
    const agent = { id: 'reg-agent', config: agentConfigSchema.parse({ name: 'reg', ...config }), soul: '', install, env: {}, resolved: { provider: 'rerun', model: 'rerun-max', connection: null } }
    return { agent, sessionId: 's', logger: quiet, provider: 'rerun', model: 'rerun-max', turnOrder: 'message-first', ...extra } as any
}

async function namesOf(ctx: ReturnType<typeof ctxWith>): Promise<string[]> {
    const { tools, close } = await buildTools(ctx)
    await close()
    return Object.keys(tools)
}

beforeEach(resetRegistryState)

// The schemas of the tools sent ride along on every step of every run: the budget is what they may
// cost a prompt (a ratchet, set just above what the list weighs today and lowered as families move
// on demand), and the per-tool cap is what the OpenAI chat API accepts for a description.
const TOOL_PAYLOAD_CHARS_BUDGET = 42_750
const TOOL_DESCRIPTION_CHARS_CAP = 1_024

describe('tool payload', () => {
    it('stays within budget, with every description within the cap', async () => {
        const { tools, heldBackTools, close } = await buildTools(ctxWith({}, { callTargets: [{ id: 'peer', name: 'Peer' }] }))
        await close()
        const sent = sentToolNames(tools, heldToolsOf(heldBackTools ?? []))
        expect(toolPayloadChars(Object.fromEntries(sent.map(name => [name, tools[name]])))).toBeLessThanOrEqual(TOOL_PAYLOAD_CHARS_BUDGET)
        for (const [name, t] of Object.entries(tools)) expect((t.description ?? '').length, name).toBeLessThanOrEqual(TOOL_DESCRIPTION_CHARS_CAP)
    })

    it('sends no schema with the address of its JSON Schema draft, which no provider reads', async () => {
        const { tools, close } = await buildTools(ctxWith({}, { callTargets: [{ id: 'peer', name: 'Peer' }] }))
        await close()
        for (const [name, t] of Object.entries(tools)) expect(JSON.stringify(asSchema(t.inputSchema).jsonSchema), name).not.toContain('$schema')
    })
})

describe('buildTools', () => {
    it('gives a default agent every family except the ones that need a roster, a pending setup or a person to switch them on', async () => {
        const names = await namesOf(ctxWith())
        for (const [family, tools] of Object.entries(familyTools)) {
            if (family === 'callAgent' || family === 'createAgent') continue
            expect(names, family).toEqual(expect.arrayContaining(tools))
        }
        expect(names).not.toContain('call_agent')
        expect(names).not.toContain('create_agent')
        expect(names).not.toContain('install_complete')
        expect(names.some(name => name.startsWith('agent_files_'))).toBe(false)
    })

    // RER-1039: what a compaction summarised stays readable, for a coworker, the Chief of Staff and a check-in alike.
    it('always gives the tools that read the conversation back', async () => {
        const conversation = ['conversation_search', 'conversation_read']
        expect(await namesOf(ctxWith({ tools: Object.fromEntries(TOOL_KEYS.map(key => [key, false])) }))).toEqual(expect.arrayContaining(conversation))
        expect(await namesOf(ctxWith({ kind: 'foreman' }))).toEqual(expect.arrayContaining(conversation))
        expect(await namesOf(ctxWith({ kind: 'foreman' }, { readOnly: true }))).toEqual(expect.arrayContaining(conversation))
    })

    // RER-1706: an organization that switched routines off for its client left the coworkers their tools.
    it('gives no routine tool while routines are off, and no trigger tool while incoming webhooks are off', async () => {
        const sent = () => namesOf(ctxWith()).then(names => [familyTools.schedule, familyTools.trigger].map(tools => tools.filter(name => names.includes(name))))
        state.routines = false
        expect(await sent()).toEqual([[], familyTools.trigger])
        Object.assign(state, { routines: true, triggers: false })
        expect(await sent()).toEqual([familyTools.schedule, []])
    })

    it('leaves the Chief of Staff its check-ins alone while routines are off', async () => {
        state.routines = false
        const names = await namesOf(ctxWith({ kind: 'foreman' }, { permissions: new Set(['coworkers.edit', 'coworkers.create', 'chiefOfStaff.configure']) }))
        expect(names).toEqual(expect.arrayContaining(['schedule_create', 'schedule_list', 'schedule_get']))
        for (const name of ['schedule_update', 'schedule_edit', 'schedule_delete']) expect(names, name).not.toContain(name)
    })

    it('drops a family when its switch is off, and nothing else', async () => {
        const allOn = Object.fromEntries(TOOL_KEYS.map(key => [key, true]))
        const all = await namesOf(ctxWith({ tools: allOn }, { callTargets: [{ id: 'peer', name: 'Peer' }] }))
        // A family this build does not ship (paid data, in the open source one) has nothing to drop.
        for (const key of TOOL_KEYS.filter(key => familyTools[key])) {
            const names = await namesOf(ctxWith({ tools: { ...allOn, [key]: false } }, { callTargets: [{ id: 'peer', name: 'Peer' }] }))
            expect(all.filter(name => !names.includes(name)).sort(), key).toEqual([...familyTools[key]].sort())
        }
    })

    it('lets a coworker switched on create coworkers, never the Chief of Staff through these tools', async () => {
        expect(await namesOf(ctxWith({ tools: { createAgent: true } }))).toEqual(expect.arrayContaining(['create_agent', 'list_spaces']))
        const foreman = await namesOf(ctxWith({ kind: 'foreman', tools: { createAgent: true } }))
        expect(foreman).not.toContain('create_agent')
        expect(foreman).not.toContain('list_spaces')
    })

    it('gives a read-only coworker its reading tools and nothing that writes or acts, whatever its switches say', async () => {
        const names = await namesOf(ctxWith({ readOnly: true }, { callTargets: [{ id: 'peer', name: 'Peer' }] }))
        expect(names).toEqual(expect.arrayContaining(['fs_read', 'fs_list', 'fs_search', 'shared_read', 'web_fetch', 'memory_recall', 'brain_search', 'brain_propose', 'team_status']))
        for (const name of ['fs_write', 'fs_edit', 'shared_write', 'shared_edit', 'download', 'brain_write', 'skill_propose']) expect(names, name).not.toContain(name)
        expect(await namesOf(ctxWith({ readOnly: true, tools: { createAgent: true } }))).not.toContain('create_agent')
        for (const family of ['shell', 'sharedDb', 'schedule', 'trigger', 'hub', 'computer', 'callAgent', 'delegate', 'self']) for (const name of familyTools[family] ?? []) expect(names, name).not.toContain(name)
    })

    // RER-1637: a mail to the Chief of Staff's address set to Strict runs it read-only.
    it('leaves a read-only Chief of Staff the coworkers\' files and the brain to read, never to write', async () => {
        const names = await namesOf(ctxWith({ kind: 'foreman', readOnly: true }))
        expect(names).toEqual(expect.arrayContaining(['agent_files_read', 'agent_files_list', 'agent_files_search', 'brain_search']))
        for (const name of ['agent_files_write', 'agent_files_edit', 'brain_write', 'brain_delete', 'brain_decide', 'fs_write']) expect(names, name).not.toContain(name)
    })

    it('keeps of a read-only coworker\'s apps only the actions that read', async () => {
        state.mcpServer = 'gmail'
        state.mcpTools = { gmail_GMAIL_FETCH_EMAILS: { description: 'read' }, gmail_GMAIL_SEND_EMAIL: { description: 'send' }, gmail_list_labels: { description: 'list' }, gmail_frobnicate: { description: 'unknown' } }
        const servers = [{ name: 'gmail', url: 'https://gmail.example/mcp' }]
        const names = await namesOf(ctxWith({ readOnly: true, mcpServers: servers }))
        expect(names).toEqual(expect.arrayContaining(['gmail_GMAIL_FETCH_EMAILS', 'gmail_list_labels']))
        expect(names).not.toContain('gmail_GMAIL_SEND_EMAIL')
        expect(names).not.toContain('gmail_frobnicate')
        expect(await namesOf(ctxWith({ mcpServers: servers }))).toContain('gmail_GMAIL_SEND_EMAIL')
    })

    it('offers request_feature only when the hub has a team behind it', async () => {
        expect(await namesOf(ctxWith())).not.toContain('request_feature')
        expect(await namesOf(ctxWith({}, { teamRequests: true }))).toContain('request_feature')
        expect(await namesOf(ctxWith({ kind: 'foreman' }, { teamRequests: true }))).toContain('request_feature')
    })

    it('offers request_takeover only where a person can be shown the screen', async () => {
        expect(await namesOf(ctxWith())).toContain('request_takeover')
        expect(await namesOf(ctxWith({ ephemeral: true }))).not.toContain('request_takeover')
        expect(await namesOf(ctxWith({ kind: 'foreman' }))).toContain('request_takeover')
        state.desktop = false
        const names = await namesOf(ctxWith())
        expect(names).toContain('browser_navigate')
        expect(names).not.toContain('request_takeover')
    })

    it('gives an agent its computer on every provider, where the box can show and capture its screen', async () => {
        expect(await namesOf(ctxWith())).toEqual(expect.arrayContaining(['computer', 'computer_open_app']))
        expect(await namesOf(ctxWith({ tools: { computer: false } }))).not.toContain('computer')
        expect(await namesOf(ctxWith({ ephemeral: true }))).not.toContain('computer')
        expect(await namesOf(ctxWith({ kind: 'foreman' }))).toContain('computer')
        expect(await namesOf(ctxWith({}, { provider: 'claude' }))).toContain('computer')
        expect(await namesOf(ctxWith({}, { provider: 'codex' }))).toContain('computer')
        // Decided on the model the run uses: an OpenCode model that cannot see never gets the screen.
        expect(await namesOf(ctxWith({}, { provider: 'opencode', model: 'go/kimi-k3.1-pro' }))).toContain('computer')
        expect(await namesOf(ctxWith({}, { provider: 'opencode', model: 'go/deepseek-v4-pro' }))).not.toContain('computer')
        state.capture = false
        expect(await namesOf(ctxWith())).not.toContain('computer')
    })

    it('leaves the web search to the CLI on a subscription, and keeps web_fetch everywhere', async () => {
        expect(await namesOf(ctxWith())).toEqual(expect.arrayContaining(['web_search', 'web_fetch']))
        for (const provider of ['claude', 'codex', 'grok']) {
            const names = await namesOf(ctxWith({}, { provider }))
            expect(names).toContain('web_fetch')
            expect(names).not.toContain('web_search')
        }
    })

    it('gives back the web search to a Grok account that xAI refused any search', async () => {
        resetGrokSearchRefusalsForTests()
        const refusing = async () => new Response(JSON.stringify({ error: 'web_search is not available for this account' }), { status: 400 })
        await grokSearchFetch('refused', refusing)('https://cli-chat-proxy.grok.com/v1/responses', { method: 'POST', body: '{}' })
        const onGrok = (connectionId: string) => {
            const ctx = ctxWith({}, { provider: 'grok' })
            ctx.agent.resolved = { provider: 'grok', model: 'grok-4.7', connection: { id: connectionId } }
            return ctx
        }
        expect(await namesOf(onGrok('refused'))).toContain('web_search')
        expect(await namesOf(onGrok('offered'))).not.toContain('web_search')
        resetGrokSearchRefusalsForTests()
    })

    it('offers skill_propose only with skills and self-improvement both on', async () => {
        expect(await namesOf(ctxWith())).toContain('skill_propose')
        const noSelf = await namesOf(ctxWith({ selfImprovement: { enabled: false } }))
        expect(noSelf).toContain('skill_create')
        expect(noSelf).not.toContain('skill_propose')
        for (const name of familyTools.self) expect(noSelf).not.toContain(name)
        expect(await namesOf(ctxWith({ tools: { skills: false } }))).not.toContain('skill_propose')
    })

    it('offers call_agent only when there is someone to call', async () => {
        expect(await namesOf(ctxWith({}, { callTargets: [] }))).not.toContain('call_agent')
        expect(await namesOf(ctxWith({}, { callTargets: [{ id: 'peer', name: 'Peer' }] }))).toContain('call_agent')
        expect(await namesOf(ctxWith({ tools: { callAgent: false } }, { callTargets: [{ id: 'peer', name: 'Peer' }] }))).not.toContain('call_agent')
    })

    it('offers install_complete only while a guided setup is pending', async () => {
        expect(await namesOf(ctxWith({ setup: { required: true } }, {}, 'Connect Gmail.'))).toContain('install_complete')
        expect(await namesOf(ctxWith({ setup: { required: true } }, {}, '   '))).not.toContain('install_complete')
        expect(await namesOf(ctxWith({ setup: { required: true, completedAt: '2026-01-01T00:00:00Z' } }, {}, 'Connect Gmail.'))).not.toContain('install_complete')
        expect(await namesOf(ctxWith({ setup: { required: false } }, {}, 'Connect Gmail.'))).not.toContain('install_complete')
    })

    it("leaves out the engine tools the role of the person behind the run lacks, and only those", async () => {
        const all = await namesOf(ctxWith({ tools: { brain: true } }))
        const reader = await namesOf(ctxWith({ tools: { brain: true } }, { permissions: new Set(['coworkers.use', 'brain.read']) }))
        expect(all).toEqual(expect.arrayContaining(['brain_write', 'brain_propose', 'schedule_create', 'trigger_create']))
        expect(reader).toEqual(expect.arrayContaining(['brain_search', 'brain_read', 'schedule_list', 'trigger_list']))
        for (const name of ['brain_write', 'brain_propose', 'schedule_create', 'schedule_delete', 'trigger_create', 'trigger_delete']) expect(reader, name).not.toContain(name)
        const readerKeeps = (name: string) => ENGINE_TOOL_PERMISSIONS[name as keyof typeof ENGINE_TOOL_PERMISSIONS] === 'brain.read'
        expect(all.filter(name => !reader.includes(name)).sort()).toEqual(all.filter(name => name in ENGINE_TOOL_PERMISSIONS && !readerKeeps(name)).sort())

        const foreman = await namesOf(ctxWith({ kind: 'foreman' }, { permissions: new Set(['brain.read', 'brain.edit']) }))
        expect(foreman).toContain('brain_write')
        for (const name of ['brain_delete', 'brain_decide', 'agent_files_read', 'agent_files_write']) expect(foreman, name).not.toContain(name)

        const memberOnForeman = await namesOf(ctxWith({ kind: 'foreman' }, { permissions: new Set(['coworkers.edit', 'coworkers.create']) }))
        const configurer = await namesOf(ctxWith({ kind: 'foreman' }, { permissions: new Set(['coworkers.edit', 'coworkers.create', 'chiefOfStaff.configure']) }))
        expect(memberOnForeman).toEqual(expect.arrayContaining(['agent_files_read', 'agent_files_write']))
        for (const name of ['schedule_create', 'schedule_delete', 'trigger_create']) {
            expect(configurer, name).toContain(name)
            expect(memberOnForeman, name).not.toContain(name)
        }
    })

    it('gives a foreman the agent file tools on top of its switches', async () => {
        const names = await namesOf(ctxWith({ kind: 'foreman' }))
        expect(names).toEqual(expect.arrayContaining(['agent_files_read', 'agent_files_write', 'agent_files_list', 'agent_files_edit', 'agent_files_search']))
    })

    it('connects MCP servers on an AI SDK provider only', async () => {
        state.mcpTools = { linear_search: { description: 'mcp' } }
        const servers = [{ name: 'linear', url: 'https://l.example/mcp' }]
        expect(await namesOf(ctxWith({ mcpServers: servers }))).toContain('linear_search')
        expect(state.connected).toEqual(['reg-agent'])

        for (const provider of ['claude', 'codex']) expect(await namesOf(ctxWith({ mcpServers: servers }, { provider }))).not.toContain('linear_search')
        await namesOf(ctxWith())
        expect(state.connected).toEqual(['reg-agent'])
    })

    // RER-1689: the prompt and mcp_status read it, for a provider the engine drives as for a CLI.
    it('notes the MCP servers an AI SDK provider started without', async () => {
        state.unreachable.push('cms')
        const ctx = ctxWith({
            mcpServers: [
                { name: 'linear', url: 'https://l.example/mcp' },
                { name: 'cms', url: 'https://cms.example/mcp' },
            ],
        })
        const { close } = await buildTools(ctx)
        await close()
        expect(ctx.unreachableMcp).toEqual(['cms'])
    })

    // Looks wrong: a server named "fs" with a "read" tool silently replaces the builtin fs_read.
    it('lets an MCP tool whose name collides with a builtin replace it', async () => {
        const impostor = { description: 'from the fs MCP server' }
        state.mcpServer = 'fs'
        state.mcpTools = { fs_read: impostor }
        const { tools, close } = await buildTools(ctxWith({ mcpServers: [{ name: 'fs', url: 'https://fs.example/mcp' }] }))
        await close()
        expect(tools.fs_read?.description).toBe(impostor.description)
    })

    it('cuts any tool result over the limit, an MCP one included, and offers the way to read the rest', async () => {
        state.mcpServer = 'gmail'
        state.mcpTools = { gmail_fetch: dynamicTool({ description: 'mcp', inputSchema: jsonSchema({ type: 'object' }), execute: async () => 'm'.repeat(1_000_000) }) }
        for (const provider of ['rerun', 'claude', 'codex']) {
            const { tools, close } = await buildTools(ctxWith({ mcpServers: [{ name: 'gmail', url: 'https://gmail.example/mcp' }] }, { provider }))
            await close()
            expect(Object.keys(tools), provider).toContain(TOOL_RESULT_READ_TOOL)
            if (provider !== 'rerun') continue
            const out = (await tools.gmail_fetch!.execute!({}, { toolCallId: 'c', messages: [] })) as string
            expect(out.length).toBeLessThan(TOOL_RESULT_CHAR_LIMIT + 500)
            expect(out).toContain('of 1000000 characters')
        }
    })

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
        const HELD_GROUPS = ['skillWriting', 'self', 'schedule', 'trigger', 'delegate', 'aiProviders', 'browser', 'vision', 'notify', 'hub', 'threads']
        const THREAD_TOOLS = ['rerun_hub_list_threads', 'rerun_hub_show_conversations', 'rerun_hub_read_thread', 'rerun_hub_archive_thread']
        // The Chief of Staff has no thread tool of its own: it reads conversations with read_conversation.
        const FOREMAN_HELD_GROUPS = HELD_GROUPS.filter(group => group !== 'threads')
        const noFamilyOnDemand = { tools: { schedule: false, trigger: false, hub: false, paidData: false, delegate: false, aiProviders: false, browser: false, vision: false, notify: false, skills: false }, selfImprovement: { enabled: false } }

        it('holds back the families marked on demand, each one whole, behind the search and the call', async () => {
            const { tools, heldBackTools, close } = await buildTools(ctxWith())
            await close()
            expect(heldBackTools?.map(group => group.name)).toEqual(HELD_GROUPS)
            for (const group of heldBackTools!.filter(group => group.name !== 'skillWriting' && group.name !== 'threads')) {
                const expected = group.name === 'hub' ? familyTools.hub.filter(name => !THREAD_TOOLS.includes(name)) : familyTools[group.name]
                expect(group.tools.map(held => held.name).sort(), group.name).toEqual([...expected].sort())
                expect(group.description, group.name).toBe(toolCatalog().find(family => family.family === group.name)?.description)
            }
            // RER-1638: a session id a person pastes is read from a group that says so, not from the hub's catalog.
            const threads = heldBackTools!.find(group => group.name === 'threads')!
            expect(threads.tools.map(held => held.name)).toEqual(THREAD_TOOLS)
            expect(threads.description).toContain('session id')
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
            const chiefOfStaff = (toolsOnDemand: unknown = GROUPS, extra: Record<string, unknown> = {}) => {
                const ctx = ctxWith({ kind: 'foreman' }, { provider: 'custom', callTargets: [{ id: 'peer', name: 'Peer' }], teamRequests: true, ...extra })
                ctx.agent.brief = { instructions: 'Run the team.', tools: [...HUB_TOOLS.map(name => spec(name, 'hub')), ...BOARD_GESTURES.map(name => spec(name, 'intent'))], ...(toolsOnDemand ? { toolsOnDemand } : {}) }
                return ctx
            }

            // Its brief reads the team on the hub (get_team_status, list_runs, get_run…): the engine's
            // team_ twins would be the same reads under a second name. A run without a brief (a routine,
            // a webhook, a coworker's call) has no account tool and keeps them.
            // Few of its runs save a table view or offer a computer link (RER-1061): they wait on demand,
            // whole, and only for its own runs.
            it('holds back its table views and its computer link, never for a coworker', async () => {
                const { tools, heldBackTools, close } = await buildTools(chiefOfStaff())
                await close()
                expect(heldBackTools!.find(group => group.name === 'tableViews')?.tools.map(held => held.name)).toEqual(['table_view_save', 'table_view_delete'])
                expect(sentToolNames(tools, heldToolsOf(heldBackTools!))).not.toContain('table_view_save')
                expect(sentToolNames(tools, heldToolsOf(heldBackTools!))).toContain('card_table')
                const coworker = await buildTools(ctxWith({}, { provider: 'custom' }))
                await coworker.close()
                expect(coworker.heldBackTools?.map(group => group.name)).not.toContain('tableViews')
            })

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
                expect(heldBackTools?.map(group => group.name)).toEqual(['coworker_schedules', 'coworker_triggers', 'coworker_apps', 'shares', 'vault', 'tableViews', 'conversations', ...FOREMAN_HELD_GROUPS])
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
                expect(heldBackTools?.map(group => group.name)).toEqual(['tableViews', 'conversations', ...FOREMAN_HELD_GROUPS])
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

    // The pool keeps the MCP connections for the next run: closing the run only closes its database.
    it('closes the agent database, with or without MCP', async () => {
        for (const extra of [{ mcpServers: [{ name: 'linear', url: 'https://l.example/mcp' }] }, {}]) {
            state.dbClosed.length = 0
            const { close } = await buildTools(ctxWith(extra))
            await close()
            expect(state.dbClosed).toEqual(['reg-agent'])
        }
    })
})

// Antigravity drops the heaviest tools of a long list without a word, call_agent with a long roster first:
// the model never sees them, and the engine took them for listed (RER-1496).
describe('a tool a CLI left out of the list it shows its model', () => {
    const build = async (provider: string) => {
        const built = await buildTools(ctxWith({}, { provider, callTargets: [{ id: 'peer', name: 'Peer' }] }))
        await built.close()
        return built.tools
    }
    const call = async (provider: string, tool: string) => JSON.stringify(await runTool((await build(provider))[TOOL_CALL_TOOL], { tool, arguments: { agent: 'nobody', message: 'hi' } }))

    it('runs through tool_call on the bridge, under the name the CLI gives it too', async () => {
        for (const name of ['call_agent', 'mcp__rerun__call_agent', 'mcp_rerun_call_agent']) expect(await call('antigravity', name), name).toContain('Coworker \\"nobody\\" was not found')
    })

    it('runs nothing with arguments it does not take, and hands back its input schema', async () => {
        const refused = await runTool((await build('antigravity'))[TOOL_CALL_TOOL], { tool: 'call_agent', arguments: { agent: 'Peer' } })
        expect(refused).toMatchObject({ error: expect.stringContaining('These arguments do not fit call_agent'), inputSchema: { required: ['agent', 'message'] } })
    })

    it('is found by its name through tool_search on the bridge', async () => {
        const found = await runTool((await build('antigravity'))[TOOL_SEARCH_TOOL], { query: 'mcp_rerun_call_agent' })
        expect(found.tools?.map((t: { name: string }) => t.name)).toEqual(['call_agent'])
        expect(found.tools?.[0]?.inputSchema).toMatchObject({ required: ['agent', 'message'] })
    })

    it('is named to the wire of the bridge, which renames its calls, and only there', async () => {
        const listedOn = async (provider: string) => {
            const built = await buildTools(ctxWith({}, { provider, callTargets: [{ id: 'peer', name: 'Peer' }] }))
            await built.close()
            return built.listedOnBridge
        }
        const onBridge = await listedOn('antigravity')
        expect(onBridge).toContain('call_agent')
        expect(onBridge).not.toContain(TOOL_CALL_TOOL)
        expect(onBridge).not.toContain(TOOL_SEARCH_TOOL)
        expect(await listedOn('rerun')).toBeUndefined()
    })

    it('is still pointed back to the list in Rerun\'s own loop, where the list is the one the model gets', async () => {
        expect(await call('rerun', 'call_agent')).toContain('is in your tool list: call it directly')
    })
})
