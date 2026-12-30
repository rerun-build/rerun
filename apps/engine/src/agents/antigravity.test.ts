import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-agy-model-'))
const { writeFakeAgy } = await import('../connections/__fixtures__/fake-agy.js')
const fake = writeFakeAgy(mkdtempSync(resolve(tmpdir(), 'rerun-fake-acp-')))
process.env.RERUN_AGY_PATH = fake.path

const { afterAll, beforeEach, describe, expect, it, vi } = await import('vitest')
const { generateText, tool } = await import('ai')
const { z } = await import('zod')
const { connectionConfigSchema } = await import('@rerun/contracts')
const { antigravityLanguageModel, withoutCodeFence } = await import('./antigravity.js')
const { acpMcpServers } = await import('./acp/mcp-servers.js')
const { stopAllAcpHosts } = await import('./acp/cli-host.js')
const { readAccountTier } = await import('../connections/agy-account.js')
const { readCliModels } = await import('../connections/cli-models.js')

type Connection = NonNullable<Parameters<typeof antigravityLanguageModel>[0]['connection']>
const connection: Connection = { id: 'agy1', config: connectionConfigSchema.parse({ name: 'Gemini', provider: 'antigravity', createdAt: new Date().toISOString() }), env: { ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'refresh-1' } }

type Part = { type: string; [key: string]: unknown }

const userTurn = (text: string) => ({ role: 'user' as const, content: [{ type: 'text' as const, text }] })

async function partsOf(model: ReturnType<typeof antigravityLanguageModel>['model'], prompt: unknown[], providerOptions?: Record<string, Record<string, string>>): Promise<Part[]> {
    const { stream } = await model.doStream({ prompt: prompt as never, providerOptions } as never)
    const parts: Part[] = []
    const reader = stream.getReader()
    for (;;) {
        const { done, value } = await reader.read()
        if (done) return parts
        parts.push(value as Part)
    }
}

const sent = (method: string) => fake.received().filter(message => message.method === method)

const TOOL_TURN = [
    { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Thinking it over.' }, messageId: 'step-1' },
    { sessionUpdate: 'tool_call', toolCallId: 'call_1', name: 'mcp_rerun_echo', status: 'in_progress', kind: 'other', title: 'Run mcp_rerun_echo', rawInput: { text: 'ping', toolSummary: 'Echo ping' } },
    { permission: { sessionUpdate: 'tool_call', toolCallId: 'call_1', name: 'mcp_rerun_echo', title: 'Run mcp_rerun_echo', rawInput: { text: 'ping' } } },
    { sessionUpdate: 'tool_call_update', toolCallId: 'call_1', name: 'mcp_rerun_echo', status: 'completed', kind: 'other', title: 'Run mcp_rerun_echo', rawOutput: '{"echoed":"ping"}' },
    { sessionUpdate: 'tool_call', toolCallId: 'call_2', status: 'in_progress', kind: 'execute', title: 'MCP Tool search_pages', rawInput: { ServerName: 'notion', ToolName: 'search_pages', Arguments: { query: 'q' } } },
    { sessionUpdate: 'tool_call_update', toolCallId: 'call_2', status: 'failed', kind: 'execute', title: 'MCP Tool search_pages', rawOutput: 'not found' },
    { permission: { sessionUpdate: 'tool_call', toolCallId: 'call_3', name: 'run_command', title: 'Run rm -rf /', kind: 'execute' } },
    { sessionUpdate: 'usage_update', used: 52_000, size: 1_048_576 },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'It said ' }, messageId: 'step-3' },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ping.' }, messageId: 'step-3' },
]

beforeEach(() => {
    stopAllAcpHosts()
    fake.set({ acp: { turn: TOOL_TURN } })
    fake.clearLog()
})

afterAll(() => stopAllAcpHosts())

