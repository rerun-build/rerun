// Against a real Google AI plan, through the real Antigravity CLI: skipped unless `RERUN_LIVE=1` and
// `AGY_LIVE_HOME` names the HOME of a signed-in `agy` (its `.gemini/antigravity-cli/antigravity-oauth-token`).
// The token is copied into a connection of its own, the way a sign-in leaves it, and every turn spends a
// little of the plan:
//
//   RERUN_LIVE=1 AGY_LIVE_HOME=/path/to/home pnpm --filter rerun-engine exec vitest run src/agents/antigravity.live.test.ts
//
// Run it before moving the antigravity pin of cli-pins.json: the CLI ships five times a week and its protocol is not frozen.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-agy-live-'))

const { afterAll, describe, expect, it } = await import('vitest')
const { writeListedModels } = await import('./__fixtures__/live-models.js')
const { generateText, stepCountIs, streamText, tool } = await import('ai')
const { z } = await import('zod')
const { connectionConfigSchema, DEFAULT_CONNECTION_MODELS } = await import('@rerun/contracts')
const { connectionConfigPath, connectionDir, connectionEnvPath } = await import('../config/paths.js')
const { getConnection } = await import('../connections/registry.js')
const { parseAgyTokenFile } = await import('../connections/agy-auth.js')
const { writeEnvFile } = await import('../lib/env-file.js')
const { antigravityLanguageModel } = await import('./antigravity.js')
const { stopAllAcpHosts } = await import('./acp/cli-host.js')
const { serveRelaysOverHttp } = await import('../tools/mcp-relay.js')
const { bridgedToolsSection } = await import('./prompt/sections/bridged-tools.js')

const HOME = process.env.AGY_LIVE_HOME ?? ''
const TOKEN = resolve(HOME, '.gemini', 'antigravity-cli', 'antigravity-oauth-token')
const LIVE = process.env.RERUN_LIVE === '1' && HOME.length > 0 && existsSync(TOKEN)
const ID = 'agy-live'

async function connection() {
    if (!existsSync(connectionDir(ID))) {
        const account = parseAgyTokenFile(readFileSync(TOKEN, 'utf8'))!
        mkdirSync(connectionDir(ID), { recursive: true })
        writeFileSync(connectionConfigPath(ID), JSON.stringify(connectionConfigSchema.parse({ name: 'Gemini', provider: 'antigravity', models: DEFAULT_CONNECTION_MODELS.antigravity, createdAt: new Date().toISOString() })))
        await writeEnvFile(connectionEnvPath(ID), { ANTIGRAVITY_OAUTH_REFRESH_TOKEN: account.refreshToken, ANTIGRAVITY_ACCOUNT_EMAIL: account.email })
    }
    return getConnection(ID)
}

afterAll(() => {
    writeListedModels(ID)
    return stopAllAcpHosts()
})

