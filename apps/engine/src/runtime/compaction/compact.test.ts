import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-compact-'))
process.env.RERUN_API_KEY = ''

type Row = { id: string; role: string; contentJson: string; createdAt: string }

const { SUMMARY } = vi.hoisted(() => ({ SUMMARY: '## Historical Task Snapshot\nCondensed history.' }))

const state = vi.hoisted(() => ({
    rows: [] as Row[],
    checkpoint: null as null | { summaryJson: string; throughCreatedAt: string },
    afterArgs: [] as Array<{ id: string; createdAt: string } | undefined>,
    saved: [] as unknown[],
    summary: `  ${SUMMARY}  ` as string | Error,
    prompts: [] as Array<Record<string, unknown>>,
    cliAuth: [] as Array<{ provider: string; beforeSummary: number }>,
    steps: [] as Array<Record<string, unknown>>,
    providerMetadata: undefined as Record<string, Record<string, never>> | undefined,
    reasoningTokens: 0,
    refusesTemperature: false,
    lastRun: undefined as undefined | { id: string; model: string; provider: string; finishedAt: string; usageJson: string | null },
    lastStep: undefined as undefined | { inputTokens: number; outputTokens: number },
}))

// These tests size their histories at four characters to the token; what each model really counts
// is checked against real requests in estimate.calibration.test.ts.
vi.mock('./estimate.js', async importOriginal => ({ ...(await importOriginal<typeof import('./estimate.js')>()), modelCharsPerToken: () => 4 }))

vi.mock('../../agents/providers.js', async () => {
    const { MockLanguageModelV3 } = await import('ai/test')
    return {
        modelFor: () =>
            new MockLanguageModelV3({
                doGenerate: async options => {
                    state.prompts.push(options as unknown as Record<string, unknown>)
                    if (state.summary instanceof Error) throw state.summary
                    if (state.refusesTemperature && options.temperature !== undefined) throw new Error("Unsupported parameter: 'temperature' is not supported with this model.")
                    // A reasoning model counts its thought in the output: past the ceiling, it never gets to write.
                    if (state.reasoningTokens && (options.maxOutputTokens ?? Infinity) <= state.reasoningTokens) {
                        return {
                            content: [{ type: 'reasoning', text: 'thinking…' }],
                            finishReason: { unified: 'length', raw: 'length' },
                            usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: options.maxOutputTokens, text: 0, reasoning: options.maxOutputTokens } },
                            warnings: [],
                        }
                    }
                    return {
                        content: [{ type: 'text', text: state.summary }],
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
                        warnings: [],
                        ...(state.providerMetadata ? { providerMetadata: state.providerMetadata } : {}),
                    }
                },
            }),
    }
})
vi.mock('../../connections/cli-auth.js', () => ({
    ensureCliAuth: async (provider: string) => {
        state.cliAuth.push({ provider, beforeSummary: state.prompts.length })
        return () => {}
    },
}))
vi.mock('../../db/repos/messages.js', () => ({
    listMessagesAfter: async (_agentId: string, _sessionId: string, after?: { id: string; createdAt: string }) => {
        state.afterArgs.push(after)
        return state.rows
    },
}))
vi.mock('../../db/repos/telemetry.js', () => ({
    insertRunStep: async (_agentId: string, row: Record<string, unknown>) => {
        state.steps.push(row)
    },
    lastConversationStep: async () => state.lastStep,
}))
vi.mock('../../db/repos/runs.js', () => ({ latestFinishedRun: async () => state.lastRun }))
vi.mock('../../db/repos/checkpoints.js', () => ({
    getLatestCheckpoint: async () => state.checkpoint,
    saveCheckpoint: async (_agentId: string, _sessionId: string, input: unknown) => {
        state.saved.push(input)
        return input
    },
}))

const { afterEach, describe, expect, it } = await import('vitest')
const { prepareRunHistory } = await import('./compact.js')
const { mkdir, writeFile } = await import('node:fs/promises')
const { join } = await import('node:path')
const { workspaceDir } = await import('../../config/paths.js')
const { codexThreadToResume, forgetCodexThread, rememberCodexThread } = await import('../../agents/codex-threads.js')

const CHUNK = 40_000

