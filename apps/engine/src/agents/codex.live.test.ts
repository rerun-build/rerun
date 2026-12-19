// Against a real ChatGPT plan, through the pinned Codex CLI: skipped unless `RERUN_LIVE=1` and
// `CODEX_LIVE_ENV` names the `.env` of a signed-in Codex connection (the CODEX_OAUTH_* keys). OpenAI
// rotates the refresh token, so the file is written back with the tokens the run ends on: give it a
// sign-in of its own, never the one a developer's own `codex` uses.
//
//   RERUN_LIVE=1 CODEX_LIVE_ENV=/path/to/codex.env RERUN_CODEX_PATH=$(command -v codex) pnpm --filter rerun-engine test:live codex
//
// `RERUN_CODEX_PATH` is the binary at the pin of `cli-pins.json`: on a checkout the provider's own,
// older copy runs otherwise. Run it before moving the codex pin.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-codex-live-'))

const { afterAll, describe, expect, it } = await import('vitest')
const { stepCountIs, streamText, tool } = await import('ai')
const { z } = await import('zod')
const { DEFAULT_CONNECTION_MODELS, agentConfigSchema, connectionConfigSchema } = await import('@rerun/contracts')
const { connectionConfigPath, connectionDir, connectionEnvPath } = await import('../config/paths.js')
const { getConnection } = await import('../connections/registry.js')
const { codexPlanLimits } = await import('../connections/codex-plan-limits.js')
const { readCliModels } = await import('../connections/cli-models.js')
const { CODEX_VERSION } = await import('../runtime/codex-cli.js')
const { resolveModel } = await import('./providers.js')
const { writeListedModels } = await import('./__fixtures__/live-models.js')

const SOURCE = process.env.CODEX_LIVE_ENV ?? ''
const LIVE = process.env.RERUN_LIVE === '1' && SOURCE.length > 0 && existsSync(SOURCE)
const ID = 'codex-live'
const MODEL = DEFAULT_CONNECTION_MODELS.codex[0]!

async function connection() {
    if (!existsSync(connectionDir(ID))) {
        mkdirSync(connectionDir(ID), { recursive: true })
        writeFileSync(connectionConfigPath(ID), JSON.stringify(connectionConfigSchema.parse({ name: 'Codex', provider: 'codex', models: DEFAULT_CONNECTION_MODELS.codex, createdAt: new Date().toISOString() })))
        copyFileSync(SOURCE, connectionEnvPath(ID))
    }
    return getConnection(ID)
}

async function agent() {
    const resolved = { connection: await connection(), provider: 'codex' as const, model: MODEL }
    return { id: 'live', config: agentConfigSchema.parse({ name: 'live', provider: 'codex', model: MODEL }), soul: '', install: '', env: {}, resolved } as unknown as Parameters<typeof resolveModel>[0]
}

describe.skipIf(!LIVE)('Codex on a real ChatGPT plan', () => {
    afterAll(() => {
        writeListedModels(ID)
        if (existsSync(connectionEnvPath(ID))) copyFileSync(connectionEnvPath(ID), SOURCE)
    })

    it('runs the pinned CLI and reads the models it lists for the account', async () => {
        await codexPlanLimits.refresh(await connection())
        const reading = readCliModels(ID)
        expect(reading?.version).toBe(CODEX_VERSION)
        expect(reading?.models).toContain(MODEL)
    }, 120_000)

    it('calls a bridged Rerun tool and answers from its result', async () => {
        let called = false
        const tools = { secret_word: tool({ description: 'Returns the secret word of the day.', inputSchema: z.object({ reason: z.string().optional() }), execute: async () => ((called = true), 'pelican') }) }
        const { model, close } = resolveModel(await agent(), undefined, tools, undefined, { system: 'You are a coworker of Rerun. Use your tools when asked.' })
        try {
            const result = streamText({ model, prompt: 'Call the secret_word tool and tell me the word it returned, in one word.', stopWhen: stepCountIs(1) })
            expect((await result.text).toLowerCase()).toContain('pelican')
            expect(called).toBe(true)
        } finally {
            await close()
        }
    }, 240_000)
})
