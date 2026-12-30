import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { RunContext } from '../../runtime/context.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-ai-status-'))
process.env.RERUN_HUB_BASE_URL = 'https://hub.test'
process.env.RERUN_API_KEY = 'box-key'

const hub = vi.hoisted(() => ({ answer: null as unknown, calls: [] as string[], args: [] as unknown[], timeouts: [] as (number | undefined)[] }))
const connections = vi.hoisted(() => ({ list: [] as unknown[] }))
const opencodeLive = vi.hoisted(() => ({ models: null as { id: string }[] | null }))

vi.mock('../../runtime/hub.js', async importOriginal => ({
    ACCOUNT_HUB_TIMEOUT_MS: (await importOriginal<typeof import('../../runtime/hub.js')>()).ACCOUNT_HUB_TIMEOUT_MS,
    callHub: async (_caller: unknown, tool: string, args: unknown, timeoutMs?: number) => {
        hub.calls.push(tool)
        hub.args.push(args)
        hub.timeouts.push(timeoutMs)
        if (hub.answer instanceof Error) throw hub.answer
        return hub.answer
    },
}))
vi.mock('../../connections/opencode-catalog.js', async importOriginal => ({ ...(await importOriginal<object>()), liveOpencodeProviderModels: () => opencodeLive.models }))
const brand = vi.hoisted(() => ({ credits: true }))
vi.mock('../../brand/brand.js', async importOriginal => ({ ...(await importOriginal<typeof import('../../brand/brand.js')>()), boxHasCredits: () => brand.credits }))
vi.mock('../../connections/registry.js', () => ({ listConnections: async () => connections.list }))
vi.mock('../../connections/default.js', () => ({ readBoxDefault: async () => ({ connectionId: 'claude-1', model: 'claude-sonnet-4-5' }) }))
vi.mock('../../agents/rerun-upstream.js', () => ({ answeringModel: async (provider: string, model: string) => (provider === 'rerun' ? 'upstream/balanced-model' : model), knownRerunCatalog: () => [] }))

const { beforeEach, describe, expect, it } = await import('vitest')
const { aiStatusTools, SET_OWN_MODEL_TOOL } = await import('./ai-status.js')
const { ACCOUNT_HUB_TIMEOUT_MS } = await import('../../runtime/hub.js')
const { recordPlanLimits } = await import('../../connections/plan-limits.js')
const { recordCredentialRejected } = await import('../../connections/credential-rejections.js')

const config = (provider: string, name: string, models: string[]) => ({ name, provider, models, extraModels: [], createdAt: '2026-11-01T00:00:00Z' })
const rerun = { id: 'rerun', config: config('rerun', 'Rerun', ['rerun-balanced', 'rerun-max']), env: {} }
const claude = { id: 'claude-1', config: config('claude', 'Claude (Theo)', ['claude-sonnet-4-5']), env: { CLAUDE_CODE_OAUTH_TOKEN: 't' } }
const openai = { id: 'openai-1', config: config('openai', 'OpenAI', ['gpt-5']), env: { OPENAI_API_KEY: 'k' } }

function status(provider: string, model: string, connection: unknown) {
    const t = aiStatusTools({ agent: { id: 'scout', resolved: { connection, provider, model } }, provider, model } as any).ai_status as any
    return t.execute({}, { toolCallId: 'c', messages: [] })
}

beforeEach(() => {
    hub.calls.length = 0
    hub.args.length = 0
    hub.timeouts.length = 0
    hub.answer = { credit: { remainingMicros: 12_340_000, usedMicros: 7_660_000, totalMicros: 20_000_000, paused: false, resetsAt: '2026-12-01T00:00:00Z' } }
    connections.list = [rerun, claude, openai]
    opencodeLive.models = null
    brand.credits = true
})

