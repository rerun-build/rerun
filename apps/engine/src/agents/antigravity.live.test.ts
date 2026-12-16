// Against a real Google AI plan, through the real Antigravity CLI: skipped unless `RERUN_LIVE=1` and
// `AGY_LIVE_HOME` names the HOME of a signed-in `agy` (its `.gemini/antigravity-cli/antigravity-oauth-token`).
// The token is copied into a connection of its own, the way a sign-in leaves it, and every turn spends a
// little of the plan:
//
//   RERUN_LIVE=1 AGY_LIVE_HOME=/path/to/home pnpm --filter rerun-engine exec vitest run src/agents/antigravity.live.test.ts
//
// Run it before moving AGY_VERSION: the CLI ships five times a week and its protocol is not frozen.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-agy-live-'))

const { afterAll, describe, expect, it } = await import('vitest')
const { generateText, stepCountIs, streamText, tool } = await import('ai')
const { z } = await import('zod')
const { connectionConfigSchema, DEFAULT_CONNECTION_MODELS } = await import('@rerun/contracts')
const { connectionConfigPath, connectionDir, connectionEnvPath } = await import('../config/paths.js')
const { getConnection } = await import('../connections/registry.js')
const { parseAgyTokenFile } = await import('../connections/agy-auth.js')
const { writeEnvFile } = await import('../lib/env-file.js')
const { antigravityLanguageModel } = await import('./antigravity.js')
const { stopAllAgyHosts } = await import('./acp/host.js')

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

afterAll(() => stopAllAgyHosts())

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
})
