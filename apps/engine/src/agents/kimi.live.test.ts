// Against a real Kimi Code plan, through the real Kimi Code CLI: skipped unless `RERUN_LIVE=1` and
// `KIMI_LIVE_HOME` names the KIMI_CODE_HOME of a signed-in `kimi` (its `credentials/kimi-code-env-*.json`).
// The refresh token is copied into a connection of its own, the way a sign-in leaves it, and every turn
// spends a little of the plan. The token turns at each refresh and serves once: the home it came from
// is spent afterwards, sign it in again before using it elsewhere.
//
//   RERUN_LIVE=1 KIMI_LIVE_HOME=/path/to/home pnpm --filter rerun-engine exec vitest run src/agents/kimi.live.test.ts
//
// Run it before moving KIMI_VERSION: Kimi can cut a version it no longer serves.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-kimi-live-'))

const { afterAll, describe, expect, it } = await import('vitest')
const { generateText, stepCountIs, streamText, tool } = await import('ai')
const { z } = await import('zod')
const { connectionConfigSchema, DEFAULT_CONNECTION_MODELS } = await import('@rerun/contracts')
const { connectionConfigPath, connectionDir, connectionEnvPath } = await import('../config/paths.js')
const { getConnection } = await import('../connections/registry.js')
const { kimiCredentialsPath, parseKimiTokenFile } = await import('../connections/kimi-auth.js')
const { writeEnvFile } = await import('../lib/env-file.js')
const { kimiLanguageModel } = await import('./kimi.js')
const { stopAllAcpHosts } = await import('./acp/cli-host.js')

const HOME = process.env.KIMI_LIVE_HOME ?? ''
const TOKEN = kimiCredentialsPath(HOME)
const LIVE = process.env.RERUN_LIVE === '1' && HOME.length > 0 && existsSync(TOKEN)
const ID = 'kimi-live'

async function connection() {
    if (!existsSync(connectionDir(ID))) {
        const token = parseKimiTokenFile(readFileSync(TOKEN, 'utf8'))!
        mkdirSync(connectionDir(ID), { recursive: true })
        writeFileSync(connectionConfigPath(ID), JSON.stringify(connectionConfigSchema.parse({ name: 'Kimi', provider: 'kimi', models: DEFAULT_CONNECTION_MODELS.kimi, createdAt: new Date().toISOString() })))
        await writeEnvFile(connectionEnvPath(ID), { KIMI_OAUTH_REFRESH_TOKEN: token.refreshToken, KIMI_REGION: 'global' })
    }
    return getConnection(ID)
}

afterAll(() => stopAllAcpHosts())

describe.skipIf(!LIVE)('Kimi Code on a real plan', () => {
    it('answers a one-shot call, from a token written back from the connection alone', async () => {
        const kimi = kimiLanguageModel({ connection: await connection(), model: 'kimi/kimi-for-coding', agentId: 'live' })
        const { text } = await generateText({ model: kimi.model, system: 'Answer with one word.', prompt: 'What colour is a clear daytime sky?' })
        expect(text.toLowerCase()).toContain('blue')
    }, 120_000)

    it('calls a bridged Rerun tool, reads its result and resumes the session for the next message', async () => {
        let called = ''
        const tools = { secret_word: tool({ description: 'Returns the secret word of the day.', inputSchema: z.object({ reason: z.string().optional() }), execute: async () => ((called = 'yes'), 'pelican') }) }
        const kimi = kimiLanguageModel({ connection: await connection(), model: 'kimi/kimi-for-coding', agentId: 'live', system: 'You are a coworker of Rerun. Use your tools when asked.', tools })
        const first = streamText({ model: kimi.model, prompt: 'Call the secret_word tool and tell me the word it returned, in one word.', stopWhen: stepCountIs(1) })
        const text = (await first.text).toLowerCase()
        expect(called).toBe('yes')
        expect(text).toContain('pelican')
        const sessionId = ((await first.providerMetadata)?.kimi as { sessionId?: string } | undefined)?.sessionId
        expect(sessionId).toBeTruthy()
        const second = streamText({
            model: kimi.model,
            messages: [
                { role: 'user', content: 'Call the secret_word tool and tell me the word it returned, in one word.' },
                { role: 'assistant', content: text },
                { role: 'user', content: 'Which word did the tool return? Do not call any tool.' },
            ],
            providerOptions: { kimi: { sessionId: sessionId! } },
            stopWhen: stepCountIs(1),
        })
        expect((await second.text).toLowerCase()).toContain('pelican')
        await kimi.close()
    }, 240_000)
})
