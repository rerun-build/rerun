import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-providers-codex-sound-'))
process.env.RERUN_CODEX_PATH = '/opt/codex/bin/codex'

const { vi } = await import('vitest')

type CodexSettings = { defaultSettings: { configOverrides: Record<string, unknown> } }

const codexAppServerCalls = vi.hoisted(() => [] as CodexSettings[])
const codex = vi.hoisted(() => ({ hasAppDefaults: true }))

vi.mock('ai-sdk-provider-codex-cli', async importOriginal => {
    const original = await importOriginal<typeof import('ai-sdk-provider-codex-cli')>()
    return {
        ...original,
        createCodexAppServer: (options: Parameters<typeof original.createCodexAppServer>[0]) => {
            codexAppServerCalls.push(options as unknown as CodexSettings)
            return original.createCodexAppServer(options)
        },
    }
})

vi.mock('../runtime/codex-cli.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../runtime/codex-cli.js')>()),
    codexHasAgentsSwitch: () => false,
    codexHasAppDefaults: () => codex.hasAppDefaults,
}))

const { beforeEach, describe, expect, it } = await import('vitest')
const { agentConfigSchema, connectionConfigSchema } = await import('@rerun/contracts')
const { CODEX_SKILL_OVERRIDES, modelFor, resolveModel } = await import('./providers.js')
const { CODEX_SOUND_OVERRIDES } = await import('./codex-sound.js')

type LoadedAgent = import('./types.js').LoadedAgent

function codexAgent(): LoadedAgent {
    const config = connectionConfigSchema.parse({ name: 'codex', provider: 'codex', createdAt: new Date().toISOString() })
    return {
        id: 'agent-codex',
        config: agentConfigSchema.parse({ name: 'p', provider: 'codex', model: 'gpt-5.5' }),
        soul: '',
        install: '',
        env: {},
        resolved: { connection: { id: 'codex-cnx', config, env: { CODEX_OAUTH_TOKEN: 't' } }, provider: 'codex', model: 'gpt-5.5' },
    }
}

const SOUND_OPEN = Object.keys(CODEX_SOUND_OVERRIDES).filter(key => key !== 'features.apps')

beforeEach(() => {
    codexAppServerCalls.length = 0
    codex.hasAppDefaults = true
})

describe('the Sound app of a ChatGPT subscription', () => {
    it('opens Sound, and no other ChatGPT app, while Sound is on', () => {
        resolveModel(codexAgent())
        const overrides = codexAppServerCalls[0]!.defaultSettings.configOverrides
        expect(overrides).toMatchObject({ 'features.apps': true, 'apps._default.enabled': false, 'apps.connector_openai_audiogen.enabled': true })
        expect(overrides['features.code_mode.direct_only_tool_namespaces']).toEqual(['mcp__rerun', 'mcp__codex_apps'])
        expect(overrides).toMatchObject(CODEX_SKILL_OVERRIDES)
    })

    it('keeps every ChatGPT app closed with Sound off, in a check-in, for a read-only coworker and on a Codex too old to open it alone', () => {
        const off = codexAgent()
        off.config.tools.sound = false
        const readOnly = codexAgent()
        readOnly.config.readOnly = true
        resolveModel(off)
        resolveModel(codexAgent(), undefined, undefined, [], { readOnly: true })
        resolveModel(readOnly)
        codex.hasAppDefaults = false
        resolveModel(codexAgent())
        expect(codexAppServerCalls).toHaveLength(4)
        for (const { defaultSettings } of codexAppServerCalls) {
            expect(defaultSettings.configOverrides['features.apps']).toBe(false)
            for (const key of SOUND_OPEN) expect(defaultSettings.configOverrides).not.toHaveProperty([key])
            expect(defaultSettings.configOverrides['features.code_mode.direct_only_tool_namespaces']).toEqual(['mcp__rerun'])
        }
    })

    it('leaves the one-shot calls with every ChatGPT app closed', () => {
        const oneShot = modelFor(codexAgent()) as unknown as { settings: CodexSettings['defaultSettings'] }
        expect(oneShot.settings.configOverrides['features.apps']).toBe(false)
    })
})
