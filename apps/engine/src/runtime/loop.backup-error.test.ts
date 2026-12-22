import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { BackupConnections } from './__fixtures__/backup-agent.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-backup-error-'))

const turns = await vi.hoisted(async () => (await import('./__fixtures__/backup-turns.js')).createBackupTurns())
const { sent, answers, prompts } = turns

vi.mock('./notify.js', async importOriginal => (await import('./__fixtures__/backup-turns.js')).notifyMock(await importOriginal<typeof import('./notify.js')>(), turns))
vi.mock('../tools/registry.js', async () => (await import('./__fixtures__/backup-turns.js')).toolsRegistryMock(turns))
vi.mock('../agents/providers.js', async importOriginal => (await import('./__fixtures__/backup-turns.js')).providersMock(await importOriginal<typeof import('../agents/providers.js')>(), turns))

const { afterEach, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { getRun } = await import('../db/repos/runs.js')
const { listDueLimitResumes } = await import('../db/repos/limit-resumes.js')
const { LIMIT_PAUSE_MAX_MS, TRANSIENT_PAUSE_MAX_MS, TRANSIENT_RETRY_DELAY_MS } = await import('./limit-resume.js')
const { patchConnection } = await import('../connections/store.js')
const { runAgent } = await import('./loop.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { listMessages } = await import('../db/repos/messages.js')
const { clearBoxBackups, writeBoxBackups } = await import('../connections/backups.js')
const { armPlanLimitLatch, clearPlanLimitLatch, isPlanLimitLatched } = await import('../connections/plan-limits.js')
const { BACKUP_AGENT_ID: id, chain, forgetBackupTurns, listTwoBackups, send, setUpBackupAgent, storedSwitches } = await import('./__fixtures__/backup-agent.js')

let connections: BackupConnections
let primary: string
let backup: string
let second: string

// RER-1252: an API key never reports a usage limit, so a model that failed on a 429, a server
// error, a timeout or a cut connection used to end the run with its backups unused.
describe('a turn whose model fails on a passing error moves to a backup', () => {
    beforeAll(async () => {
        ({ primary, backup, second } = connections = await setUpBackupAgent())
    })

    beforeEach(() => listTwoBackups(connections))

    afterEach(() => forgetBackupTurns(turns, connections))

    it.each([
        { answer: 'rate-limited', what: 'a 429' },
        { answer: 'server-error', what: 'a 502' },
        { answer: 'timeout', what: 'a timeout' },
        { answer: 'cut', what: 'a connection cut' },
    ] as const)('carries the turn on to the backup after $what, and finishes without an error', async ({ answer }) => {
        answers.set(primary, answer)

        const { outcome, run, sessionId } = await send('draft the report')
        const attempts = await chain(run)

        expect(outcome.kind).toBe('done')
        expect(attempts).toHaveLength(2)
        expect(attempts[1]).toMatchObject({ model: 'claude-sonnet-4-8', providerSwitch: { kind: 'switch', reason: 'error', resetsAt: null, to: { connectionId: backup } } })
        expect((await getRun(id, run.runId))?.status).toBe('done')
        const rows = await listMessages(id, sessionId)
        expect(rows.filter(row => row.role === 'user')).toHaveLength(1)
        expect(rows.at(-1)?.contentJson).toContain('answered by claude-sonnet-4-8')
        expect(storedSwitches(rows)).toEqual([expect.objectContaining({ kind: 'switch', reason: 'error' })])
        const completions = sent.filter(n => n.event === 'agent.message.completed')
        expect(completions).toHaveLength(1)
        expect(completions[0].kind).not.toBe('error')
        // A failed model says nothing of the subscription: the next turn tries it again.
        expect(isPlanLimitLatched(primary)).toBe(false)
    })

    it('keeps what the first model said before the connection was cut, and the backup carries on', async () => {
        answers.set(primary, 'cut-after-text')

        const { outcome, sessionId } = await send('draft the report')

        expect(outcome.kind).toBe('done')
        const rows = await listMessages(id, sessionId)
        expect(rows.map(row => row.role)).toEqual(['user', 'assistant', 'assistant'])
        expect(rows[1].contentJson).toContain('Pulling the deals.')
    })

    it('lets another model of the same key take over, which a limit never does', async () => {
        await writeBoxBackups({
            backups: [
                { connectionId: primary, model: 'claude-sonnet-4-8' },
                { connectionId: backup, model: 'claude-sonnet-4-8' },
            ],
            rerunCreditLastResort: false,
        })
        answers.set(`${primary}:claude-opus-4-8`, 'rate-limited')

        const failed = await chain((await send('draft the report')).run)
        expect(failed[1]).toMatchObject({ providerSwitch: { reason: 'error', to: { connectionId: primary, model: 'claude-sonnet-4-8' } } })

        answers.clear()
        answers.set(primary, 'limit')
        const limited = await chain((await send('draft the report')).run)
        expect(limited[1]).toMatchObject({ providerSwitch: { to: { connectionId: backup } } })
    })

    it('tries each model once, then fails on the last error once the chain is spent', async () => {
        for (const connection of [primary, backup, second]) answers.set(connection, 'rate-limited')

        const { outcome, run } = await send('draft the report')
        const attempts = await chain(run)

        expect(attempts).toHaveLength(3)
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([primary, backup, second])
        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_overloaded' })
        expect(sent.filter(n => n.event === 'agent.message.completed')).toHaveLength(1)
    })

    it('skips a connection that ran into its limit earlier in the run', async () => {
        await writeBoxBackups({
            backups: [
                { connectionId: backup, model: 'claude-sonnet-4-8' },
                { connectionId: primary, model: 'claude-sonnet-4-8' },
                { connectionId: second, model: 'claude-opus-4-8' },
            ],
            rerunCreditLastResort: false,
        })
        answers.set(primary, 'limit')
        answers.set(backup, 'server-error')

        const attempts = await chain((await send('draft the report')).run)

        expect(attempts.map(attempt => attempt.providerSwitch?.to.connectionId)).toEqual([undefined, backup, second])
    })

    it('ends the turn on a refused request, which the backup would only get again', async () => {
        answers.set(primary, 'refused')

        const { outcome, run } = await send('draft the report')

        expect(outcome.kind).toBe('error')
        expect(await chain(run)).toHaveLength(1)
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([primary])
    })

    it('fails without waiting nor latching the subscription when no backup is set', async () => {
        await clearBoxBackups()
        answers.set(primary, 'timeout')

        const { outcome, run } = await send('draft the report')

        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_unavailable' })
        expect((await getRun(id, run.runId))?.status).toBe('error')
        expect(isPlanLimitLatched(primary)).toBe(false)
        expect((await listDueLimitResumes(id, new Date(Date.now() + LIMIT_PAUSE_MAX_MS).toISOString())).filter(paused => paused.runId === run.runId)).toEqual([])
    })

    it('tries its own model again on the next message, and says so only when it fails again', async () => {
        answers.set(primary, 'rate-limited')
        const first = await send('draft the report')
        expect(first.outcome.kind).toBe('done')

        const failedAgain = await chain((await send('and the forecast', first.sessionId)).run)
        expect(failedAgain[0].providerSwitch).toBeUndefined()
        expect(failedAgain[1]).toMatchObject({ providerSwitch: { kind: 'switch', reason: 'error' } })

        answers.clear()
        const back = await send('and next week', first.sessionId)
        expect(back.run).toMatchObject({ model: 'claude-opus-4-8' })
        expect(back.run.providerSwitch).toBeUndefined()
        expect(storedSwitches(await listMessages(id, first.sessionId)).map(change => change?.kind)).toEqual(['switch', 'switch'])
    })

    it('still says a subscription ran out when its turn opens on the backup a failed model moved to', async () => {
        answers.set(primary, 'rate-limited')
        const first = await send('draft the report')
        expect(first.outcome.kind).toBe('done')

        answers.clear()
        armPlanLimitLatch(primary)
        const { run } = await send('and the forecast', first.sessionId)

        expect(run.providerSwitch).toMatchObject({ kind: 'switch', from: { connectionId: primary }, to: { connectionId: backup } })
        expect(run.providerSwitch?.reason).toBeUndefined()
    })

    it('says the subscription is back after a limit, even when a backup failed on the way', async () => {
        answers.set(primary, 'limit')
        answers.set(backup, 'server-error')
        const first = await send('draft the report')
        expect((await chain(first.run)).map(attempt => attempt.providerSwitch?.reason)).toEqual([undefined, undefined, 'error'])

        answers.clear()
        clearPlanLimitLatch(primary)
        const { run } = await send('and the forecast', first.sessionId)

        expect(run).toMatchObject({ model: 'claude-opus-4-8', providerSwitch: { kind: 'back', to: { connectionId: primary } } })
    })
})

// RER-1514: a routine on an endpoint its owner asked to wait for runs again later instead of failing.
describe('a routine whose endpoint fails every attempt with no backup', () => {
    const routine = { source: 'schedule', slug: 'digest', name: 'Digest' } as const

    async function runRoutine(resume?: { pausedSince: string }) {
        const sessionId = (await createSession(id, 'digest')).id
        const run = await runAgent(await getAgent(id), sessionId, 'write the digest', undefined, undefined, undefined, routine, resume)
        return { run, sessionId, outcome: await run.settled }
    }

    const pausesOf = async (runId: string) => (await listDueLimitResumes(id, new Date(Date.now() + LIMIT_PAUSE_MAX_MS).toISOString())).filter(paused => paused.runId === runId)

    beforeAll(async () => {
        ({ primary, backup, second } = connections = await setUpBackupAgent())
    })

    beforeEach(async () => {
        await clearBoxBackups()
        answers.set(primary, 'server-error')
    })

    afterEach(async () => {
        await patchConnection(primary, { retryLater: false })
        await forgetBackupTurns(turns, connections)
    })

    it('waits and runs again later when the endpoint asks for it', async () => {
        await patchConnection(primary, { retryLater: true })
        const before = Date.now()

        const { outcome, run } = await runRoutine()

        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_unavailable' })
        const [paused] = await pausesOf(run.runId)
        expect(paused).toMatchObject({ reason: 'transient', connectionId: primary })
        expect(Date.parse(paused.resumesAt) - before).toBeGreaterThanOrEqual(TRANSIENT_RETRY_DELAY_MS)
        const completion = sent.find(n => n.event === 'agent.schedule.completed')
        expect(completion?.metadata).toMatchObject({ status: 'paused', resumesAt: paused.resumesAt })
    })

    it('fails as before without the setting', async () => {
        const { outcome, run } = await runRoutine()

        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_unavailable' })
        expect(await pausesOf(run.runId)).toEqual([])
    })

    it('ends on the error once the endpoint has stayed away an hour', async () => {
        await patchConnection(primary, { retryLater: true })

        const { run } = await runRoutine({ pausedSince: new Date(Date.now() - TRANSIENT_PAUSE_MAX_MS - 1_000).toISOString() })

        expect(await pausesOf(run.runId)).toEqual([])
        expect((sent.find(n => n.event === 'agent.schedule.completed')?.metadata as { status?: unknown } | undefined)?.status).not.toBe('paused')
    })

    it('never waits in a chat, where someone sees the error', async () => {
        await patchConnection(primary, { retryLater: true })

        const { run } = await send('draft the report')

        expect(await pausesOf(run.runId)).toEqual([])
    })
})