describe('a turn on Antigravity', () => {
    it('streams the thought, the calls already run, the answer, the usage and the session it ran on', async () => {
        const agy = antigravityLanguageModel({ connection, model: 'agy/gemini-4-neon', agentId: 'agent-1', system: 'You are Ana.', effort: 'xhigh', fileReader: true })
        const parts = await partsOf(agy.model, [userTurn('Echo ping')])
        expect(parts.map(part => part.type)).toEqual([
            'stream-start',
            'response-metadata',
            'reasoning-start',
            'reasoning-delta',
            'reasoning-end',
            'tool-input-start',
            'tool-input-delta',
            'tool-input-end',
            'tool-call',
            'tool-result',
            'tool-input-start',
            'tool-input-delta',
            'tool-input-end',
            'tool-call',
            'tool-result',
            'text-start',
            'text-delta',
            'text-delta',
            'text-end',
            'finish',
        ])
        const calls = parts.filter(part => part.type === 'tool-call')
        expect(calls[0]).toMatchObject({ toolName: 'mcp__rerun__echo', input: '{"text":"ping"}', providerExecuted: true, dynamic: true })
        expect(calls[1]).toMatchObject({ toolName: 'mcp__notion__search_pages', input: '{"query":"q"}' })
        const results = parts.filter(part => part.type === 'tool-result')
        expect(results[0]).toMatchObject({ toolName: 'mcp__rerun__echo', result: { echoed: 'ping' } })
        expect(results[1]).toMatchObject({ toolName: 'mcp__notion__search_pages', result: 'not found', isError: true })
        const finish = parts.at(-1)!
        expect(finish).toMatchObject({ finishReason: { unified: 'stop', raw: 'end_turn' }, providerMetadata: { antigravity: { sessionId: 'session-1' } } })
        expect(finish.usage).toMatchObject({ inputTokens: { total: 500, noCache: 100, cacheRead: 400 }, outputTokens: { total: 30, text: 20, reasoning: 10 } })
        expect(agy.contextUsage()).toEqual({ usedTokens: 52_000, maxTokens: 500_000 })

        const newSession = sent('session/new')[0]!.params as { _meta: unknown; cwd: string }
        expect(newSession._meta).toEqual({ antigravity: { systemPrompt: { append: 'You are Ana.' } } })
        expect(newSession.cwd).toMatch(/connections\/agy1\/\.agy\/work$/)
        expect(sent('session/set_config_option').map(message => message.params)).toEqual([
            { sessionId: 'session-1', configId: 'model', value: 'gemini-4-neon' },
            { sessionId: 'session-1', configId: 'thought_level', value: 'xhigh' },
        ])
        expect(fake.received().filter(message => 'permission' in message)).toEqual([
            { permission: 'mcp_rerun_echo', outcome: { outcome: { outcome: 'selected', optionId: 'allow' } } },
            { permission: 'run_command', outcome: { outcome: { outcome: 'selected', optionId: 'deny' } } },
        ])
        expect(fake.received()[0]).toMatchObject({ argv: ['acp', expect.stringMatching(/--gemini-dir=.*\.agy\/\.gemini$/), '--app-data-dir=antigravity-cli', '--disable-telemetry', '--agent', 'rerun'] })
        await agy.close()
    })

    it('sends a new session the conversation so far, and a resumed one only the new message', async () => {
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }] } })
        const agy = antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        const history = [userTurn('First question'), { role: 'assistant', content: [{ type: 'text', text: 'First answer' }] }, userTurn('Second question')]
        await partsOf(agy.model, history)
        const first = sent('session/prompt')[0]!.params as { prompt: Array<{ text: string }> }
        expect(first.prompt[0]!.text).toContain('User: First question\n\nAssistant: First answer')
        expect(first.prompt.at(-1)!.text).toBe('Second question')
        fake.clearLog()
        await partsOf(agy.model, history, { antigravity: { sessionId: 'session-7' } })
        expect(sent('session/resume')[0]!.params).toMatchObject({ sessionId: 'session-7' })
        expect((sent('session/prompt')[0]!.params as { prompt: unknown[] }).prompt).toEqual([{ type: 'text', text: 'Second question' }])
    })

    it('starts over from the transcript when the session to resume is gone', async () => {
        fake.set({ acp: { goneSessions: ['session-old'], turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }] } })
        const agy = antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        const parts = await partsOf(agy.model, [userTurn('Hello')], { antigravity: { sessionId: 'session-old' } })
        expect(sent('session/new')).toHaveLength(1)
        expect(parts.at(-1)).toMatchObject({ type: 'finish' })
    })

    it('names a spent plan in the sentence the chat reads', async () => {
        fake.set({ acp: { stopReason: 'refusal', turn: [] } })
        const agy = antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        const error = (await partsOf(agy.model, [userTurn('Hello')])).find(part => part.type === 'error')
        expect(String((error?.error as Error).message)).toContain('Google AI plan limit reached')
    })

    it('refuses a model outside the account with the model it named', async () => {
        fake.set({ acp: { refusedModels: ['claude-opus-5-5'] } })
        const agy = antigravityLanguageModel({ connection, model: 'agy/claude-opus-5-5', agentId: 'agent-1' })
        await expect(agy.model.doStream({ prompt: [userTurn('Hello')] } as never)).rejects.toThrow('Google AI plan does not include `agy/claude-opus-5-5`')
    })

    it('hands Rerun tools to Antigravity on a server of their own, eagerly', async () => {
        fake.set({ acp: { turn: [] } })
        const tools = { echo: tool({ description: 'Echo.', inputSchema: z.object({ text: z.string() }), execute: async ({ text }) => text }) }
        const agy = antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', tools })
        await partsOf(agy.model, [userTurn('Hello')])
        const params = sent('session/new')[0]!.params as { mcpServers: Array<{ name: string; url: string; headers: Array<{ name: string; value: string }> }>; _meta: { antigravity: { eagerMcpServers?: string[] } } }
        expect(params.mcpServers[0]).toMatchObject({ type: 'http', name: 'rerun', url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/) })
        expect(params.mcpServers[0]!.headers[0]!.value).toMatch(/^Bearer [0-9a-f]{64}$/)
        expect(params._meta.antigravity.eagerMcpServers).toEqual(['rerun'])
        await agy.close()
    })

    it('runs as the agent with none of the tools of Antigravity, unless the run keeps its file reader', async () => {
        fake.set({ acp: { turn: [] } })
        // Each process writes its command line once; the session a turn closes behind it lands later.
        const started = () => fake.received().flatMap(message => ('argv' in message ? [message.argv] : []))
        const bare = antigravityLanguageModel({ connection: { ...connection, id: 'agy-bare' }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        await partsOf(bare.model, [userTurn('Hello')])
        expect(started()).toEqual([expect.arrayContaining(['--agent', 'rerun-readonly'])])

        const reader = antigravityLanguageModel({ connection: { ...connection, id: 'agy-reader' }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', fileReader: true })
        await partsOf(reader.model, [userTurn('Hello')])
        expect(started()).toEqual([expect.arrayContaining(['--agent', 'rerun-readonly']), expect.arrayContaining(['--agent', 'rerun'])])
    })

    // agy asks before reading outside its own folders, a file of the coworker's workspace included (RER-1385).
    it('lets the run that keeps its file reader read a file of its workspace, and no other', async () => {
        const readFile = { sessionUpdate: 'tool_call', toolCallId: 'call_read', name: 'read_file', title: 'Read image.png', kind: 'read', rawInput: { Path: '/home/rerun/rerun/agents/agent-1/workspace/chat-uploads/image.png' } }
        fake.set({ acp: { turn: [{ permission: readFile }, { permission: { ...readFile, name: undefined } }, { permission: { sessionUpdate: 'tool_call', toolCallId: 'call_cmd', name: 'run_command', title: 'Run ls', kind: 'execute' } }] } })
        const outcomes = () => fake.received().flatMap(message => ('permission' in message ? [[message.permission, (message.outcome as { outcome: { optionId?: string } }).outcome.optionId]] : []))

        const reader = antigravityLanguageModel({ connection: { ...connection, id: 'agy-read-file' }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', fileReader: true })
        await partsOf(reader.model, [userTurn('What is in the image?')])
        expect(outcomes()).toEqual([
            ['read_file', 'allow'],
            ['Read image.png', 'allow'],
            ['run_command', 'deny'],
        ])

        fake.clearLog()
        const bare = antigravityLanguageModel({ connection: { ...connection, id: 'agy-read-file-bare' }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        await partsOf(bare.model, [userTurn('What is in the image?')])
        expect(outcomes()).toEqual([
            ['read_file', 'deny'],
            ['Read image.png', 'deny'],
            ['run_command', 'deny'],
        ])
    })

    // The signal fired before the turn listened to it: without the check Antigravity ran the whole turn.
    it('sends no prompt for a run stopped while its session opened, and closes the session', async () => {
        const agy = antigravityLanguageModel({ connection: { ...connection, id: 'agy-stopped' }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        const stopped = new AbortController()
        stopped.abort()
        await expect(agy.model.doStream({ prompt: [userTurn('Hello')], abortSignal: stopped.signal } as never)).rejects.toThrow()
        expect(sent('session/new')).toHaveLength(1)
        expect(sent('session/prompt')).toHaveLength(0)
        expect(sent('session/close')).toHaveLength(1)
    })

    it('stops waiting for a refused sign-in to come back once the run is stopped', async () => {
        fake.set({ acp: { authRequired: true } })
        const agy = antigravityLanguageModel({ connection: { ...connection, id: 'agy-auth-stopped' }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', authRecheckDelaysMs: [60_000] })
        const stopped = new AbortController()
        const opening = agy.model.doStream({ prompt: [userTurn('Hello')], abortSignal: stopped.signal } as never)
        setTimeout(() => stopped.abort(), 300)
        await expect(opening).rejects.toThrow()
        expect(sent('session/new')).toHaveLength(1)
    })

    it('answers a one-shot call whole, its object out of a code fence', async () => {
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '```json\n{"ok":true}\n```' } }] } })
        const agy = antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        const { text } = await generateText({ model: agy.model, system: 'Summarise.', prompt: 'Text to summarise' })
        expect(text).toBe('```json\n{"ok":true}\n```')
        expect(withoutCodeFence(text)).toBe('{"ok":true}')
        expect((sent('session/new')[0]!.params as { _meta: unknown })._meta).toEqual({ antigravity: { systemPrompt: { append: 'Summarise.' } } })
    })

    it('takes the sign-in as refused only once it failed again, in the words the chat reads', async () => {
        fake.set({ acp: { authRequired: true } })
        const agy = antigravityLanguageModel({ connection: { ...connection, id: 'agy-auth' }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', authRecheckDelaysMs: [1, 1] })
        await expect(agy.model.doStream({ prompt: [userTurn('Hello')] } as never)).rejects.toThrow('Antigravity sign-in refused (401)')
        expect(sent('session/new')).toHaveLength(3)
    })

    it('rewrites a spent quota written as the text of the turn, never showing it as an answer', async () => {
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '⚠ Individual quota reached. ' }, messageId: 'step-1' }, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Please upgrade your subscription. Resets in 4m42s.' }, messageId: 'step-1' }] } })
        const agy = antigravityLanguageModel({ connection, model: 'agy/claude-opus-5-5', agentId: 'agent-1' })
        const parts = await partsOf(agy.model, [userTurn('Hello')])
        expect(parts.some(part => part.type === 'text-delta')).toBe(false)
        expect(String((parts.find(part => part.type === 'error')?.error as Error).message)).toMatch(/^Google AI plan limit reached: Claude and GPT models · resets \w{3} \d+, \d+:\d{2} [AP]M UTC$/)
    })

    it('hands over the link of an account Google wants verified', async () => {
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Eligibility check failed: Your current account is not eligible for Antigravity. Verify your account to continue: https://accounts.google.com/signin/continue?sarp=1' } }] } })
        const agy = antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        const error = (await partsOf(agy.model, [userTurn('Hello')])).find(part => part.type === 'error')
        expect((error?.error as Error).message).toBe('Google needs to verify this account · https://accounts.google.com/signin/continue?sarp=1')
    })

    describe('on an account Google turned Antigravity off for', () => {
        const DISABLED = 'This service has been disabled in this account for violation of Terms of Service.'
        const SUSPENDED = "Google suspended this account's Antigravity access"
        const agyOn = (id: string) => antigravityLanguageModel({ connection: { ...connection, id }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', authRecheckDelaysMs: [60_000] })
        const errorOf = (parts: Part[]) => (parts.find(part => part.type === 'error')?.error as Error).message

        it('says so when Google wrote it as the text of the turn, never showing it as an answer', async () => {
            fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'PERMISSION_DENIED (code 403): ' }, messageId: 'step-1' }, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: DISABLED }, messageId: 'step-1' }] } })
            const parts = await partsOf(agyOn('agy-suspended-text').model, [userTurn('Hello')])
            expect(parts.some(part => part.type === 'text-delta')).toBe(false)
            expect(errorOf(parts)).toBe(SUSPENDED)
        })

        it('says so when the turn is refused, whether the message or its details carry the sentence', async () => {
            fake.set({ acp: { promptError: { code: -32603, message: 'Internal error', data: { details: DISABLED } } } })
            expect(errorOf(await partsOf(agyOn('agy-suspended-turn').model, [userTurn('Hello')]))).toBe(SUSPENDED)
        })

        it('says so at once when no session opens, without trying the sign-in again', async () => {
            fake.set({ acp: { newSessionError: { code: -32000, message: `Authentication required: ${DISABLED}` } } })
            await expect(agyOn('agy-suspended-session').model.doStream({ prompt: [userTurn('Hello')] } as never)).rejects.toThrow(SUSPENDED)
            expect(sent('session/new')).toHaveLength(1)
        })
    })

    it('lets an answer about an API error through, whole, even cut right after those words', async () => {
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'API error' }, messageId: 'step-1' }, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 's in your code come from the missing token.' }, messageId: 'step-1' }] } })
        const parts = await partsOf(antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' }).model, [userTurn('Why?')])
        expect(parts.filter(part => part.type === 'text-delta').map(part => part.delta).join('')).toBe('API errors in your code come from the missing token.')
        expect(parts.some(part => part.type === 'error')).toBe(false)
    })

    it('lets an answer that only looked like a failure through, whole', async () => {
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '⚠ Careful: ' }, messageId: 'step-1' }, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'the file is large.' }, messageId: 'step-1' }] } })
        const agy = antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        const parts = await partsOf(agy.model, [userTurn('Hello')])
        expect(parts.filter(part => part.type === 'text-delta').map(part => part.delta).join('')).toBe('⚠ Careful: the file is large.')
        expect(parts.some(part => part.type === 'error')).toBe(false)
    })

    it('keeps the order of an answer that opened like a failure and went on in another message', async () => {
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '⚠ Careful.' }, messageId: 'step-1' }, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: ' Done.' }, messageId: 'step-2' }] } })
        const agy = antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        const parts = await partsOf(agy.model, [userTurn('Hello')])
        expect(parts.filter(part => part.type === 'text-delta').map(part => part.delta).join('')).toBe('⚠ Careful. Done.')
    })

    it('keeps the tier and the models the session listed for the connection', async () => {
        fake.set({ acp: { turn: [], tier: { id: 'free-tier', name: 'Antigravity Starter Quota' }, models: ['gemini-4-hydrogen'] } })
        const agy = antigravityLanguageModel({ connection: { ...connection, id: 'agy-free' }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        await partsOf(agy.model, [userTurn('Hello')])
        expect(readAccountTier('agy-free')).toEqual({ id: 'free-tier', name: 'Antigravity Starter Quota' })
        expect(readCliModels('agy-free')?.models).toEqual(['agy/gemini-4-hydrogen'])
    })

    it('refuses to run without a connection', async () => {
        const agy = antigravityLanguageModel({ connection: null, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        await expect(agy.model.doStream({ prompt: [userTurn('Hello')] } as never)).rejects.toThrow('No Google AI plan')
    })
})

// Every run reaches the coworker's servers through relays of its own, on a new port behind a new token.
describe('MCP servers across runs of one connection', () => {
    const GITHUB_TURN = [{ lazyCall: { server: 'github', tool: 'issue_read', toolCallId: 'call_gh' } }, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Read.' } }]
    const relayedGithub = (port: number) => [{ name: 'github', url: 'https://api.githubcopilot.com/mcp/', relayHttp: { url: `http://127.0.0.1:${port}/github`, bearerToken: `token-${port}` } }] as never
    const runWithGithub = (port: number) => antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', mcpServers: relayedGithub(port) })
    const githubResult = (parts: Part[]) => parts.find(part => part.type === 'tool-result' && part.toolName === 'mcp__github__issue_read')
    const processes = () => fake.received().flatMap(message => ('pid' in message ? [message.pid as number] : []))
    const alive = (pid: number) => {
        try {
            process.kill(pid, 0)
            return true
        } catch {
            return false
        }
    }

    it('keeps the servers of the next message under their names when it resumes the session', async () => {
        fake.set({ acp: { turn: GITHUB_TURN } })
        const first = await partsOf(runWithGithub(4001).model, [userTurn('Read issue 1019')])
        expect(githubResult(first)).toMatchObject({ result: 'issue_read answered' })
        const next = await partsOf(runWithGithub(4002).model, [userTurn('Read it again')], { antigravity: { sessionId: 'session-1' } })
        expect(githubResult(next)).toMatchObject({ result: 'issue_read answered' })
        expect(githubResult(next)).not.toHaveProperty('isError')
    })

    it('gives two runs at once a process each', async () => {
        fake.set({ acp: { turn: [{ waitMs: 300 }, ...GITHUB_TURN] } })
        const [one, two] = await Promise.all([partsOf(runWithGithub(4003).model, [userTurn('One')]), partsOf(runWithGithub(4004).model, [userTurn('Two')])])
        expect([githubResult(one), githubResult(two)]).toEqual([expect.objectContaining({ result: 'issue_read answered' }), expect.objectContaining({ result: 'issue_read answered' })])
        expect(processes()).toHaveLength(2)
    })

    it('stops the process of a run once its session closes, and keeps one process for the one-shot calls', async () => {
        fake.set({ acp: { turn: GITHUB_TURN } })
        await partsOf(runWithGithub(4005).model, [userTurn('Read issue 1019')])
        const [run] = processes()
        await vi.waitFor(() => expect(alive(run!)).toBe(false))

        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }] } })
        const oneShot = antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1' })
        await generateText({ model: oneShot.model, prompt: 'Summarise' })
        await generateText({ model: oneShot.model, prompt: 'Summarise again' })
        expect(processes()).toHaveLength(2)
        expect(alive(processes()[1]!)).toBe(true)
    })

    it('opens a new session in the same process when the one to resume is gone, then stops it', async () => {
        fake.set({ acp: { goneSessions: ['session-old'], turn: GITHUB_TURN } })
        const parts = await partsOf(runWithGithub(4007).model, [userTurn('Read issue 1019')], { antigravity: { sessionId: 'session-old' } })
        expect(sent('session/resume')).toHaveLength(1)
        expect(sent('session/new')).toHaveLength(1)
        expect(githubResult(parts)).toMatchObject({ result: 'issue_read answered' })
        expect(githubResult(parts)).not.toHaveProperty('isError')
        const [run] = processes()
        expect(processes()).toHaveLength(1)
        await vi.waitFor(() => expect(alive(run!)).toBe(false))
    })

    it('stops the process of a run whose session never opened', async () => {
        fake.set({ acp: { authRequired: true } })
        const agy = antigravityLanguageModel({ connection: { ...connection, id: 'agy-auth-run' }, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', mcpServers: relayedGithub(4008), authRecheckDelaysMs: [1] })
        await expect(agy.model.doStream({ prompt: [userTurn('Hello')] } as never)).rejects.toThrow('Antigravity sign-in refused (401)')
        expect(sent('session/new')).toHaveLength(2)
        const [run] = processes()
        expect(processes()).toHaveLength(1)
        await vi.waitFor(() => expect(alive(run!)).toBe(false))
    })

    it('stops the process of a run still going when the connection goes', async () => {
        fake.set({ acp: { turn: [{ waitMs: 30_000 }] } })
        const { stream } = await runWithGithub(4006).model.doStream({ prompt: [userTurn('Wait')] } as never)
        await vi.waitFor(() => expect(sent('session/prompt')).toHaveLength(1))
        const [run] = processes()
        stopAllAcpHosts()
        await vi.waitFor(() => expect(alive(run!)).toBe(false))
        await stream.cancel()
    })
})

