import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-backup-'))

// Each connection answers its own way: the test says which one is out of its subscription.
const { sent, answers, prompts, signals, efforts, delays } = vi.hoisted(() => ({
    sent: [] as Array<Record<string, unknown>>,
    // How long the hub takes to take a run's start, to tell an awaited start from one sent and forgotten.
    delays: { startedMs: 0 },
    efforts: [] as Array<{ connectionId: string; effort: unknown }>,
    answers: new Map<string, 'limit' | 'limit-after-text' | 'limit-after-tools' | 'workspace-credits' | 'not-in-plan' | 'ok'>(),
    prompts: [] as Array<{ connectionId: string; prompt: string }>,
    signals: [] as AbortSignal[],
}))

vi.mock('./notify.js', async importOriginal => {
    const actual = await importOriginal<typeof import('./notify.js')>()
    return {
        ...actual,
        sendNotification: async (input: Record<string, unknown>) => {
            if (input.event === 'agent.run.started' && delays.startedMs) await new Promise(done => setTimeout(done, delays.startedMs))
            sent.push(input)
            return { delivered: true }
        },
    }
})

vi.mock('../tools/registry.js', () => ({
    buildTools: async (ctx: { abortSignal: AbortSignal }) => {
        signals.push(ctx.abortSignal)
        return { tools: {}, close: async () => {} }
    },
}))

const finish = { type: 'finish', finishReason: { unified: 'stop' }, usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }

