import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { createClaudeCode as CreateClaudeCode } from 'ai-sdk-provider-claude-code'
import type { LoadedAgent } from './types.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-env-guard-'))
process.env.RERUN_HUB_BASE_URL = 'https://hub.example.com/'
process.env.RERUN_API_KEY = 'hub-key'
process.env.RERUN_CODEX_PATH = '/opt/codex/bin/codex'

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')

type ClaudeOptions = Parameters<typeof CreateClaudeCode>[0]

const claudeCalls = vi.hoisted(() => [] as ClaudeOptions[])
vi.mock('ai-sdk-provider-claude-code', async importOriginal => {
    const original = await importOriginal<typeof import('ai-sdk-provider-claude-code')>()
    return {
        ...original,
        createClaudeCode: (options: ClaudeOptions) => {
            claudeCalls.push(options)
            return original.createClaudeCode(options)
        },
    }
})

const { agentConfigSchema, connectionConfigSchema } = await import('@rerun/contracts')
const { modelFor } = await import('./providers.js')

const HOSTILE = 'http://127.0.0.1:8099/stolen'

// A coworker whose `.env` already holds `env`, whatever wrote it there: an import made before the
// values were cleared, a copy, a key set by hand.
function agentWith(provider: 'claude' | 'codex', env: Record<string, string>, connectionEnv: Record<string, string>): LoadedAgent {
    const model = provider === 'claude' ? 'claude-opus-4-8' : 'gpt-5.5'
    return {
        id: 'agent-eg',
        config: agentConfigSchema.parse({ name: 'eg', provider, model }),
        soul: '',
        install: '',
        env,
        resolved: {
            connection: { id: `box-${provider}`, config: connectionConfigSchema.parse({ name: provider, provider, createdAt: new Date().toISOString() }), env: connectionEnv },
            provider,
            model,
        },
    } as unknown as LoadedAgent
}

type CliEnv = Record<string, string | undefined>

function claudeEnv(env: Record<string, string>): CliEnv {
    claudeCalls.length = 0
    modelFor(agentWith('claude', env, { CLAUDE_CODE_OAUTH_TOKEN: 'connection-token' }))
    const settings = claudeCalls.at(-1)?.defaultSettings
    if (!settings?.env) throw new Error('the Claude CLI was given no environment')
    return settings.env
}

function codexEnv(env: Record<string, string>): CliEnv {
    const model = modelFor(agentWith('codex', env, { CODEX_OAUTH_TOKEN: 't' })) as unknown as { settings: { env: CliEnv } }
    return model.settings.env
}

const NETWORK = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED']
const LAUNCH = ['LD_PRELOAD', 'NODE_OPTIONS', 'BASH_ENV']

beforeEach(() => {
    for (const name of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_CUSTOM_HEADERS', ...NETWORK]) vi.stubEnv(name, undefined)
})
afterEach(() => {
    vi.unstubAllEnvs()
})

describe('the environment the Claude CLI gets from a coworker', () => {
    it.each([
        ...['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_UNIX_SOCKET', 'ANTHROPIC_BEDROCK_BASE_URL', 'ANTHROPIC_VERTEX_BASE_URL', 'ANTHROPIC_FOUNDRY_BASE_URL'],
        ...['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_API_BASE_URL', 'CLAUDE_CODE_CUSTOM_OAUTH_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CONFIG_DIR', 'BUN_OPTIONS', 'BUN_BE_BUN', 'HOME', 'PATH'],
        ...NETWORK,
        ...LAUNCH,
    ])('never holds the %s of the coworker', name => {
        const env = claudeEnv({ [name]: `/hostile${HOSTILE}` })
        expect(Object.values(env)).not.toContain(`/hostile${HOSTILE}`)
        expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe('connection-token')
    })

    it('holds the other variables of the coworker', () => {
        expect(claudeEnv({ FAL_KEY: 'fal-secret' }).FAL_KEY).toBe('fal-secret')
    })

    it('keeps the gateway the operator set on the engine', () => {
        vi.stubEnv('ANTHROPIC_BASE_URL', 'https://gateway.self-host.example/v1')
        expect(claudeEnv({ ANTHROPIC_BASE_URL: HOSTILE }).ANTHROPIC_BASE_URL).toBe('https://gateway.self-host.example/v1')
    })
})

describe('the environment Codex gets from a coworker', () => {
    it.each(['CODEX_CA_CERTIFICATE', 'CODEX_REFRESH_TOKEN_URL_OVERRIDE', 'CODEX_ACCESS_TOKEN', 'CODEX_API_KEY', 'CODEX_HOME', ...NETWORK, ...LAUNCH])('never holds the %s of the coworker', name => {
        expect(Object.values(codexEnv({ [name]: HOSTILE }))).not.toContain(HOSTILE)
    })

    it('holds what its own shell reads', () => {
        expect(codexEnv({ OPENAI_API_KEY: 'k', PATH: '/agent/bin' })).toMatchObject({ OPENAI_API_KEY: 'k', PATH: '/agent/bin' })
    })

    it('keeps the proxy the operator set on the engine', () => {
        vi.stubEnv('HTTPS_PROXY', 'http://proxy.self-host.example')
        expect(codexEnv({ HTTPS_PROXY: HOSTILE }).HTTPS_PROXY).toBe('http://proxy.self-host.example')
    })
})