describe('acpMcpServers', () => {
    it('hands the relays over HTTP with their token, the servers it can dial as they are, and drops the rest', () => {
        expect(
            acpMcpServers([
                { name: 'rerun', url: 'http://x' },
                { name: 'notion', url: 'https://mcp.notion.com/mcp', relayHttp: { url: 'http://127.0.0.1:9/notion', bearerToken: 't' } },
                { name: 'local', command: 'npx', args: ['server'], env: { KEY: 'v' } },
                { name: 'remote', url: 'https://example.com/mcp', headers: { 'x-key': 'k' } },
                { name: 'legacy', url: 'https://example.com/sse' },
                { name: 'linked', url: 'https://example.com/mcp', runsOn: 'computer-1' },
            ] as never),
        ).toEqual([
            { type: 'http', name: 'notion', url: 'http://127.0.0.1:9/notion', headers: [{ name: 'Authorization', value: 'Bearer t' }] },
            { name: 'local', command: 'npx', args: ['server'], env: [{ name: 'KEY', value: 'v' }] },
            { type: 'http', name: 'remote', url: 'https://example.com/mcp', headers: [{ name: 'x-key', value: 'k' }] },
        ])
    })

    // agy drops a tool whose `mcp_<server>_<tool>` is past 64 characters, then refuses every call to it
    // as "not enabled for server" (RER-1366, two production boxes on 17/12/2026).
    const SEARCH_CONSOLE = ['GOOGLE_SEARCH_CONSOLE_LIST_SITES', 'GOOGLE_SEARCH_CONSOLE_INSPECT_URL', 'GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY']
    const BUSINESS_PROFILE = ['GOOGLE_BUSINESS_PROFILE_GET_MEDIA', 'GOOGLE_BUSINESS_PROFILE_CREATE_LOCAL_POST', 'GOOGLE_BUSINESS_PROFILE_LIST_SEARCH_KEYWORD_IMPRESSIONS']
    const relayed = (name: string, tools: string[]) => ({
        name,
        url: `https://hub.example/api/mcp/composio/${name}`,
        relay: { agentId: 'a1', name, tools: tools.map(tool => ({ name: tool, inputSchema: { type: 'object' } })), call: async () => ({ content: [] }) },
        relayHttp: { url: `http://127.0.0.1:9/${name}`, bearerToken: 't' },
    })
    const AGY_TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/

    it('names a relayed server so that every tool of it fits the 64 characters agy takes', () => {
        const servers = [relayed('google-search-console', SEARCH_CONSOLE), relayed('google-business-profile-z9otgd', BUSINESS_PROFILE), relayed('notion', ['search_pages'])]
        const named = acpMcpServers(servers as never)
        for (const [index, server] of servers.entries()) {
            for (const tool of server.relay.tools) expect(`mcp_${named[index]!.name}_${tool.name}`).toMatch(AGY_TOOL_NAME)
        }
        expect(named.map(server => server.name)).toEqual(['gsc', 'gbpz', 'notion'])
    })

    // A coworker with Rerun tools reaches its other servers through call_mcp_tool, under the name
    // agy was given: told only the long one, the model sent it and every call was refused (RER-1593).
    it('tells the model the short name of each renamed server, and nothing when none is', async () => {
        fake.set({ acp: { turn: [] } })
        const servers = [relayed('google-search-console', SEARCH_CONSOLE), relayed('notion', ['search_pages'])]
        await partsOf(antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', system: 'You are Ana.', mcpServers: servers as never }).model, [userTurn('List my sites')])
        const append = (sent('session/new')[0]!.params as { _meta: { antigravity: { systemPrompt: { append: string } } } })._meta.antigravity.systemPrompt.append
        expect(append).toMatch(/^You are Ana\.\n\n/)
        expect(append).toContain('google-search-console is gsc')
        expect(append).toContain('call_mcp_tool')
        expect(append).not.toContain('notion')

        fake.clearLog()
        await partsOf(antigravityLanguageModel({ connection, model: 'agy/gemini-4-hydrogen', agentId: 'agent-1', system: 'You are Ana.', mcpServers: [relayed('notion', ['search_pages'])] as never }).model, [userTurn('Search')])
        expect((sent('session/new')[0]!.params as { _meta: unknown })._meta).toEqual({ antigravity: { systemPrompt: { append: 'You are Ana.' } } })
    })

    it('tells two short names apart, and from the plain name of another server', () => {
        const servers = [relayed('google-search-console', SEARCH_CONSOLE), relayed('gsc', ['list']), relayed('global-search-catalog', SEARCH_CONSOLE)]
        expect(acpMcpServers(servers as never).map(server => server.name)).toEqual(['gs2', 'gsc', 'gs3'])
    })
})