vi.mock('../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    return {
        ...actual,
        resolveModel: (agent: { resolved: { connection: { id: string } | null; model: string } }, _override: unknown, _tools: unknown, _mcp: unknown, options: { effort?: unknown } = {}) => {
            const connectionId = agent.resolved.connection?.id ?? ''
            efforts.push({ connectionId, effort: options.effort })
            const answer = answers.get(connectionId) ?? 'ok'
            const parts: unknown[] = [{ type: 'stream-start', warnings: [] }]
            if (answer === 'limit-after-text') parts.push({ type: 'text-start', id: '0' }, { type: 'text-delta', id: '0', delta: 'Pulling the deals.' }, { type: 'text-end', id: '0' })
            // The Claude Code CLI: its whole tool loop is one step, and a spent plan is thrown at its end.
            if (answer === 'limit-after-tools')
                parts.push(
                    { type: 'text-start', id: '0' },
                    { type: 'text-delta', id: '0', delta: 'Writing the report.' },
                    { type: 'text-end', id: '0' },
                    { type: 'tool-call', toolCallId: 'toolu_1', toolName: 'mcp__rerun__fs_write', input: JSON.stringify({ path: 'report.md' }), providerExecuted: true },
                    { type: 'tool-result', toolCallId: 'toolu_1', toolName: 'mcp__rerun__fs_write', result: { written: 'report.md' }, providerExecuted: true },
                )
            if (answer === 'ok') parts.push({ type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: `answered by ${agent.resolved.model}` }, { type: 'text-end', id: '1' }, finish)
            else if (answer === 'limit-after-text') parts.push({ ...finish, finishReason: { unified: 'other', raw: 'usage_limit_exceeded' } })
            else if (answer === 'workspace-credits') parts.push({ type: 'error', error: new Error('Your workspace is out of credits. Add credits to continue.') })
            else if (answer === 'not-in-plan') parts.push({ type: 'error', error: new Error('API Error: Usage credits required for 1M context · turn on usage credits at https://claude.ai/settings/usage?from=cc_cli_limit_message (they take effect in a new session)') })
            else parts.push({ type: 'error', error: new Error("You've hit your session limit · resets 4:40pm") })
            return {
                model: new MockLanguageModelV3({
                    doStream: async ({ prompt }) => {
                        prompts.push({ connectionId, prompt: JSON.stringify(prompt) })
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
            }
        },
    }
})

const { afterEach, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { readProviderSwitchEntry } = await import('@rerun/contracts')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { clearAgentCache, getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { getRun, startRun } = await import('../db/repos/runs.js')
const { getSystemDb } = await import('../db/systemDb.js')
const { listDueLimitResumes } = await import('../db/repos/limit-resumes.js')
const { LIMIT_PAUSE_MAX_MS, forgetLimitResume, resumeDueRuns } = await import('./limit-resume.js')
const { listMessages } = await import('../db/repos/messages.js')
const { createConnection } = await import('../connections/store.js')
const { clearBoxBackups, writeBoxBackups } = await import('../connections/backups.js')
const { forgetCredentialRejected, recordCredentialRejected } = await import('../connections/credential-rejections.js')
const { armPlanLimitLatch, clearPlanLimitLatch, forgetPlanLimits, isPlanLimitLatched, recordPlanLimits } = await import('../connections/plan-limits.js')
const { runAgent } = await import('./loop.js')
const { sessionClaim } = await import('./run-control.js')
const { mergeRunStream } = await import('./run-stream-merge.js')

const id = 'backupagent'
let primary: string
let backup: string
let second: string

async function connect(name: string): Promise<string> {
    const connection = await createConnection({ name, provider: 'anthropic', models: ['claude-opus-4-8', 'claude-sonnet-4-8'], extraModels: [], keys: { ANTHROPIC_API_KEY: 'sk-ant-test' } } as never)
    return connection.id
}

async function send(message: string, sessionId?: string, override?: Parameters<typeof runAgent>[3]) {
    const session = sessionId ?? (await createSession(id, message)).id
    const run = await runAgent(await getAgent(id), session, message, override, undefined, undefined, { source: 'chat' })
    return { run, sessionId: session, outcome: await run.settled }
}

async function chain(run: Awaited<ReturnType<typeof send>>['run']) {
    const attempts = [run]
    let outcome = await run.attempt
    while (outcome.kind === 'handover') {
        attempts.push(outcome.next)
        outcome = await outcome.next.attempt
    }
    return attempts
}

const storedSwitches = (rows: Awaited<ReturnType<typeof listMessages>>) => rows.flatMap(row => (row.toolCallsJson ? (JSON.parse(row.toolCallsJson) as unknown[]).map(readProviderSwitchEntry).filter(Boolean) : []))

describe('a turn whose subscription runs out moves to a backup', () => {
    beforeAll(async () => {
        await migrate()
        primary = await connect('Claude')
        backup = await connect('Work Claude')
        second = await connect('Spare Claude')
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'backup', connectionId: primary, provider: 'anthropic', model: 'claude-opus-4-8' }))
    })

    beforeEach(async () => {
        clearAgentCache()
        await writeBoxBackups({
            backups: [
                { connectionId: backup, model: 'claude-sonnet-4-8' },
                { connectionId: second, model: 'claude-opus-4-8' },
            ],
            rerunCreditLastResort: false,
        })
    })

    afterEach(async () => {
        sent.length = 0
        prompts.length = 0
        signals.length = 0
        efforts.length = 0
        answers.clear()
        for (const connection of [primary, backup, second]) {
            clearPlanLimitLatch(connection)
            forgetCredentialRejected(connection)
        }
        await clearBoxBackups()
    })

    it('ends the turn on the limit when no backup is set', async () => {
        await clearBoxBackups()
        answers.set(primary, 'limit')

        const { outcome, run } = await send('draft the report')

        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_usage_limit' })
        expect(await run.attempt).toMatchObject({ kind: 'error' })
        expect(isPlanLimitLatched(primary)).toBe(true)
    })

    it('carries the turn on to the first backup, in the same run, with the user message stored once', async () => {
        answers.set(primary, 'limit')

        const { outcome, run, sessionId } = await send('draft the report')
        const attempts = await chain(run)

        expect(outcome.kind).toBe('done')
        expect(attempts.map(attempt => attempt.runId)).toEqual([run.runId, run.runId])
        expect(attempts[1]).toMatchObject({ model: 'claude-sonnet-4-8', providerSwitch: { kind: 'switch', from: { connectionId: primary, name: 'Claude' }, to: { connectionId: backup, model: 'claude-sonnet-4-8' } } })
        expect((await getRun(id, run.runId))?.status).toBe('done')
        expect(sessionClaim(sessionId)).toBeNull()

        const rows = await listMessages(id, sessionId)
        expect(rows.filter(row => row.role === 'user')).toHaveLength(1)
        expect(rows.at(-1)?.contentJson).toContain('answered by claude-sonnet-4-8')
        expect(storedSwitches(rows)).toEqual([expect.objectContaining({ kind: 'switch', to: expect.objectContaining({ connectionId: backup }) })])
        // The hub hears about one run, once, and only once it is over.
        const completions = sent.filter(n => n.event === 'agent.message.completed')
        expect(completions).toHaveLength(1)
        expect(completions[0].kind).not.toBe('error')
    })

    it('stops what is left of the first attempt, and only that', async () => {
        answers.set(primary, 'limit')

        const { outcome } = await send('draft the report')

        expect(outcome.kind).toBe('done')
        expect(signals.map(signal => signal.aborted)).toEqual([true, false])
    })

    it('shows the chat no abort before the answer of the backup', async () => {
        answers.set(primary, 'limit')

        const { run } = await send('draft the report')
        const types: string[] = []
        let merged!: ReadableStream<{ type: string }>
        mergeRunStream({ merge: (stream: typeof merged) => (merged = stream), write() {} } as never, run)
        const reader = merged.getReader()
        for (let next = await reader.read(); !next.done; next = await reader.read()) types.push(next.value.type)

        expect(types).not.toContain('abort')
        expect(types).not.toContain('error')
        expect(types).toContain('text-delta')
        expect(types.at(-1)).toBe('finish')
    })

    it('keeps what the first model said and asks the backup to carry on', async () => {
        answers.set(primary, 'limit-after-text')

        const { outcome, sessionId } = await send('draft the report')

        expect(outcome.kind).toBe('done')
        const rows = await listMessages(id, sessionId)
        expect(rows.map(row => row.role)).toEqual(['user', 'assistant', 'assistant'])
        expect(rows[1].contentJson).toContain('Pulling the deals.')
        expect(storedSwitches(rows)).toHaveLength(1)
    })

    it('keeps the tools a turn ran before its plan ran out, and the backup carries on from them', async () => {
        answers.set(primary, 'limit-after-tools')

        const { outcome, sessionId } = await send('draft the report')

        expect(outcome.kind).toBe('done')
        const rows = await listMessages(id, sessionId)
        expect(rows.map(row => row.role).slice(0, 2)).toEqual(['user', 'assistant'])
        expect(rows[1].contentJson).toContain('mcp__rerun__fs_write')
        expect(rows[1].contentJson).toContain('Writing the report.')
        const backupPrompt = prompts.find(entry => entry.connectionId === backup)?.prompt
        expect(backupPrompt).toContain('mcp__rerun__fs_write')
        expect(backupPrompt).toContain('Continue from where it left off')
    })

    it('shows a model picked by hand after the limit what the cut turn already did', async () => {
        await clearBoxBackups()
        answers.set(primary, 'limit-after-tools')

        const cut = await send('draft the report')
        expect(cut.outcome).toMatchObject({ kind: 'error', errorCode: 'provider_usage_limit' })

        prompts.length = 0
        const picked = await runAgent(await getAgent(id), cut.sessionId, 'Continue where you left off.', { connectionId: backup, provider: 'anthropic', model: 'claude-sonnet-4-8' }, undefined, undefined, { source: 'chat' })
        expect((await picked.settled).kind).toBe('done')
        const pickedPrompt = prompts.find(entry => entry.connectionId === backup)?.prompt
        expect(pickedPrompt).toContain('mcp__rerun__fs_write')
        expect(pickedPrompt).toContain('Writing the report.')
    })

    it('skips a backup whose own subscription is out', async () => {
        answers.set(primary, 'limit')
        armPlanLimitLatch(backup)

        const { run } = await send('draft the report')
        const attempts = await chain(run)

        expect(attempts.at(-1)).toMatchObject({ providerSwitch: { to: { connectionId: second } } })
    })

    it('carries a turn whose ChatGPT workspace ran out of credits on to the first backup its provider accepts', async () => {
        answers.set(primary, 'workspace-credits')
        recordCredentialRejected(backup)

        const { outcome, run } = await send('draft the report')
        const attempts = await chain(run)

        expect(outcome.kind).toBe('done')
        expect(isPlanLimitLatched(primary)).toBe(true)
        expect(attempts).toHaveLength(2)
        expect(attempts[1]).toMatchObject({ providerSwitch: { to: { connectionId: second } } })
    })

    it('walks the list when the backup runs out too, then fails once every plan is out', async () => {
        answers.set(primary, 'limit')
        answers.set(backup, 'limit')
        answers.set(second, 'limit')

        const { outcome, run } = await send('draft the report')
        const attempts = await chain(run)

        expect(attempts).toHaveLength(3)
        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_usage_limit' })
        expect(sent.filter(n => n.event === 'agent.message.completed')).toHaveLength(1)
    })

    // RER-485: a Claude plan refusing the 1M-context variant is not a spent plan, and the Rerun credit
    // it used to fall back on was paused, so the chat ended on the credit notice.
    it('keeps a model the plan does not include off the backups and the Rerun credit', async () => {
        await writeBoxBackups({ backups: [{ connectionId: backup, model: 'claude-sonnet-4-8' }], rerunCreditLastResort: true })
        answers.set(primary, 'not-in-plan')

        const { outcome, run } = await send('draft the report')
        const attempts = await chain(run)

        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_model_not_in_plan' })
        expect(attempts).toHaveLength(1)
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([primary])
        expect(isPlanLimitLatched(primary)).toBe(false)
    })

    it('never spends the Rerun credit unless it is switched on', async () => {
        await writeBoxBackups({ backups: [], rerunCreditLastResort: false })
        answers.set(primary, 'limit')

        const { outcome } = await send('draft the report')

        expect(outcome.kind).toBe('error')
    })

    it('keeps the effort the turn picked on the backup, whether the limit hits mid-turn or before it', async () => {
        answers.set(primary, 'limit')
        await chain((await send('draft the report', undefined, { effort: 'high' })).run)
        expect(efforts).toEqual([
            { connectionId: primary, effort: 'high' },
            { connectionId: backup, effort: 'high' },
        ])

        efforts.length = 0
        answers.clear()
        armPlanLimitLatch(primary)
        await send('and the forecast', undefined, { effort: 'high' })
        expect(efforts).toEqual([{ connectionId: backup, effort: 'high' }])
    })

    it('goes straight to the backup while the subscription is out, says it once, then says it is back', async () => {
        armPlanLimitLatch(primary)

        const first = await send('draft the report')
        expect(first.run).toMatchObject({ model: 'claude-sonnet-4-8', providerSwitch: { kind: 'switch' } })

        const again = await send('and the forecast', first.sessionId)
        expect(again.run.providerSwitch).toBeUndefined()

        clearPlanLimitLatch(primary)
        const back = await send('and next week', first.sessionId)
        expect(back.run).toMatchObject({ model: 'claude-opus-4-8', providerSwitch: { kind: 'back', from: { connectionId: backup }, to: { connectionId: primary } } })
        expect(storedSwitches(await listMessages(id, first.sessionId)).map(change => change?.kind)).toEqual(['switch', 'back'])
    })

    it('never says it is back while the subscription is still out and every backup is out too', async () => {
        armPlanLimitLatch(primary)
        const first = await send('draft the report')
        expect(first.run).toMatchObject({ providerSwitch: { kind: 'switch', to: { connectionId: backup } } })

        armPlanLimitLatch(backup)
        armPlanLimitLatch(second)
        answers.set(primary, 'limit')
        const stuck = await send('and the forecast', first.sessionId)

        expect(stuck.run.providerSwitch).toBeUndefined()
        expect(stuck.outcome).toMatchObject({ kind: 'error', errorCode: 'provider_usage_limit' })
        expect(storedSwitches(await listMessages(id, first.sessionId)).map(change => change?.kind)).toEqual(['switch'])
    })

    it('moves each coworker along its own chain when they both run out on the same subscription', async () => {
        const runOut = async (agentId: string, backups: Array<{ connectionId: string; model: string }>) => {
            await mkdir(agentDir(agentId), { recursive: true })
            await writeAgentConfig(agentId, agentConfigSchema.parse({ name: agentId, connectionId: primary, provider: 'anthropic', model: 'claude-opus-4-8', backups }))
            const session = (await createSession(agentId, 'draft the report')).id
            // Each one runs into the limit itself rather than finding the subscription already out.
            clearPlanLimitLatch(primary)
            const run = await runAgent(await getAgent(agentId), session, 'draft the report', undefined, undefined, undefined, { source: 'chat' })
            const attempts = await chain(run)
            return { outcome: await run.settled, attempts, rows: await listMessages(agentId, session) }
        }
        answers.set(primary, 'limit')

        const developer = await runOut('developer', [{ connectionId: second, model: 'claude-opus-4-8' }])
        const writer = await runOut('writer', [{ connectionId: backup, model: 'claude-sonnet-4-8' }])

        expect(developer.outcome.kind).toBe('done')
        expect(developer.attempts[1]).toMatchObject({ providerSwitch: { to: { connectionId: second, model: 'claude-opus-4-8' } } })
        expect(writer.outcome.kind).toBe('done')
        expect(writer.attempts[1]).toMatchObject({ providerSwitch: { to: { connectionId: backup, model: 'claude-sonnet-4-8' } } })
        expect(writer.rows.at(-1)?.contentJson).toContain('answered by claude-sonnet-4-8')
    })

    it('ends the turn on the limit for a coworker that chose no backup, whatever the box lists', async () => {
        await mkdir(agentDir('nobackup'), { recursive: true })
        await writeAgentConfig('nobackup', agentConfigSchema.parse({ name: 'nobackup', connectionId: primary, provider: 'anthropic', model: 'claude-opus-4-8', backups: [] }))
        answers.set(primary, 'limit')

        const session = (await createSession('nobackup', 'draft the report')).id
        const run = await runAgent(await getAgent('nobackup'), session, 'draft the report', undefined, undefined, undefined, { source: 'chat' })

        expect(await run.settled).toMatchObject({ kind: 'error', errorCode: 'provider_usage_limit' })
    })
})

