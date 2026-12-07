import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-loop-characterization-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

// What a run does seen from outside, frozen before `runTurn` is split: the hub's notifications in the
// order they leave, the telemetry rows, the HITL cards, and the sentences a failed run is stored under.
const { sent, stream, machine, flags } = vi.hoisted(() => ({
    sent: [] as Array<Record<string, unknown>>,
    stream: { parts: [] as unknown[], turns: [] as unknown[][] },
    machine: { diskShort: false, busy: false },
    flags: { editProposal: false },
}))

vi.mock('./notify.js', async importOriginal => ({
    ...(await importOriginal<typeof import('./notify.js')>()),
    sendNotification: async (input: Record<string, unknown>) => {
        sent.push(input)
        return { delivered: true }
    },
}))

vi.mock('./curator.js', () => ({ runCurator: async () => {} }))

vi.mock('./resources/monitor.js', async importOriginal => ({
    ...(await importOriginal<typeof import('./resources/monitor.js')>()),
    diskIsShortNow: () => machine.diskShort,
    machineIsBusy: () => machine.busy,
}))

vi.mock('../connections/grok-plan-limits.js', () => ({ grokPlanLimits: { refresh: async () => {}, refreshStale: () => {}, pending: () => undefined, forget: () => {}, lastAttemptAt: () => 0 } }))

vi.mock('../tools/registry.js', async () => {
    const { tool } = await import('ai')
    const { z } = await import('zod')
    const { HITL_TOOL_NAMES } = await import('../tools/builtin/hitl.js')
    const hitl = () => tool({ description: 'hitl', inputSchema: z.record(z.string(), z.unknown()), execute: async () => ({ status: 'delivered' }) })
    return {
        buildTools: async (ctx: { skillProposals?: { proposalId: string; mode: string; title: string }[] }) => {
            if (flags.editProposal) ctx.skillProposals?.push({ proposalId: 'proposal-2', mode: 'edit', title: 'Weekly report' })
            return {
                tools: {
                    ...Object.fromEntries(HITL_TOOL_NAMES.map(name => [name, hitl()])),
                    probe: tool({ description: 'probe', inputSchema: z.object({ q: z.number() }), execute: async () => ({ found: 2 }) }),
                },
                close: async () => {},
            }
        },
    }
})

vi.mock('../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    return {
        ...actual,
        resolveModel: () => ({
            model: new MockLanguageModelV3({
                doStream: async () => {
                    const parts = stream.turns.shift() ?? stream.parts
                    return {
                        stream: new ReadableStream({
                            start(controller) {
                                for (const part of parts) controller.enqueue(part as never)
                                controller.close()
                            },
                        }),
                    }
                },
            }),
            close: async () => {},
            quickReplies: () => undefined,
        }),
    }
})

const { afterEach, beforeAll, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { OPENAI_API_CREDITS_USED_UP, RUN_ERROR_CODES } = await import('@rerun/contracts')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { getRun } = await import('../db/repos/runs.js')
const { listRunSteps, listToolCalls } = await import('../db/repos/telemetry.js')
const { createConnection } = await import('../connections/store.js')
const { readCliModels, recordCliModels } = await import('../connections/cli-models.js')
const { DISK_FULL_MESSAGE } = await import('./resources/disk.js')
const { MACHINE_BUSY_MESSAGE } = await import('./resources/monitor.js')
const { runAgent } = await import('./loop.js')

const id = 'characterizedagent'

const usage = { inputTokens: { total: 3, noCache: 3, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } }

function textTurn(text: string, providerMetadata?: Record<string, unknown>): unknown[] {
    return [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', delta: text },
        { type: 'text-end', id: '0' },
        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage, providerMetadata },
    ]
}

function toolTurn(toolName: string, input: Record<string, unknown>, text = 'Here is where I am.'): unknown[] {
    return [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', delta: text },
        { type: 'text-end', id: '0' },
        { type: 'tool-call', toolCallId: 'call-1', toolName, input: JSON.stringify(input) },
        { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage },
    ]
}

const failsWith = (error: unknown): unknown[] => [
    { type: 'stream-start', warnings: [] },
    { type: 'error', error },
]

async function run(message: string, override?: Record<string, unknown>) {
    const session = await createSession(id, message)
    const started = await runAgent(await getAgent(id), session.id, message, override as never, undefined, undefined, { source: 'chat' })
    const outcome = await started.settled
    // The terminal event leaves after `settled` resolves.
    await new Promise(r => setTimeout(r, 10))
    return { started, sessionId: session.id, outcome }
}

const events = () => sent.map(n => [n.event, n.kind])

