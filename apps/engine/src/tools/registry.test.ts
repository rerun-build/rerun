import { registryState as state, resetRegistryState } from './__fixtures__/registry-mocks.js'
import { ctxWith, namesOf } from './__fixtures__/registry-ctx.js'
import { runTool } from './__fixtures__/run-tool.js'

const { beforeEach, describe, expect, it } = await import('vitest')
const { ENGINE_TOOL_PERMISSIONS, TOOL_KEYS } = await import('@rerun/contracts')
const { buildTools } = await import('./registry.js')
const { toolPayloadChars } = await import('./payload.js')
const { sentToolNames } = await import('./held-search.js')
const { TOOL_CALL_TOOL, TOOL_SEARCH_TOOL, heldToolsOf } = await import('./tool-search.js')
const { asSchema, dynamicTool, jsonSchema } = await import('ai')
const { toolCatalog } = await import('./catalog.js')
const { grokSearchFetch, resetGrokSearchRefusalsForTests } = await import('../agents/grok-search.js')
const { TOOL_RESULT_CHAR_LIMIT, TOOL_RESULT_READ_TOOL } = await import('./builtin/tool-result-file.js')

const familyTools = Object.fromEntries(toolCatalog().map(f => [f.family, f.tools.map(t => t.name)]))

beforeEach(resetRegistryState)

// The schemas of the tools sent ride along on every step of every run: the budget is what they may
// cost a prompt (a ratchet, set just above what the list weighs today and lowered as families move
// on demand), and the per-tool cap is what the OpenAI chat API accepts for a description.
const TOOL_PAYLOAD_CHARS_BUDGET = 41_600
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
    it('names paid_data in no description where the hub offers none, and points web_search and computer at it where it does', async () => {
        const naming = async () => {
            const { tools, close } = await buildTools(ctxWith({ computer: true }))
            await close()
            return Object.entries(tools).flatMap(([name, t]) => (/paid_data|request_spend/.test(t.description ?? '') ? [name] : []))
        }
        state.paidData = true
        expect(await naming()).toEqual(expect.arrayContaining(['web_search', 'computer', 'paid_data']))
        state.paidData = false
        expect(await naming()).toEqual([])
    })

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
            // A login is typed in the coworker's own browser: it goes with it.
            const gone = key === 'browser' ? [...familyTools.browser!, ...familyTools.logins!] : familyTools[key]!
            expect(all.filter(name => !names.includes(name)).sort(), key).toEqual([...gone].sort())
        }
    })

    it('lets a coworker switched on create coworkers, never the Chief of Staff through these tools', async () => {
        expect(await namesOf(ctxWith({ tools: { createAgent: true } }))).toEqual(expect.arrayContaining(['create_agent', 'list_spaces']))
        const foreman = await namesOf(ctxWith({ kind: 'foreman', tools: { createAgent: true } }))
        expect(foreman).not.toContain('create_agent')
        expect(foreman).not.toContain('list_spaces')
    })

    it('lets a coworker keep logins, one switched off, a role without the Vault and a machine without a screen aside', async () => {
        const logins = (names: string[]) => names.filter(name => name.startsWith('login_'))
        expect(logins(await namesOf(ctxWith()))).toEqual(['login_create', 'login_discard'])
        expect(logins(await namesOf(ctxWith({ kind: 'foreman' })))).toEqual(['login_create', 'login_discard'])
        expect(logins(await namesOf(ctxWith({ tools: { logins: false } })))).toEqual([])
        expect(logins(await namesOf(ctxWith({ readOnly: true })))).toEqual([])
        expect(logins(await namesOf(ctxWith({}, { permissions: new Set(['coworkers.use']) })))).toEqual([])
        state.desktop = false
        expect(logins(await namesOf(ctxWith()))).toEqual([])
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
            ctx.agent.resolved = { provider: 'grok', model: 'grok-4.7', connection: { id: connectionId } } as typeof ctx.agent.resolved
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
        expect(all).toEqual(expect.arrayContaining(['brain_write', 'brain_propose', 'schedule_create', 'trigger_create', 'mcp_remove']))
        expect(reader).toEqual(expect.arrayContaining(['brain_search', 'brain_read', 'schedule_list', 'trigger_list']))
        for (const name of ['brain_write', 'brain_propose', 'schedule_create', 'schedule_delete', 'trigger_create', 'trigger_delete', 'mcp_remove']) expect(reader, name).not.toContain(name)
        expect(all).toEqual(expect.arrayContaining(['shared_db_query', 'shared_db_execute']))
        expect(reader).toContain('shared_db_query')
        expect(reader).not.toContain('shared_db_execute')
        expect(await namesOf(ctxWith({}, { permissions: new Set(['coworkers.use']) }))).not.toContain('shared_db_query')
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