describe('a turn whose subscription runs out with no backup waits for the plan to come back', () => {
    const later = (ms: number) => new Date(Date.now() + ms)
    const resumed: Array<Awaited<ReturnType<typeof runAgent>>> = []
    // The run a resume starts, driven here without the stream the hub would attach to.
    const start: Parameters<typeof resumeDueRuns>[1] = async (agent, sessionId, message, override, trigger, opts = {}) => {
        await startRun(agent.id, sessionId, opts.runId)
        const run = await runAgent(agent, sessionId, message, override, undefined, opts.runId, trigger, opts.resume)
        resumed.push(run)
        return run
    }

    const forgetPauses = async () => {
        const { client } = await getSystemDb(id)
        await client.execute('DELETE FROM limit_resumes')
    }

    beforeEach(async () => {
        clearAgentCache()
        await clearBoxBackups()
        await forgetPauses()
    })

    afterEach(async () => {
        sent.length = 0
        prompts.length = 0
        resumed.length = 0
        answers.clear()
        delays.startedMs = 0
        clearPlanLimitLatch(primary)
        clearPlanLimitLatch(backup)
        forgetPlanLimits(backup)
        await forgetPauses()
    })

    it('pauses the run instead of failing it, frees the conversation and tells the hub when it carries on', async () => {
        answers.set(primary, 'limit-after-text')

        const { outcome, run, sessionId } = await send('draft the report')

        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_usage_limit' })
        expect((await getRun(id, run.runId))?.status).toBe('error')
        expect(sessionClaim(sessionId)).toBeNull()
        const completions = sent.filter(n => n.event === 'agent.message.completed')
        expect(completions).toEqual([expect.objectContaining({ kind: 'error', metadata: expect.objectContaining({ status: 'paused', errorCode: 'provider_usage_limit', resumesAt: expect.any(String) }) })])
        const resumesAt = Date.parse(String((completions[0].metadata as { resumesAt: string }).resumesAt))
        expect(resumesAt).toBeGreaterThan(Date.now())
        expect(await listDueLimitResumes(id, later(LIMIT_PAUSE_MAX_MS).toISOString())).toEqual([expect.objectContaining({ sessionId, runId: run.runId, connectionId: primary })])
    })

    it('carries on by itself once the plan is back, on the same plan, without a new message from the user', async () => {
        answers.set(primary, 'limit-after-text')
        const { sessionId } = await send('draft the report')
        answers.set(primary, 'ok')
        prompts.length = 0

        await resumeDueRuns(id, start, new Date())
        expect(resumed).toHaveLength(0)

        await resumeDueRuns(id, start, later(31 * 60_000))
        expect(resumed).toHaveLength(1)
        expect((await resumed[0].settled).kind).toBe('done')

        const rows = await listMessages(id, sessionId)
        expect(rows.filter(row => row.role === 'user')).toHaveLength(1)
        expect(rows.at(-1)?.contentJson).toContain('answered by claude-opus-4-8')
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([primary])
        expect(prompts[0].prompt).toContain('Continue from where it left off')
        expect(await listDueLimitResumes(id, later(LIMIT_PAUSE_MAX_MS).toISOString())).toEqual([])
        expect(sessionClaim(sessionId)).toBeNull()
    })

    it('waits again when the plan is still out, and gives up once it has waited a week', async () => {
        answers.set(primary, 'limit')
        const { sessionId } = await send('draft the report')

        await resumeDueRuns(id, start, later(31 * 60_000))
        expect((await resumed[0].settled).kind).toBe('error')
        const [again] = await listDueLimitResumes(id, later(LIMIT_PAUSE_MAX_MS).toISOString())
        expect(again).toMatchObject({ sessionId })

        const { client } = await getSystemDb(id)
        await client.execute({ sql: 'UPDATE limit_resumes SET paused_since = ?, resumes_at = ? WHERE session_id = ?', args: [new Date(Date.now() - LIMIT_PAUSE_MAX_MS - 1).toISOString(), new Date().toISOString(), sessionId] })
        sent.length = 0
        answers.set(primary, 'ok')
        await resumeDueRuns(id, start, later(1000))
        expect(resumed).toHaveLength(1)
        expect(await listDueLimitResumes(id, later(LIMIT_PAUSE_MAX_MS).toISOString())).toEqual([])
        expect(sent.filter(n => n.event === 'agent.message.completed')).toEqual([expect.objectContaining({ kind: 'error', runId: again.runId, metadata: expect.objectContaining({ status: 'error', errorCode: 'provider_usage_limit' }) })])
    })

    it('waits for the first of its plans to come back, and keeps counting the week from its first pause', async () => {
        await writeBoxBackups({ backups: [{ connectionId: backup, model: 'claude-sonnet-4-8' }], rerunCreditLastResort: false })
        recordPlanLimits(backup, [{ kind: 'weekly', label: null, usedPercent: 100, resetsAt: later(3 * 24 * 60 * 60_000).toISOString() }])
        answers.set(primary, 'limit')
        answers.set(backup, 'limit')

        const { sessionId } = await send('draft the report')
        const [paused] = await listDueLimitResumes(id, later(LIMIT_PAUSE_MAX_MS).toISOString())
        expect(paused).toMatchObject({ sessionId, connectionId: primary, overrideJson: null })
        expect(Date.parse(paused.resumesAt)).toBeLessThan(later(31 * 60_000).getTime())

        // Both plans are free again when the run carries on, and both run out once more.
        clearPlanLimitLatch(primary)
        clearPlanLimitLatch(backup)
        prompts.length = 0
        await resumeDueRuns(id, start, later(31 * 60_000))
        expect((await resumed[0].settled).kind).toBe('error')
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([primary, backup])
        const [again] = await listDueLimitResumes(id, later(LIMIT_PAUSE_MAX_MS).toISOString())
        expect(again).toMatchObject({ sessionId, pausedSince: paused.pausedSince })
    })

    it('tells the hub a resumed run started before it can say the run paused again', async () => {
        answers.set(primary, 'limit')
        await send('draft the report')
        delays.startedMs = 200
        sent.length = 0

        await resumeDueRuns(id, start, later(31 * 60_000))
        await resumed[0].settled

        expect(sent.map(n => n.event)).toEqual(['agent.run.started', 'agent.message.completed'])
        expect(sent[1]).toMatchObject({ metadata: expect.objectContaining({ status: 'paused' }) })
    })

    it('names the routine only on the run it fired, not on the run that carries it on', async () => {
        answers.set(primary, 'limit')
        const sessionId = (await createSession(id, 'retest')).id
        const fired = await runAgent(await getAgent(id), sessionId, 'run the test again', undefined, undefined, undefined, { source: 'schedule', slug: 'retest', name: 'Retest' })
        await fired.settled
        answers.set(primary, 'ok')

        await resumeDueRuns(id, start, later(31 * 60_000))
        await resumed[0].settled

        const starts = sent.filter(n => n.event === 'agent.run.started')
        expect(starts).toEqual([expect.objectContaining({ source: 'schedule', metadata: expect.objectContaining({ scheduleSlug: 'retest', scheduleName: 'Retest' }) }), expect.objectContaining({ source: 'schedule' })])
        expect(starts[1].metadata).not.toHaveProperty('scheduleSlug')
    })

    it('leaves a paused run another one lifted since it was read', async () => {
        answers.set(primary, 'limit')
        const first = await send('draft the report')
        const second = await send('draft the memo')
        answers.set(primary, 'ok')
        const lifting: typeof start = async (...args) => {
            await forgetLimitResume(id, second.sessionId)
            return start(...args)
        }

        await resumeDueRuns(id, lifting, later(31 * 60_000))

        expect(resumed).toHaveLength(1)
        expect(sessionClaim(second.sessionId)).toBeNull()
        await resumed[0].settled
        expect((await getRun(id, resumed[0].runId))?.sessionId).toBe(first.sessionId)
    })

    it('lets a message sent during the pause take its place', async () => {
        answers.set(primary, 'limit')
        const { sessionId } = await send('draft the report')
        answers.set(primary, 'ok')
        clearPlanLimitLatch(primary)

        await send('never mind, just the summary', sessionId)
        await resumeDueRuns(id, start, later(LIMIT_PAUSE_MAX_MS))

        expect(resumed).toHaveLength(0)
    })

    it('keeps the routine a paused run belongs to, and leaves a run of another kind failing as before', async () => {
        answers.set(primary, 'limit')
        const session = await createSession(id, 'schedule: digest')
        const scheduled = await runAgent(await getAgent(id), session.id, 'Send the digest', undefined, undefined, undefined, { source: 'schedule', slug: 'digest', name: 'Digest' })
        await scheduled.settled
        expect(sent.find(n => n.event === 'agent.schedule.completed')).toMatchObject({ metadata: expect.objectContaining({ status: 'paused' }) })

        answers.set(primary, 'ok')
        await resumeDueRuns(id, start, later(31 * 60_000))
        expect((await resumed[0].settled).kind).toBe('done')
        expect(sent.filter(n => n.event === 'agent.schedule.completed').at(-1)).toMatchObject({ kind: 'done', metadata: expect.objectContaining({ scheduleSlug: 'digest' }) })

        answers.set(primary, 'limit')
        clearPlanLimitLatch(primary)
        const job = await createSession(id, 'job')
        await (await runAgent(await getAgent(id), job.id, 'The job ended', undefined, undefined, undefined, { source: 'job', computer: 'mac', jobId: 'j1' })).settled
        expect(await listDueLimitResumes(id, later(LIMIT_PAUSE_MAX_MS).toISOString())).toEqual([])
    })
})