describe('what a run does, before runTurn is split', () => {
    beforeAll(async () => {
        await migrate()
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'characterized', selfImprovement: { enabled: false } }))
    })

    afterEach(() => {
        sent.length = 0
        stream.parts = []
        stream.turns = []
        machine.diskShort = false
        machine.busy = false
        flags.editProposal = false
    })

    describe('the hub hears of a run in this order', () => {
        it('started, then completed, for a turn that went through', async () => {
            stream.parts = textTurn('All set.')

            const { started } = await run('set it up')

            expect(events()).toEqual([
                ['agent.run.started', 'info'],
                ['agent.message.completed', 'done'],
            ])
            expect(sent[1]).toMatchObject({ runId: started.runId, message: 'All set.' })
            expect(sent[1].metadata).toMatchObject({ status: 'done', stepCount: 1, provider: started.provider, model: started.model })
        })

        it('started, then completed in error, for a turn that failed', async () => {
            stream.parts = failsWith(new Error('boom'))

            const { started } = await run('fail')

            expect(events()).toEqual([
                ['agent.run.started', 'info'],
                ['agent.message.completed', 'error'],
            ])
            expect(sent[1].metadata).toMatchObject({ status: 'error', error: 'Error: boom', provider: started.provider, model: started.model })
        })

        it('started, then the card, and no completion for a turn that stops on a card', async () => {
            stream.parts = toolTurn('ask_user', { question: 'Which color?' })

            await run('help me')

            expect(events()).toEqual([
                ['agent.run.started', 'info'],
                ['agent.notification', 'question'],
            ])
        })

        it('started, completed, then the proposal to edit a skill', async () => {
            flags.editProposal = true
            stream.parts = textTurn('Updated.')

            await run('change the weekly report')

            expect(events()).toEqual([
                ['agent.run.started', 'info'],
                ['agent.message.completed', 'done'],
                ['agent.notification', 'approval'],
            ])
            expect(sent[2]).toMatchObject({ message: 'Wants to update a skill: Weekly report', metadata: { toolName: 'skill_propose', proposalId: 'proposal-2' } })
        })
    })

    describe('the card a turn stops on', () => {
        it.each([
            ['request_mcp_sign_in', { name: 'Linear' }, 'connector', 'Sign in to Linear'],
            ['request_mcp_sign_in', {}, 'connector', 'Sign in to an MCP server'],
            ['request_takeover', { reason: 'Solve the captcha' }, 'approval', 'Needs you in the browser: Solve the captcha'],
            ['request_takeover', {}, 'approval', 'The coworker needs you in the browser'],
            ['request_spend', { purpose: 'Buy the lead list' }, 'approval', 'Buy the lead list'],
            ['request_spend', { purpose: '   ' }, 'approval', 'Approve a paid data spend'],
            ['request_feature', { title: 'Dark mode' }, 'approval', 'Send to the Rerun team: Dark mode'],
            ['request_feature', {}, 'approval', 'Send a request to the Rerun team'],
            ['request_computer_link', {}, 'approval', 'Link your computer'],
            ['request_computer_access', { computer: '#studio-pc', commands: ['git status', 'git log'] }, 'approval', 'Run on #studio-pc: git status (+1 more)'],
            ['request_computer_access', { computer: '#studio-pc', commands: ['a'.repeat(100)] }, 'approval', `Run on #studio-pc: ${'a'.repeat(80)}…`],
            ['request_computer_access', { computer: '#studio-pc', paths: ['/Users/me/Documents'] }, 'approval', 'Wants to use #studio-pc'],
            ['request_approval', { approvals: [{ action: 'Send the email' }, { action: 'Pay the invoice' }] }, 'approval', 'Send the email (+1 more)'],
            ['request_secret', { secrets: [{ key: 'API_KEY' }] }, 'connector', 'Needs API_KEY'],
        ])('%s with %j is announced as a %s: %s', async (toolName, input, kind, message) => {
            stream.parts = toolTurn(toolName, input)

            const { started, sessionId, outcome } = await run('help me')

            expect(outcome).toEqual({ kind: 'done', awaitingHuman: true })
            const card = sent.find(n => n.event === 'agent.notification')
            expect(card).toMatchObject({ kind, message, runId: started.runId, sessionId })
            expect(card?.metadata).toMatchObject({ toolCallId: 'call-1', toolName, input })
            expect((await getRun(id, started.runId))?.status).toBe('done')
        })
    })

    describe('the telemetry of a run', () => {
        it('writes one row per step and one per tool call, with what each step cost', async () => {
            stream.turns = [toolTurn('probe', { q: 1 }, 'Looking.'), textTurn('Found two.', { openrouter: { usage: { cost: 0.002 } } })]

            const { started } = await run('look it up')

            const steps = await listRunSteps(id, started.runId)
            expect(steps).toHaveLength(2)
            expect(steps[0]).toMatchObject({ runId: started.runId, agentId: id, stepNumber: 1, provider: started.provider, model: started.model, finishReason: 'tool-calls', inputTokens: 3, outputTokens: 2, totalTokens: 5, costMicros: null, toolCallCount: 1, textLength: 'Looking.'.length })
            expect(steps[1]).toMatchObject({ stepNumber: 2, finishReason: 'stop', costMicros: 2000, toolCallCount: 0, textLength: 'Found two.'.length })

            const calls = await listToolCalls(id, started.runId)
            expect(calls).toHaveLength(1)
            expect(calls[0]).toMatchObject({ runId: started.runId, stepNumber: 1, toolCallId: 'call-1', toolName: 'probe', inputJson: JSON.stringify({ q: 1 }), resultJson: JSON.stringify({ found: 2 }), isError: 0, durationMs: null })

            const row = await getRun(id, started.runId)
            expect(row).toMatchObject({ status: 'done', stepCount: 2, costMicros: 2000 })
        })
    })

    describe('the sentence a failed run is stored under', () => {
        const failedRun = async (error: unknown, override?: Record<string, unknown>) => {
            stream.parts = failsWith(error)
            const result = await run('go', override)
            expect(result.outcome.kind).toBe('error')
            const row = await getRun(id, result.started.runId)
            expect(row?.status).toBe('error')
            expect(row?.error).toBe(result.outcome.error)
            return result.outcome
        }

        it('says the disk is full when it really is', async () => {
            machine.diskShort = true
            expect((await failedRun(new Error('SQLITE_FULL: database or disk is full'))).error).toBe(`Error: ${DISK_FULL_MESSAGE}`)
        })

        it('keeps the error of a disk that is not short', async () => {
            expect((await failedRun(new Error('SQLITE_FULL: database or disk is full'))).error).toBe('Error: SQLITE_FULL: database or disk is full')
        })

        it('blames a loaded machine for a model that timed out on it', async () => {
            machine.busy = true
            expect((await failedRun(new Error('Cannot connect to API: Headers Timeout Error'))).error).toBe(`Error: ${MACHINE_BUSY_MESSAGE}`)
        })

        it('keeps the timeout of a machine that is not loaded', async () => {
            expect((await failedRun(new Error('Cannot connect to API: Headers Timeout Error'))).error).toContain('Headers Timeout Error')
        })

        it('names the custom endpoint it could not reach', async () => {
            const cnx = await createConnection({ name: 'Ollama', provider: 'custom', baseUrl: 'http://10.255.255.1:11434/v1', models: ['qwen3:4b'], extraModels: ['qwen3:4b'], keys: {} })

            const outcome = await failedRun(new Error('Cannot connect to API: connect ECONNREFUSED 10.255.255.1:11434'), { connectionId: cnx.id })

            expect(outcome.error).toContain('Could not reach the custom endpoint at 10.255.255.1:11434 (ECONNREFUSED)')
        })

        it('leaves an unreachable address alone on another provider', async () => {
            const outcome = await failedRun(new Error('Cannot connect to API: connect ECONNREFUSED 10.255.255.1:11434'), { provider: 'google' })

            expect(outcome.error).not.toContain('Could not reach the custom endpoint')
            expect(outcome.error).toContain('ECONNREFUSED')
        })

        it('names OpenAI when its API credits are used up', async () => {
            const outcome = await failedRun(new Error('You have no credits remaining. Add credits at platform.openai.com.'), { provider: 'openai' })

            expect(outcome.errorCode).toBe(RUN_ERROR_CODES.usageLimit)
            expect(outcome.error).toContain(OPENAI_API_CREDITS_USED_UP)
            expect(outcome.error).toContain('no credits remaining')
        })

        it('leaves the same words alone on another provider', async () => {
            const outcome = await failedRun(new Error('You have no credits remaining. Add credits at platform.openai.com.'), { provider: 'google' })

            expect(outcome.errorCode).toBe(RUN_ERROR_CODES.usageLimit)
            expect(outcome.error).not.toContain(OPENAI_API_CREDITS_USED_UP)
        })
    })

    describe('a model the plan does not include', () => {
        it('is greyed out on the Grok connection that refused it', async () => {
            const cnx = await createConnection({ name: 'Grok', provider: 'grok', models: ['grok-4.6', 'grok-4.7'], extraModels: [], keys: { GROK_OAUTH_TOKEN: 'grok-token' } })
            recordCliModels(cnx.id, ['grok-4.6', 'grok-4.7'], null, false)

            const outcome = await failedOn(cnx.id, 'grok-4.6', 'Grok plan does not include grok-4.6')

            expect(outcome.errorCode).toBe(RUN_ERROR_CODES.modelNotInPlan)
            expect(readCliModels(cnx.id)?.models).toEqual(['grok-4.7'])
        })

        it('stays listed on a provider whose list is not read from the account', async () => {
            const cnx = await createConnection({ name: 'Anthropic', provider: 'anthropic', models: ['claude-sonnet-5'], extraModels: [], keys: { ANTHROPIC_API_KEY: 'sk-ant-api-test' } })
            recordCliModels(cnx.id, ['claude-sonnet-5'], null, false)

            const outcome = await failedOn(cnx.id, 'claude-sonnet-5', 'Fable 5.1 requires usage credits')

            expect(outcome.errorCode).toBe(RUN_ERROR_CODES.modelNotInPlan)
            expect(readCliModels(cnx.id)?.models).toEqual(['claude-sonnet-5'])
        })

        async function failedOn(connectionId: string, model: string, message: string) {
            stream.parts = failsWith(new Error(message))
            const { outcome, started } = await run('go', { connectionId, model })
            expect((await getRun(id, started.runId))?.status).toBe('error')
            return outcome
        }
    })
})
