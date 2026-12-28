import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-provider-registry-'))

const { describe, expect, it } = await import('vitest')
const { providerRuntime } = await import('./provider-registry.js')

describe('providerRuntime', () => {
    it('runs the three CLIs through their bridge, each reaching the MCP servers its own way', () => {
        expect(providerRuntime('claude')).toMatchObject({ cli: true, mcpRelay: 'in-process', keepsThread: false, ownWebSearch: true, refusesUnlistedModels: false })
        expect(providerRuntime('codex')).toMatchObject({ cli: true, mcpRelay: 'loopback-http', keepsThread: true, ownWebSearch: true, refusesUnlistedModels: true })
        expect(providerRuntime('antigravity')).toMatchObject({ cli: true, mcpRelay: 'loopback-http', keepsThread: true, ownWebSearch: false, refusesUnlistedModels: true })
        expect(providerRuntime('antigravity').syncAuthAfterExit).toBeTypeOf('function')
    })

    it('gives a provider with nothing of its own the defaults of an API key', () => {
        for (const provider of ['anthropic', 'openai', 'google', 'openrouter', 'opencode'] as const) {
            expect(providerRuntime(provider)).toEqual({ cli: false, mcpRelay: 'none', keepsThread: false, ownWebSearch: false, billsRerunCredit: false, ownEndpoint: false, refusesUnlistedModels: false })
        }
    })

    it('marks what a single provider does', () => {
        expect(providerRuntime('rerun').billsRerunCredit).toBe(true)
        expect(providerRuntime('custom').ownEndpoint).toBe(true)
        expect(providerRuntime('grok')).toMatchObject({ cli: false, ownWebSearch: true, refusesUnlistedModels: true })
        expect(providerRuntime('grok').ownWebSearchRefused?.(null)).toBe(false)
        expect(providerRuntime('codex').syncAuthAfterExit).toBeTypeOf('function')
        expect(providerRuntime('claude').syncAuthAfterExit).toBeUndefined()
        expect(providerRuntime('claude').refreshPlanLimitsAfterRun).toBeTypeOf('function')
        expect(providerRuntime('codex').refreshPlanLimitsAfterRun).toBeUndefined()
    })

    it('reads a Claude sign-in as renewed once the token the CLI was spawned with is no longer the one on file', () => {
        const connection = { id: 'cnx', env: { CLAUDE_CODE_OAUTH_TOKEN: 'renewed' }, config: {} } as never
        expect(providerRuntime('claude').signInOutlived?.(connection, 'spawned')).toBe(true)
        expect(providerRuntime('claude').signInOutlived?.(connection, 'renewed')).toBe(false)
        expect(providerRuntime('anthropic').signInOutlived).toBeUndefined()
    })
})
