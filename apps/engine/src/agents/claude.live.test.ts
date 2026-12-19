// Against a real Claude plan, through the Claude Code the pinned Agent SDK carries: skipped unless
// `RERUN_LIVE=1` and `CLAUDE_LIVE_ENV` names the `.env` of a signed-in Claude connection (its
// CLAUDE_CODE_OAUTH_* keys), written back with the tokens the run ends on:
//
//   RERUN_LIVE=1 CLAUDE_LIVE_ENV=/path/to/claude.env pnpm --filter rerun-engine test:live claude
//
// Run it before moving the claudeAgentSdk pin: a model of Claude's picker needs the binary that knows it.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-claude-live-'))

const { afterAll, describe, expect, it } = await import('vitest')
const { stepCountIs, streamText, tool } = await import('ai')
const { z } = await import('zod')
const { DEFAULT_CONNECTION_MODELS, agentConfigSchema, connectionConfigSchema } = await import('@rerun/contracts')
const { connectionConfigPath, connectionDir, connectionEnvPath } = await import('../config/paths.js')
const { getConnection } = await import('../connections/registry.js')
const { readCliModels } = await import('../connections/cli-models.js')
const { resolveModel } = await import('./providers.js')
const { writeListedModels } = await import('./__fixtures__/live-models.js')

const SOURCE = process.env.CLAUDE_LIVE_ENV ?? ''
const LIVE = process.env.RERUN_LIVE === '1' && SOURCE.length > 0 && existsSync(SOURCE)
const ID = 'claude-live'
// The least of the plan's allowance a turn can spend.
const MODEL = 'claude-haiku-4-5'

async function connection() {
    if (!existsSync(connectionDir(ID))) {
        mkdirSync(connectionDir(ID), { recursive: true })
        writeFileSync(connectionConfigPath(ID), JSON.stringify(connectionConfigSchema.parse({ name: 'Claude', provider: 'claude', models: DEFAULT_CONNECTION_MODELS.claude, createdAt: new Date().toISOString() })))
        copyFileSync(SOURCE, connectionEnvPath(ID))
    }
    return getConnection(ID)
}

async function agent() {
    const resolved = { connection: await connection(), provider: 'claude' as const, model: MODEL }
    return { id: 'live', config: agentConfigSchema.parse({ name: 'live', provider: 'claude', model: MODEL }), soul: '', install: '', env: {}, resolved } as unknown as Parameters<typeof resolveModel>[0]
}

describe.skipIf(!LIVE)('Claude on a real Claude plan', () => {
    afterAll(() => {
        writeListedModels(ID)
        if (existsSync(connectionEnvPath(ID))) copyFileSync(connectionEnvPath(ID), SOURCE)
    })

    it('calls a bridged Rerun tool, answers from its result and lists the models of the account', async () => {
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
        expect(readCliModels(ID)?.models.length).toBeGreaterThan(0)
    }, 240_000)
})