function row(index: number, role: string, content: unknown): Row {
    return { id: `m${index}`, role, contentJson: JSON.stringify(content), createdAt: `2026-01-01T00:00:${String(index).padStart(2, '0')}.000Z` }
}

function longHistory(): Row[] {
    const rows = [
        row(0, 'user', [
            { type: 'text', text: 'first question ' + 'x'.repeat(CHUNK) },
            { type: 'text', text: '<relevant_memories>\n- (fact) RECALLED MEMORY\n</relevant_memories>', providerOptions: { rerun: { context: true } } },
        ]),
        row(1, 'assistant', [
            { type: 'text', text: 'Listing files.' },
            { type: 'tool-call', toolCallId: 'c1', toolName: 'shell_exec', input: { command: 'ls' } },
        ]),
        row(2, 'tool', [{ type: 'tool-result', toolCallId: 'c1', toolName: 'shell_exec', output: { type: 'json', value: 'y'.repeat(CHUNK) } }]),
        row(3, 'assistant', [
            { type: 'reasoning', text: 'SECRET THOUGHT' },
            { type: 'text', text: 'z'.repeat(CHUNK) },
        ]),
    ]
    for (let i = 4; i < 12; i++) rows.push(row(i, i % 2 ? 'assistant' : 'user', `${i}`.padEnd(CHUNK, '.')))
    return rows
}

function context(model = 'gpt-4o', extra: Record<string, unknown> = {}) {
    const writes: Array<{ type: string; id: string; data: Record<string, unknown> }> = []
    const logger = { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }
    const ctx = { agent: { id: 'compact-agent', resolved: { provider: 'openai', model, connection: null } }, sessionId: 'sess', provider: 'openai', model, logger, writer: { write: (chunk: never) => writes.push(chunk) }, ...extra } as never
    return { ctx, writes, logger }
}

afterEach(() => {
    state.rows = []
    state.checkpoint = null
    state.afterArgs = []
    state.saved = []
    state.summary = `  ${SUMMARY}  `
    state.prompts = []
    state.cliAuth = []
    state.steps = []
    state.providerMetadata = undefined
    state.reasoningTokens = 0
    state.refusesTemperature = false
    state.lastRun = undefined
    state.lastStep = undefined
})

