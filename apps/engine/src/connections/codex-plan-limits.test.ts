import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { CONNECTION_TOKEN_KEY, connectionConfigSchema } from '@rerun/contracts'

const FAKE_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-fake-codex-'))
const FAKE_CODEX = resolve(FAKE_DIR, 'codex.mjs')
const MODEL_LIST = resolve(FAKE_DIR, 'model-list.json')
const READS = resolve(FAKE_DIR, 'reads.log')
process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-codex-session-'))
process.env.RERUN_CODEX_PATH = FAKE_CODEX

// The app-server's side of the session, answered from a file the test writes.
writeFileSync(
    FAKE_CODEX,
    `import { appendFileSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
const send = message => process.stdout.write(JSON.stringify(message) + '\\n')
createInterface({ input: process.stdin }).on('line', line => {
    const { id, method } = JSON.parse(line)
    if (method === 'initialize') send({ id, result: { userAgent: 'rerun-engine/0.166.0 (Ubuntu 24.4.0; x86_64) unknown (rerun-engine; 1)' } })
    if (method === 'account/rateLimits/read') {
        appendFileSync(${JSON.stringify(READS)}, 'x')
        send({ id, result: { rateLimits: { primary: { usedPercent: 12, resetsAt: null } } } })
    }
    if (method === 'model/list') {
        const answer = JSON.parse(readFileSync(${JSON.stringify(MODEL_LIST)}, 'utf8'))
        if (!answer.silent) send({ id, ...answer })
    }
})
`
)

const { codexPlanLimits, readCodexSession } = await import('./codex-plan-limits.js')
const { forgetPlanLimitAttempts } = await import('./plan-limit-readers.js')
const { codexHomeDir } = await import('../config/paths.js')

const answerModelList = (answer: unknown): void => writeFileSync(MODEL_LIST, JSON.stringify(answer))
const readsSoFar = (): number => (existsSync(READS) ? readFileSync(READS, 'utf8').length : 0)

beforeEach(() => {
    mkdirSync(codexHomeDir('codex-1'), { recursive: true })
})

describe('readCodexSession', () => {
    it('reads the plan limits, the version and the models the account is offered in one session', async () => {
        answerModelList({ result: { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-6.1-sol' }, { id: 'codex-auto-review', hidden: true }], nextCursor: null } })
        const session = await readCodexSession('codex-1')
        expect(session).toMatchObject({ version: '0.166.0', models: ['gpt-6-luna', 'gpt-6.1-sol'] })
        expect(session?.rateLimits).toMatchObject({ rateLimits: { primary: { usedPercent: 12 } } })
    })

    it('reads no models from a list it only got the first page of', async () => {
        answerModelList({ result: { data: [{ id: 'gpt-6-luna' }], nextCursor: 'page-2' } })
        expect((await readCodexSession('codex-1'))?.models).toEqual([])
    })

    it('keeps the plan limits it got when the model list never comes back', async () => {
        answerModelList({ silent: true })
        const session = await readCodexSession('codex-1', 500)
        expect(session?.rateLimits).toMatchObject({ rateLimits: { primary: { usedPercent: 12 } } })
        expect(session).toMatchObject({ version: '0.166.0', models: [] })
    })

    it('reads no models when the binary refuses the request', async () => {
        answerModelList({ error: { code: -32601, message: 'method not found' } })
        const session = await readCodexSession('codex-1')
        expect(session?.models).toEqual([])
        expect(session?.version).toBe('0.166.0')
    })
})

describe('codexPlanLimits', () => {
    // A ChatGPT sign-in swapped for another account kept no reading for up to five minutes: Codex was
    // the one reader whose attempt a change of keys did not forget.
    it('reads a reconnected account again at once once its attempt is forgotten', async () => {
        answerModelList({ result: { data: [{ id: 'gpt-6-luna' }], nextCursor: null } })
        const connection = {
            id: 'codex-reconnected',
            config: connectionConfigSchema.parse({ name: 'ChatGPT', provider: 'codex', createdAt: '2026-12-07T00:00:00.000Z' }),
            env: { [CONNECTION_TOKEN_KEY.codex]: 'chatgpt-access', CODEX_OAUTH_EXPIRES_AT: String(Date.now() + 24 * 3_600_000) },
        }
        const before = readsSoFar()

        await codexPlanLimits.refresh(connection)
        expect(readsSoFar()).toBe(before + 1)

        codexPlanLimits.refreshStale([connection])
        await codexPlanLimits.pending(connection.id)
        expect(readsSoFar()).toBe(before + 1)

        forgetPlanLimitAttempts(connection.id)
        codexPlanLimits.refreshStale([connection])
        await codexPlanLimits.pending(connection.id)
        expect(readsSoFar()).toBe(before + 2)
    })
})