describe('ai_status', () => {
    it('names the run, the default, every connection and the credit in credits', async () => {
        recordPlanLimits('claude-1', [{ kind: 'session', label: null, usedPercent: 42, resetsAt: '2026-11-11T18:00:00Z' }])
        recordCredentialRejected('openai-1')

        const out = await status('rerun', 'rerun-balanced', rerun)

        expect(out.current).toEqual({ connectionId: 'rerun', connectionName: 'Rerun', provider: 'Rerun', model: 'rerun-balanced', answeringModel: 'upstream/balanced-model' })
        expect(out.workspaceDefault).toEqual({ connectionId: 'claude-1', model: 'claude-sonnet-4-5' })
        expect(out.rerunCredit).toEqual({ remainingCredits: 1234, usedCredits: 766, totalCredits: 2000, paused: false, resetsAt: '2026-12-01T00:00:00Z' })
        expect(hub.calls).toEqual(['rerun_credit'])

        const [rerunRow, claudeRow, openaiRow] = out.connections
        expect(rerunRow).toMatchObject({ billing: 'rerun_credit', connected: true, models: ['rerun-balanced', 'rerun-max'], planLimits: null })
        expect(claudeRow).toMatchObject({ provider: 'Claude', billing: 'subscription', connected: true, limitReached: false })
        expect(claudeRow.planLimits.windows).toEqual([{ kind: 'session', label: null, usedPercent: 42, resetsAt: '2026-11-11T18:00:00Z' }])
        expect(openaiRow).toMatchObject({ billing: 'api_key', credentialRejected: true })
    })

    it('leaves the credit out when the hub has none or does not answer', async () => {
        hub.answer = { credit: null }
        expect((await status('claude', 'claude-sonnet-4-5', claude)).rerunCredit).toBeNull()

        hub.answer = new Error('Hub call failed (502)')
        const out = await status('claude', 'claude-sonnet-4-5', claude)
        expect(out.rerunCredit).toBeNull()
        expect(out.current).toEqual({ connectionId: 'claude-1', connectionName: 'Claude (Theo)', provider: 'Claude', model: 'claude-sonnet-4-5' })
    })

    it('never hands over a credential', async () => {
        expect(JSON.stringify(await status('openai', 'gpt-5', openai))).not.toMatch(/CLAUDE_CODE_OAUTH_TOKEN|OPENAI_API_KEY|box-key/)
    })

    it('answers with a fresh reading of a Claude plan the last run read a while ago', async () => {
        const signedIn = { id: 'claude-2', config: config('claude', 'Claude (Ada)', ['claude-sonnet-4-5']), env: { CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat-a', CLAUDE_CODE_OAUTH_REFRESH_TOKEN: 'sk-ant-ort-a', CLAUDE_CODE_OAUTH_EXPIRES_AT: String(Date.now() + 24 * 3_600_000) } }
        connections.list = [rerun, signedIn]
        vi.useFakeTimers({ now: Date.now() - 20 * 60_000, toFake: ['Date'] })
        recordPlanLimits('claude-2', [{ kind: 'session', label: null, usedPercent: 40, resetsAt: null }])
        vi.useRealTimers()
        const realFetch = globalThis.fetch
        globalThis.fetch = (async () => new Response(JSON.stringify({ five_hour: { utilization: 66, resets_at: null } }))) as unknown as typeof fetch
        try {
            const out = await status('claude', 'claude-sonnet-4-5', signedIn)
            expect(out.connections[1].planLimits.windows).toEqual([{ kind: 'session', label: null, usedPercent: 66, resetsAt: null }])
        } finally {
            globalThis.fetch = realFetch
        }
    })

    it('names the OpenCode models served today and switched off, only from a live reading', async () => {
        const opencode = { id: 'opencode-1', config: config('opencode', 'OpenCode', ['go/deepseek-v4-pro']), env: { OPENCODE_API_KEY: 'k' } }
        connections.list = [opencode, claude]

        const [beforeReading, claudeRow] = (await status('claude', 'claude-sonnet-4-5', claude)).connections
        expect(beforeReading).not.toHaveProperty('availableButOff')
        expect(claudeRow).not.toHaveProperty('availableButOff')

        opencodeLive.models = [{ id: 'go/deepseek-v4-pro' }, { id: 'go/glm-5.4' }, { id: 'go/minimax-m4' }]
        const [live] = (await status('claude', 'claude-sonnet-4-5', claude)).connections
        expect(live).toMatchObject({ models: ['go/deepseek-v4-pro'], availableButOff: ['go/glm-5.4', 'go/minimax-m4'] })

        opencodeLive.models = Array.from({ length: 90 }, (_, index) => ({ id: `console/model-${index}` }))
        const [whole] = (await status('claude', 'claude-sonnet-4-5', claude)).connections
        expect(whole?.availableButOff).toHaveLength(90)
    })
})

describe('ai_status without credits', () => {
    it('neither asks the hub for the credit nor speaks of it', async () => {
        brand.credits = false
        const out = await status('rerun', 'rerun-balanced', rerun)
        expect(hub.calls).toEqual([])
        expect(JSON.stringify(out)).not.toMatch(/credit(?!ential)/i)
        const { description } = aiStatusTools({ agent: { id: 'scout', resolved: {} }, provider: 'rerun', model: 'rerun-max' } as unknown as RunContext).ai_status as { description: string }
        expect(description).not.toMatch(/credit/i)
    })
})

describe('set_own_model', () => {
    const author = { id: 'u1', name: 'Ada' }
    type CalledTool = { description: string; execute: (input: Record<string, unknown>, options: { toolCallId: string; messages: [] }) => Promise<unknown> }
    const tools = (ctx: Record<string, unknown>) =>
        aiStatusTools({ agent: { id: 'scout', resolved: { connection: claude } }, provider: 'claude', model: 'claude-sonnet-4-5', ...ctx } as unknown as RunContext) as unknown as Record<string, CalledTool>

    it('is offered only to a chat turn the person wrote themselves', () => {
        expect(Object.keys(tools({ author }))).toContain(SET_OWN_MODEL_TOOL)
        for (const ctx of [{}, { author, called: true }, { author, calledBy: { id: 'boss', name: 'Boss' } }, { author, readOnly: true }, { author: { ...author, via: 'foreman' } }]) {
            expect(Object.keys(tools(ctx))).not.toContain(SET_OWN_MODEL_TOOL)
        }
    })

    it('points the user asking for a model at the tool, never at the picker', () => {
        expect(tools({ author }).ai_status.description).toContain('call set_own_model')
        expect(tools({}).ai_status.description).toContain('model picker of the chat')
    })

    it('keeps every description within what the OpenAI chat API accepts', () => {
        for (const ctx of [{}, { author }]) for (const [name, t] of Object.entries(tools(ctx))) expect(t.description.length, name).toBeLessThanOrEqual(1024)
    })

    it('hands the pick to the hub and returns its answer, refusal included', async () => {
        hub.answer = { error: 'No AI connection of this workspace runs "grok-4.7", so nothing was changed.' }
        const out = await tools({ author })[SET_OWN_MODEL_TOOL].execute({ model: 'grok-4.7' }, { toolCallId: 'c', messages: [] })
        expect(hub.calls).toEqual([SET_OWN_MODEL_TOOL])
        expect(hub.args).toEqual([{ model: 'grok-4.7' }])
        expect(hub.timeouts).toEqual([ACCOUNT_HUB_TIMEOUT_MS])
        expect(out).toEqual(hub.answer)
    })

    it('says the model stayed when the hub cannot be reached', async () => {
        hub.answer = new Error('Hub call failed (502)')
        const out = await tools({ author })[SET_OWN_MODEL_TOOL].execute({ model: 'gemini-4-neon', connectionId: 'google' }, { toolCallId: 'c', messages: [] })
        expect(hub.args).toEqual([{ model: 'gemini-4-neon', connectionId: 'google' }])
        expect(out).toEqual({ error: 'Your model was not changed: Hub call failed (502)' })
    })
})