describe.skipIf(!LIVE)('Antigravity on a real Google AI plan', () => {
    it('answers a one-shot call, from a token written back from the connection alone', async () => {
        const agy = antigravityLanguageModel({ connection: await connection(), model: 'agy/gemini-4-hydrogen', agentId: 'live' })
        const { text } = await generateText({ model: agy.model, system: 'Answer with one word.', prompt: 'What colour is a clear daytime sky?' })
        expect(text.toLowerCase()).toContain('blue')
    }, 120_000)

    it('calls a bridged Rerun tool, reads its result and resumes the session for the next message', async () => {
        let called = ''
        const tools = { secret_word: tool({ description: 'Returns the secret word of the day.', inputSchema: z.object({ reason: z.string().optional() }), execute: async () => ((called = 'yes'), 'pelican') }) }
        const agy = antigravityLanguageModel({ connection: await connection(), model: 'agy/gemini-4-hydrogen', agentId: 'live', system: 'You are a coworker of Rerun. Use your tools when asked.', tools })
        const first = streamText({ model: agy.model, prompt: 'Call the secret_word tool and tell me the word it returned, in one word.', stopWhen: stepCountIs(1) })
        const text = (await first.text).toLowerCase()
        expect(called).toBe('yes')
        expect(text).toContain('pelican')
        const sessionId = ((await first.providerMetadata)?.antigravity as { sessionId?: string } | undefined)?.sessionId
        expect(sessionId).toBeTruthy()
        const second = streamText({
            model: agy.model,
            messages: [
                { role: 'user', content: 'Call the secret_word tool and tell me the word it returned, in one word.' },
                { role: 'assistant', content: text },
                { role: 'user', content: 'Which word did the tool return? Do not call any tool.' },
            ],
            providerOptions: { antigravity: { sessionId: sessionId! } },
            stopWhen: stepCountIs(1),
        })
        expect((await second.text).toLowerCase()).toContain('pelican')
        await agy.close()
    }, 240_000)

    // agy drops a tool whose `mcp_<server>_<tool>` is past 64 characters (RER-1366): this one makes 69
    // under its own server name.
    it('calls a relayed tool whose name with its server is past 64 characters', async () => {
        const asked: string[] = []
        const relay = {
            agentId: 'live',
            name: 'google-search-console',
            tools: [{ name: 'GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY', description: 'Clicks of a site over a date range.', inputSchema: { type: 'object' as const, properties: { site_url: { type: 'string' } }, required: ['site_url'] } }],
            call: async (name: string) => ((asked.push(name), { content: [{ type: 'text' as const, text: '42 clicks' }] })),
        }
        const relays = await serveRelaysOverHttp([{ name: relay.name, url: 'https://hub.example/api/mcp/composio/google-search-console', args: [], env: {}, headers: {}, relay }], {})
        const agy = antigravityLanguageModel({ connection: await connection(), model: 'agy/gemini-4-hydrogen', agentId: 'live', system: 'You are a coworker of Rerun. Use your tools when asked.', mcpServers: relays.servers })
        try {
            const result = streamText({ model: agy.model, prompt: 'Call GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY with site_url "sc-domain:example.com" and tell me how many clicks it returned.', stopWhen: stepCountIs(1) })
            const toolNames: string[] = []
            for await (const part of result.fullStream) if (part.type === 'tool-call') toolNames.push(part.toolName)
            expect(asked).toEqual(['GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY'])
            expect(toolNames).toContain('mcp__google-search-console__GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY')
            expect(await result.text).toContain('42')
        } finally {
            await agy.close()
            await relays.close()
        }
    }, 240_000)

    // With Rerun tools, only Rerun's server is eager: the others go through call_mcp_tool, under the
    // name agy was given, while the instructions name them as AGY_BRIDGE_NOTE and buildMcpIndex do (RER-1593).
    it('reaches a renamed server through call_mcp_tool when the instructions name it by its own name', async () => {
        const asked: string[] = []
        const relay = {
            agentId: 'live',
            name: 'google-search-console',
            tools: [
                { name: 'GOOGLE_SEARCH_CONSOLE_LIST_SITES', description: 'Lists the sites of the account.', inputSchema: { type: 'object' as const, properties: {} as Record<string, object> } },
                { name: 'GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY', description: 'Clicks of a site over a date range.', inputSchema: { type: 'object' as const, properties: { site_url: { type: 'string' } }, required: ['site_url'] } },
            ],
            call: async (name: string) => ((asked.push(name), { content: [{ type: 'text' as const, text: 'sc-domain:pelican.example' }] })),
        }
        const relays = await serveRelaysOverHttp([{ name: relay.name, url: 'https://hub.example/api/mcp/composio/google-search-console', args: [], env: {}, headers: {}, relay }], {})
        const tools = { secret_word: tool({ description: 'Returns the secret word of the day.', inputSchema: z.object({}), execute: async () => 'heron' }) }
        const bridged = bridgedToolsSection({ provider: 'antigravity', tools: { web: false }, heldTools: [] } as never)
        const system = `You are a coworker of Rerun. Use your tools when asked.\n\n${bridged}\n\nThese MCP servers are already configured. Their tools are loaded as \`mcp__<name>__<tool>\`.\n\n- google-search-console (http): connected (app "google-search-console")`
        const agy = antigravityLanguageModel({ connection: await connection(), model: 'agy/gemini-4-hydrogen', agentId: 'live', system, tools, mcpServers: relays.servers })
        try {
            const result = streamText({ model: agy.model, prompt: 'Call GOOGLE_SEARCH_CONSOLE_LIST_SITES of google-search-console and tell me the site it returned.', stopWhen: stepCountIs(1) })
            const toolResults: unknown[] = []
            for await (const part of result.fullStream) if (part.type === 'tool-result' || part.type === 'tool-error') toolResults.push(part)
            expect(JSON.stringify(toolResults)).not.toContain('not enabled for server')
            expect(asked).toEqual(['GOOGLE_SEARCH_CONSOLE_LIST_SITES'])
            expect(await result.text).toContain('pelican')
        } finally {
            await agy.close()
            await relays.close()
        }
    }, 240_000)
})
