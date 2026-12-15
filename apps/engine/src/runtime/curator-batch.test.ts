import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-curator-batch-'))
process.env.RERUN_LOG_LEVEL = 'fatal'

const { curated } = vi.hoisted(() => ({ curated: [] as Array<Array<{ user: string; assistant: string }>> }))
vi.mock('../agents/registry.js', () => ({ getAgent: async (id: string) => ({ id, config: { selfImprovement: { enabled: true, autoMemory: true } } }) }))
vi.mock('./curator.js', () => ({
    curate: async (_agent: unknown, exchanges: Array<{ user: string; assistant: string }>) => {
        curated.push(exchanges)
    },
}))

const { afterEach, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { migrate } = await import('../db/migrate.js')
const { createSession, getSession } = await import('../db/repos/sessions.js')
const { appendMessage } = await import('../db/repos/messages.js')
const { CURATOR_BATCH_TURNS, CURATOR_IDLE_MS, curateWhenDue } = await import('./curator-batch.js')

const agent = { id: 'curated', config: { selfImprovement: { enabled: true, autoMemory: true } } } as never

async function turn(sessionId: string, user: string, assistant: string) {
    await appendMessage('curated', sessionId, { role: 'user', content: [{ type: 'text', text: user }] })
    await appendMessage('curated', sessionId, { role: 'assistant', content: [{ type: 'text', text: assistant }] })
    await curateWhenDue(agent, sessionId, undefined)
}

describe('the curator, a few turns at a time', () => {
    beforeAll(async () => {
        await migrate()
    })
    beforeEach(() => {
        vi.useFakeTimers()
        curated.length = 0
    })
    afterEach(() => vi.useRealTimers())

    it('reads the turns waiting once there are five of them, and marks where it stopped', async () => {
        const { id } = await createSession('curated', 'busy')
        for (let i = 1; i < CURATOR_BATCH_TURNS; i++) await turn(id, `ask ${i}`, `answer ${i}`)
        expect(curated).toHaveLength(0)
        await turn(id, `ask ${CURATOR_BATCH_TURNS}`, `answer ${CURATOR_BATCH_TURNS}`)
        await vi.waitFor(() => expect(curated).toHaveLength(1))
        expect(curated[0]!.map(e => e.user)).toEqual(['ask 1', 'ask 2', 'ask 3', 'ask 4', 'ask 5'])
        await vi.waitFor(async () => expect((await getSession('curated', id))?.curatedThroughId).toBeTruthy())

        await turn(id, 'ask 6', 'answer 6')
        await vi.advanceTimersByTimeAsync(CURATOR_IDLE_MS)
        expect(curated[1]!.map(e => e.user)).toEqual(['ask 6'])
    })

    it('reads them once the conversation has been quiet for two minutes', async () => {
        const { id } = await createSession('curated', 'quiet')
        await turn(id, 'I live in Lyon', 'Noted.')
        await turn(id, 'My sister is Inès', 'Noted too.')
        await vi.advanceTimersByTimeAsync(CURATOR_IDLE_MS - 1)
        expect(curated).toHaveLength(0)
        await vi.advanceTimersByTimeAsync(1)
        expect(curated[0]).toEqual([
            { user: 'I live in Lyon', assistant: 'Noted.' },
            { user: 'My sister is Inès', assistant: 'Noted too.' },
        ])
    })

    // Its request is stored as the turn starts, its answer as it ends.
    it('leaves a turn still running for the next pass', async () => {
        const { id } = await createSession('curated', 'running')
        await turn(id, 'first', 'ok')
        await turn(id, 'second', 'ok')
        await appendMessage('curated', id, { role: 'user', content: [{ type: 'text', text: 'third, still running' }] })
        await vi.advanceTimersByTimeAsync(CURATOR_IDLE_MS)
        expect(curated[0]!.map(e => e.user)).toEqual(['first', 'second'])
        await appendMessage('curated', id, { role: 'assistant', content: [{ type: 'text', text: 'done' }] })
        await curateWhenDue(agent, id, undefined)
        await vi.advanceTimersByTimeAsync(CURATOR_IDLE_MS)
        expect(curated[1]!.map(e => e.user)).toEqual(['third, still running'])
    })

    // The mark is on the conversation: turns left waiting by a restart are read by the next pass.
    it('loses no turn to a restart, and starts a conversation never read at its last turn', async () => {
        const { id } = await createSession('curated', 'restarted')
        await appendMessage('curated', id, { role: 'user', content: 'before the upgrade' })
        await appendMessage('curated', id, { role: 'assistant', content: 'old answer' })
        await turn(id, 'first after', 'ok')
        await turn(id, 'second after', 'ok')
        await turn(id, 'third after', 'ok')
        vi.clearAllTimers()
        await turn(id, 'after the restart', 'ok')
        await vi.advanceTimersByTimeAsync(CURATOR_IDLE_MS)
        expect(curated[0]!.map(e => e.user)).toEqual(['first after', 'second after', 'third after', 'after the restart'])
    })
})