describe('prepareRunHistory', () => {
    it('returns the history as stored when the model window is unknown', async () => {
        state.rows = longHistory()
        const { ctx, writes } = context('no-such-model')

        const history = await prepareRunHistory(ctx, 'system')

        expect(history).toHaveLength(12)
        expect(state.afterArgs).toEqual([undefined])
        expect(state.prompts).toHaveLength(0)
        expect(writes).toHaveLength(0)
    })

    // RER-314: an earlier summary has no copy to read again, a cut tool result does.
    it('keeps the earlier summary whole and cuts the tool results to make room', async () => {
        const prior = `## Historical Task Snapshot\nPRIOR ${'s'.repeat(100_000)} END OF PRIOR`
        state.checkpoint = { summaryJson: JSON.stringify({ role: 'user', content: prior }), throughCreatedAt: 't' }
        state.rows = [
            row(0, 'user', 'go on'),
            ...Array.from({ length: 8 }, (_, i) => [
                row(1 + 2 * i, 'assistant', [{ type: 'tool-call', toolCallId: `c${i}`, toolName: 'shell_exec', input: { command: `step ${i}` } }]),
                row(2 + 2 * i, 'tool', [{ type: 'tool-result', toolCallId: `c${i}`, toolName: 'shell_exec', output: { type: 'text', value: `${i}`.padEnd(CHUNK, '.') } }]),
            ]).flat(),
        ]
        const { ctx } = context()

        await prepareRunHistory(ctx, 'system')

        expect(state.prompts).toHaveLength(1)
        const prompt = JSON.stringify(state.prompts[0].prompt)
        expect(prompt).toContain(JSON.stringify(prior).slice(1, -1))
        expect(prompt).toContain('characters cut]')
    })

    // 8 rows of 20,000 characters: 40,000 tokens at four to the token, under the 96,000 of gpt-4o.
    function shortHistory(): Row[] {
        return Array.from({ length: 8 }, (_, i) => row(i, i % 2 ? 'assistant' : 'user', `${i}`.padEnd(20_000, '.')))
    }

    // A model that counts denser than the estimate sends more than it says: the previous run's last
    // call is what the model really read.
    it('compacts before the turn when the previous run measured past the threshold the estimate stays under', async () => {
        state.rows = shortHistory()
        state.lastRun = { id: 'run-1', model: 'gpt-4o', provider: 'openai', finishedAt: '2026-01-01T00:01:00.000Z', usageJson: null }
        state.lastStep = { inputTokens: 95_000, outputTokens: 2_000 }
        const { ctx } = context()

        const history = await prepareRunHistory(ctx, 'system')

        expect(state.prompts).toHaveLength(1)
        expect(state.saved).toHaveLength(1)
        expect(JSON.stringify(history[0])).toContain('Condensed history.')
    })

    // An API has no prompt of its own the engine cannot see: what the measure holds over the estimate
    // is the estimate's error, and the history is summarised all the same.
    it('compacts an API model whose measure runs far past the estimate of its history', async () => {
        state.rows = shortHistory()
        state.lastRun = { id: 'run-1', model: 'gpt-4o', provider: 'openai', finishedAt: '2026-01-01T00:01:00.000Z', usageJson: null }
        state.lastStep = { inputTokens: 98_000, outputTokens: 2_000 }
        const { ctx } = context()

        await prepareRunHistory(ctx, 'system')

        expect(state.prompts).toHaveLength(1)
        expect(state.saved).toHaveLength(1)
    })

    it('takes the context gauge of a CLI run, never its step, which adds up every call of the turn', async () => {
        state.rows = shortHistory()
        state.lastRun = { id: 'run-1', model: 'gpt-4o', provider: 'codex', finishedAt: '2026-01-01T00:01:00.000Z', usageJson: JSON.stringify({ inputTokens: 900_000, context: { usedTokens: 50_000, maxTokens: 272_000 } }) }
        state.lastStep = { inputTokens: 900_000, outputTokens: 2_000 }
        const { ctx } = context()

        await prepareRunHistory(ctx, 'system')

        expect(state.prompts).toHaveLength(0)
    })

    // RER-851, the shape of a coworker on the Claude subscription (08/12/2026): its CLI read 402K tokens
    // on a brand-new session, its own prompt and servers, which no summary can shrink.
    const CLI_GAUGE = JSON.stringify({ context: { usedTokens: 402_225, maxTokens: 1_000_000 } })
    const claudeContext = () => context('claude-opus-5-5', { provider: 'claude' })

    it('leaves a short conversation whole when the CLI measures its own prompt past the threshold', async () => {
        state.rows = [
            row(0, 'user', [
                { type: 'text', text: 'hello' },
                { type: 'text', text: `<workspace_state>\n${'s'.repeat(117_000)}\n</workspace_state>`, providerOptions: { rerun: { context: true } } },
            ]),
            row(1, 'assistant', `hi ${'y'.repeat(42_000)}`),
        ]
        state.lastRun = { id: 'run-1', model: 'claude-opus-5-5', provider: 'claude', finishedAt: '2026-01-01T00:01:00.000Z', usageJson: CLI_GAUGE }

        await prepareRunHistory(claudeContext().ctx, 'system')

        expect(state.prompts).toHaveLength(0)
    })

    it('does not summarise again on the turn after a summary when the CLI still measures past the threshold', async () => {
        state.checkpoint = { summaryJson: JSON.stringify({ role: 'user', content: SUMMARY }), throughCreatedAt: 't', createdAt: '2026-01-01T00:00:30.000Z' } as never
        state.rows = Array.from({ length: 4 }, (_, i) => row(20 + i, i % 2 ? 'assistant' : 'user', `${i}`.padEnd(30_000, '.')))
        state.lastRun = { id: 'run-1', model: 'claude-opus-5-5', provider: 'claude', finishedAt: '2026-01-01T00:01:00.000Z', usageJson: CLI_GAUGE }

        await prepareRunHistory(claudeContext().ctx, 'system')

        expect(state.prompts).toHaveLength(0)
        expect(state.saved).toHaveLength(0)
    })

    // RER-954, a Codex coworker of a customer (04/12/2026): a resumed thread replays its whole history and
    // ignores the summary, so five summaries were paid while its context kept climbing to 446K.
    describe('a Codex thread', () => {
        const codexRows = (count: number) => Array.from({ length: count }, (_, i) => row(i, i % 2 ? 'assistant' : 'user', `${i}`.padEnd(CHUNK, '.')))
        const resumable = (count: number) => codexThreadToResume('compact-agent', 'sess', 'conn', `m${count - 1}`)
        const keepThread = (count: number) => rememberCodexThread('compact-agent', 'sess', { threadId: 'thread-1', connectionId: 'conn', throughMessageId: `m${count - 1}` })
        afterEach(() => forgetCodexThread('compact-agent', 'sess'))

        it('is not resumed after a summary, so the run starts a new one from the summary', async () => {
            state.rows = codexRows(18)
            state.lastRun = { id: 'run-1', model: 'gpt-6-sol', provider: 'codex', finishedAt: '2026-01-01T00:01:00.000Z', usageJson: JSON.stringify({ context: { usedTokens: 230_000, maxTokens: 272_000 } }) }
            keepThread(18)

            await prepareRunHistory(context('gpt-6-sol', { provider: 'codex' }).ctx, 'system')

            expect(state.saved).toHaveLength(1)
            expect(resumable(18)).toBeUndefined()
        })

        it('is not resumed when the summary is skipped because the thread alone measures past the threshold', async () => {
            state.rows = codexRows(4)
            state.lastRun = { id: 'run-1', model: 'gpt-6-sol', provider: 'codex', finishedAt: '2026-01-01T00:01:00.000Z', usageJson: JSON.stringify({ context: { usedTokens: 230_000, maxTokens: 272_000 } }) }
            keepThread(4)

            await prepareRunHistory(context('gpt-6-sol', { provider: 'codex' }).ctx, 'system')

            expect(state.prompts).toHaveLength(0)
            expect(resumable(4)).toBeUndefined()
        })

        it('is resumed when nothing was summarised', async () => {
            state.rows = codexRows(4)
            keepThread(4)

            await prepareRunHistory(context('gpt-6-sol', { provider: 'codex' }).ctx, 'system')

            expect(state.saved).toHaveLength(0)
            expect(resumable(4)).toBe('thread-1')
        })
    })

    it('leaves aside a measure taken before the latest summary, or on another model', async () => {
        state.rows = shortHistory()
        state.lastStep = { inputTokens: 200_000, outputTokens: 2_000 }
        state.checkpoint = { summaryJson: JSON.stringify({ role: 'user', content: SUMMARY }), throughCreatedAt: 't', createdAt: '2026-01-01T00:02:00.000Z' } as never
        state.lastRun = { id: 'run-1', model: 'gpt-4o', provider: 'openai', finishedAt: '2026-01-01T00:01:00.000Z', usageJson: null }
        await prepareRunHistory(context().ctx, 'system')

        state.checkpoint = null
        state.lastRun = { id: 'run-1', model: 'gpt-5.5', provider: 'openai', finishedAt: '2026-01-01T00:01:00.000Z', usageJson: null }
        await prepareRunHistory(context().ctx, 'system')

        expect(state.prompts).toHaveLength(0)
    })

    // A page read in an earlier turn is saved whole: the model reads it again from there when it needs
    // it, rather than every later call paying for it. A result with no copy stays as it came.
    it('sends the saved results of earlier turns as their pointer, and a result with no copy whole', async () => {
        const page = `[200] https://example.com\nSaved whole: .rerun/pages/example.md (read or grep it for anything this result leaves out)\n\n${'p'.repeat(5_000)}`
        await mkdir(join(workspaceDir('compact-agent'), '.rerun/pages'), { recursive: true })
        await writeFile(join(workspaceDir('compact-agent'), '.rerun/pages/example.md'), 'the page')
        state.rows = [
            row(0, 'user', 'read the page'),
            row(1, 'assistant', [{ type: 'tool-call', toolCallId: 'c1', toolName: 'web_fetch', input: { url: 'https://example.com' } }, { type: 'tool-call', toolCallId: 'c2', toolName: 'db_query', input: { sql: 'select 1' } }]),
            row(2, 'tool', [
                { type: 'tool-result', toolCallId: 'c1', toolName: 'web_fetch', output: { type: 'text', value: page } },
                { type: 'tool-result', toolCallId: 'c2', toolName: 'db_query', output: { type: 'text', value: 'r'.repeat(5_000) } },
            ]),
            row(3, 'assistant', 'Read.'),
        ]
        const history = JSON.stringify(await prepareRunHistory(context().ctx, 'system'))

        expect(history).not.toContain('p'.repeat(100))
        expect(history).toContain('the whole page is saved at .rerun/pages/example.md')
        expect(history).toContain('r'.repeat(5_000))
    })

    it('strips the reasoning of stored turns', async () => {
        state.rows = [row(0, 'assistant', [{ type: 'reasoning', text: 'hmm' }, { type: 'text', text: 'answer' }])]
        const { ctx } = context('no-such-model')

        expect(await prepareRunHistory(ctx, 'system')).toEqual([{ role: 'assistant', content: [{ type: 'text', text: 'answer' }] }])
    })

    // RER-769: Reflection Beam refuses an earlier turn that comes back without its reasoning.
    it('keeps the reasoning of stored turns for an OpenCode chat model, still drops a turn left with reasoning alone', async () => {
        state.rows = [
            row(0, 'user', [{ type: 'text', text: 'hi' }]),
            row(1, 'assistant', [{ type: 'reasoning', text: 'A greeting.' }, { type: 'text', text: 'Hello!' }]),
            row(2, 'user', [{ type: 'text', text: 'again' }]),
            row(3, 'assistant', [{ type: 'reasoning', text: 'Cut off.' }]),
            row(4, 'assistant', [{ type: 'reasoning', text: 'Offer replies.' }, { type: 'tool-call', toolCallId: 'q1', toolName: 'suggest_replies', input: { replies: ['Go on'] } }]),
        ]
        const { ctx } = context('go/deepseek-v4-pro', { provider: 'opencode' })

        expect(await prepareRunHistory(ctx, 'system')).toEqual([
            { role: 'user', content: [{ type: 'text', text: 'hi' }] },
            { role: 'assistant', content: [{ type: 'reasoning', text: 'A greeting.' }, { type: 'text', text: 'Hello!' }] },
            { role: 'user', content: [{ type: 'text', text: 'again' }] },
        ])
    })

    // A turn cut off while the model was still thinking: replayed empty, Mistral refuses the whole
    // request ("Assistant message must have either content or tool_calls").
    it('drops a stored turn that held nothing but reasoning', async () => {
        state.rows = [row(0, 'user', [{ type: 'text', text: 'hi' }]), row(1, 'assistant', [{ type: 'reasoning', text: 'The user said hi.' }]), row(2, 'user', [{ type: 'text', text: 'again' }])]
        const { ctx } = context('no-such-model')

        expect(await prepareRunHistory(ctx, 'system')).toEqual([
            { role: 'user', content: [{ type: 'text', text: 'hi' }] },
            { role: 'user', content: [{ type: 'text', text: 'again' }] },
        ])
    })

    // The old tool's calls fill stored turns; a model that reads them imitates a call that no
    // longer exists. A call-first turn held nothing but the call, and goes with it.
    it('drops the calls of the old quick replies tool, and the turn that only held one', async () => {
        state.rows = [
            row(0, 'assistant', [{ type: 'tool-call', toolCallId: 'q1', toolName: 'mcp__rerun__suggest_replies', input: { replies: ['Go on'] } }]),
            row(1, 'tool', [{ type: 'tool-result', toolCallId: 'q1', toolName: 'mcp__rerun__suggest_replies', output: { type: 'text', value: 'Shown.' } }]),
            row(2, 'assistant', [{ type: 'text', text: 'answer' }, { type: 'tool-call', toolCallId: 'q2', toolName: 'suggest_replies', input: { replies: ['Go on'] } }, { type: 'tool-call', toolCallId: 'c1', toolName: 'shell_exec', input: {} }]),
        ]
        const { ctx } = context('no-such-model')

        expect(await prepareRunHistory(ctx, 'system')).toEqual([
            { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'q1', toolName: 'mcp__rerun__suggest_replies', output: { type: 'text', value: 'Shown.' } }] },
            { role: 'assistant', content: [{ type: 'text', text: 'answer' }, { type: 'tool-call', toolCallId: 'c1', toolName: 'shell_exec', input: {} }] },
        ])
    })

    it('leaves a history under 75% of the window alone', async () => {
        state.rows = [row(0, 'user', 'hello'), row(1, 'assistant', 'hi')]
        const { ctx, writes } = context()

        const history = await prepareRunHistory(ctx, 'system')

        expect(history).toEqual([
            { role: 'user', content: 'hello' },
            { role: 'assistant', content: 'hi' },
        ])
        expect(state.prompts).toHaveLength(0)
        expect(writes).toHaveLength(0)
    })

    it('reads only past the last checkpoint and puts its summary first', async () => {
        const prior = { role: 'user', content: 'EARLIER SUMMARY' }
        state.checkpoint = { summaryJson: JSON.stringify(prior), throughMessageId: 'm-through', throughCreatedAt: '2025-12-31T00:00:00.000Z' } as never
        state.rows = [row(0, 'user', 'next')]
        const { ctx } = context()

        const history = await prepareRunHistory(ctx, 'system')

        expect(state.afterArgs).toEqual([{ id: 'm-through', createdAt: '2025-12-31T00:00:00.000Z' }])
        expect(history).toEqual([prior, { role: 'user', content: 'next' }])
    })

    it('does not compact when the recent tail already covers every stored message', async () => {
        state.rows = [row(0, 'user', 'short'), row(1, 'assistant', 'reply')]
        const { ctx, writes } = context()

        const history = await prepareRunHistory(ctx, 'x'.repeat(400_000))

        expect(history).toHaveLength(2)
        expect(state.prompts).toHaveLength(0)
        expect(writes).toHaveLength(0)
    })

    it('does not compact a lone prior summary followed by a tail that fits', async () => {
        state.checkpoint = { summaryJson: JSON.stringify({ role: 'user', content: 'S' }), throughCreatedAt: 't' }
        state.rows = [row(0, 'user', 'short')]
        const { ctx } = context()

        expect(await prepareRunHistory(ctx, 'x'.repeat(400_000))).toHaveLength(2)
        expect(state.saved).toHaveLength(0)
    })

    it('summarises everything before the tail, saves a checkpoint and reports progress', async () => {
        state.rows = longHistory()
        const { ctx, writes, logger } = context()

        const history = await prepareRunHistory(ctx, 'system')

        expect(state.prompts).toHaveLength(1)
        const call = state.prompts[0]
        expect(call.maxOutputTokens).toBe(28_000)
        expect(call.temperature).toBeUndefined()
        const prompt = JSON.stringify(call.prompt)
        expect(prompt).toContain('dense handoff summary')
        expect(prompt).toContain('[user]')
        expect(prompt).toContain('first question')
        expect(prompt).toContain('→ called shell_exec')
        expect(prompt).toContain('← shell_exec result:')
        // Eight messages of 40,000 characters overflow the budget of gpt-4o's 96k threshold on their
        // own: the result of `ls` gives way whole before they do, then each of them keeps its head.
        expect(prompt).not.toContain('[pruned]')
        expect(prompt).not.toContain('y'.repeat(100))
        expect(prompt).toContain(`first question ${'x'.repeat(20_000)}`)
        expect(prompt).toContain('characters cut]')
        const [system, user] = call.prompt as [{ content: string }, { content: Array<{ text: string }> }]
        expect(system.content.length + user.content.map(part => part.text).join('').length).toBeLessThanOrEqual((96_000 - 12_000) * 3)
        expect(prompt).not.toContain('SECRET THOUGHT')
        expect(prompt).not.toContain('RECALLED MEMORY')
        expect(prompt).not.toContain('10....')

        expect(state.saved).toHaveLength(1)
        const saved = state.saved[0] as { summaryMessage: { role: string; content: string }; throughMessageId: string; throughCreatedAt: string }
        expect(saved.throughMessageId).toBe('m9')
        expect(saved.throughCreatedAt).toBe(state.rows[9].createdAt)
        expect(saved.summaryMessage.role).toBe('user')
        expect(saved.summaryMessage.content).toMatch(/^The following is a compacted summary[\s\S]*\n\n## Historical Task Snapshot\nCondensed history\.$/)

        expect(history).toEqual([saved.summaryMessage, { role: 'user', content: '10'.padEnd(CHUNK, '.') }, { role: 'assistant', content: '11'.padEnd(CHUNK, '.') }])

        expect(writes).toHaveLength(2)
        expect(writes[0]).toEqual({ type: 'data-compaction', id: expect.any(String), data: { status: 'running' } })
        expect(writes[1]).toEqual({ type: 'data-compaction', id: writes[0].id, data: { status: 'done', messagesCompacted: 10, tokensRecovered: expect.any(Number) } })
        expect(writes[1].data.tokensRecovered).toBeGreaterThan(0)
        expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ messagesCompacted: 10 }), 'context compacted')
    })

    // A CLI reads its token at spawn, and the run only refreshed it after the history was prepared:
    // a compaction on a token that lapsed failed with "OAuth access token has expired".
    it('refreshes the CLI login before it summarises', async () => {
        state.rows = longHistory()
        const { ctx } = context()

        await prepareRunHistory(ctx, 'system')

        expect(state.cliAuth).toEqual([{ provider: 'openai', beforeSummary: 0 }])
        expect(state.prompts).toHaveLength(1)
    })

    it('points the checkpoint at the last row summarised when a stored turn is left out', async () => {
        const [first, ...rest] = longHistory()
        state.rows = [first, { ...row(0, 'assistant', [{ type: 'reasoning', text: 'cut while thinking' }]), id: 'cut' }, ...rest]
        const { ctx, writes } = context()

        await prepareRunHistory(ctx, 'system')

        expect((state.saved[0] as { throughMessageId: string }).throughMessageId).toBe('m9')
        expect(writes[1].data.messagesCompacted).toBe(10)
    })

    it('folds the prior summary into the new one and points the checkpoint at the right row', async () => {
        state.checkpoint = { summaryJson: JSON.stringify({ role: 'user', content: 'EARLIER SUMMARY' }), throughCreatedAt: 't' }
        state.rows = longHistory()
        const { ctx, writes } = context()

        const history = await prepareRunHistory(ctx, 'system')

        expect(JSON.stringify(state.prompts[0].prompt)).toContain('EARLIER SUMMARY')
        expect((state.saved[0] as { throughMessageId: string }).throughMessageId).toBe('m9')
        expect(writes[1].data.messagesCompacted).toBe(10)
        expect(history).toHaveLength(3)
        expect(JSON.stringify(history[0])).not.toContain('EARLIER SUMMARY')
    })

    it('goes on uncompacted when the summary call fails', async () => {
        state.rows = longHistory()
        state.summary = new Error('model overloaded')
        const { ctx, writes, logger } = context()

        const history = await prepareRunHistory(ctx, 'system')

        expect(history).toHaveLength(12)
        expect(JSON.stringify(history)).not.toContain('SECRET THOUGHT')
        expect(state.saved).toHaveLength(0)
        expect(writes.map(w => w.data.status)).toEqual(['running', 'error'])
        expect(writes[1].id).toBe(writes[0].id)
        expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ agent: 'compact-agent', err: expect.objectContaining({ message: expect.stringContaining('model overloaded') }) }), 'compaction failed')
    })

    // RER-719: MiniMax-M4 thought for 15,000 tokens before writing its summary, and the 12,000 it was
    // given went to the thought alone.
    it('lets a model that reasons past 12,000 tokens still write its summary', async () => {
        state.rows = longHistory()
        state.reasoningTokens = 15_000
        const { ctx, writes } = context()

        await prepareRunHistory(ctx, 'system')

        expect(state.saved).toHaveLength(1)
        expect(writes.map(w => w.data.status)).toEqual(['running', 'done'])
    })

    it('summarises on a model that refuses a temperature', async () => {
        state.rows = longHistory()
        state.refusesTemperature = true
        const { ctx, writes } = context()

        await prepareRunHistory(ctx, 'system')

        expect(state.saved).toHaveLength(1)
        expect(writes.map(w => w.data.status)).toEqual(['running', 'done'])
    })

    it('keeps what the summary reads and writes inside a small window', async () => {
        state.rows = longHistory()
        const connection = { id: 'small', config: { contextWindow: 32_000 } }
        const { ctx } = context('local-model', { provider: 'custom', agent: { id: 'compact-agent', resolved: { provider: 'custom', model: 'local-model', connection } } })

        await prepareRunHistory(ctx, 'system')

        const call = state.prompts[0]
        const [system, user] = call.prompt as [{ content: string }, { content: Array<{ text: string }> }]
        const readTokens = (system.content.length + user.content.map(part => part.text).join('').length) / 3
        expect(call.maxOutputTokens).toBe(16_000)
        expect(readTokens + (call.maxOutputTokens as number)).toBeLessThanOrEqual(32_000 - 32_000 / 8)
    })

    // A model that reads a transcript ending on a tool result may carry it on or answer it. Saved, that
    // text would be all that is left of the conversation.
    it.each([
        ['a tool call', '<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="shell_exec">\n<｜｜DSML｜｜ parameter name="command" string="true">ls</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>'],
        ['a tool call in another markup', '<shell_exec command="ls">'],
        ['an answer to the user', "Yes, it's possible. Here's how it works."],
        ['nothing', '   '],
    ])('goes on uncompacted when the model wrote %s instead of a summary', async (_, text) => {
        state.rows = longHistory()
        state.summary = text
        const { ctx, writes, logger } = context('gpt-4o', { runId: 'run-1' })

        const history = await prepareRunHistory(ctx, 'system')

        expect(history).toHaveLength(12)
        expect(state.saved).toHaveLength(0)
        expect(writes.map(w => w.data.status)).toEqual(['running', 'error'])
        expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ err: expect.objectContaining({ message: expect.stringContaining(`not a summary, starting ${JSON.stringify(text.trim().slice(0, 100))}`) }) }), 'compaction failed')
        expect(state.steps).toEqual([expect.objectContaining({ runId: 'run-1', finishReason: 'compaction' })])
    })

    it('closes the transcript and asks for the summary after it', async () => {
        state.rows = longHistory()
        const { ctx } = context()

        await prepareRunHistory(ctx, 'system')

        const messages = state.prompts[0].prompt as Array<{ role: string; content: Array<{ text: string }> }>
        const text = messages.at(-1)!.content[0].text
        expect(text.startsWith('<transcript>\n[user]')).toBe(true)
        expect(text.slice(text.lastIndexOf('</transcript>'))).toContain('## Historical Task Snapshot')
    })

    it('gives up at once on a run that was already stopped', async () => {
        state.rows = longHistory()
        const controller = new AbortController()
        controller.abort(new Error('stopped'))
        const { ctx, writes } = context('gpt-4o', { abortSignal: controller.signal })

        const history = await prepareRunHistory(ctx, 'system')

        expect(history).toHaveLength(12)
        expect(state.saved).toHaveLength(0)
        expect(writes.map(w => w.data.status)).toEqual(['running', 'error'])
    })

    it('records what the summary cost as a step of the run', async () => {
        state.rows = longHistory()
        const { ctx } = context('gpt-4o', { runId: 'run-1' })

        await prepareRunHistory(ctx, 'system')

        expect(state.steps).toEqual([expect.objectContaining({ runId: 'run-1', agentId: 'compact-agent', stepNumber: 0, finishReason: 'compaction', inputTokens: 1, outputTokens: 1, toolCallCount: 0 })])
    })

    it('adds what the summary cost to the cost of the run', async () => {
        state.rows = longHistory()
        state.providerMetadata = { openrouter: { usage: { cost: 0.0042 } as never } }
        const { ctx } = context('gpt-4o', { runId: 'run-1' })

        await prepareRunHistory(ctx, 'system')

        expect((ctx as { compactionCostMicros?: number }).compactionCostMicros).toBe(4200)
        expect(state.steps).toEqual([expect.objectContaining({ costMicros: 4200 })])
    })

    it('records nothing for a compaction outside a run', async () => {
        state.rows = longHistory()
        const { ctx } = context()

        await prepareRunHistory(ctx, 'system')

        expect(state.steps).toHaveLength(0)
    })

    it('compacts without a writer attached', async () => {
        state.rows = longHistory()
        const { ctx } = context('gpt-4o', { writer: undefined })

        expect(await prepareRunHistory(ctx, 'system')).toHaveLength(3)
        expect(state.saved).toHaveLength(1)
    })
})
