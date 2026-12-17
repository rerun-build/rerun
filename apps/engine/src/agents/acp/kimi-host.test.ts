import { describe, expect, it } from 'vitest'
import { withRerunSettings } from './kimi-host.js'

// The shape `kimi login` wrote on the test account (`research/poc-artifacts/acct-config.toml.orig`).
const WRITTEN = [
    'default_model = "kimi-code/kimi-for-coding"',
    '',
    '[providers."managed:kimi-code"]',
    'base_url = "https://api.kimi.ai/coding/v1"',
    'type = "kimi"',
    '',
    '[providers."managed:kimi-code".oauth]',
    'storage = "file"',
    'key = "oauth/kimi-code-env-0e4f99c69cc27850"',
    '',
    '[models."kimi-code/k3.1-pro"]',
    'capabilities = [ "thinking", "tool_use" ]',
    'support_efforts = [ "low", "high", "max" ]',
    '',
    '[thinking]',
    'enabled = true',
    '',
    '[services.moonshot_search]',
    'base_url = "https://api.kimi.ai/coding/v1/search"',
    '',
    '[services.moonshot_search.oauth]',
    'storage = "file"',
    '',
    '[services.moonshot_fetch]',
    'base_url = "https://api.kimi.ai/coding/v1/fetch"',
    '',
].join('\n')

describe('the settings Rerun lays over what kimi login wrote', () => {
    it('keeps the provider, the models and the thinking, drops Moonshot\'s search and fetch, and loads every MCP tool at once', () => {
        const next = withRerunSettings(WRITTEN, 3_600_000)
        expect(next).toContain('[providers."managed:kimi-code".oauth]\nstorage = "file"\nkey = "oauth/kimi-code-env-0e4f99c69cc27850"')
        expect(next).toContain('capabilities = [ "thinking", "tool_use" ]')
        expect(next).toContain('[thinking]\nenabled = true')
        expect(next).not.toContain('services')
        expect(next.endsWith('\n\n[mcp]\ndefault_deferred = false\ntool_timeout_ms = 3600000\n')).toBe(true)
    })

    it('writes the same file twice in a row, its own MCP settings replaced rather than added', () => {
        const once = withRerunSettings(`${WRITTEN}\n[mcp]\ndefault_deferred = true\nstartup_timeout_ms = 5\n`)
        expect(withRerunSettings(once)).toBe(once)
        expect(once.match(/\[mcp\]/g)).toHaveLength(1)
        expect(once).not.toContain('startup_timeout_ms')
    })

    it('starts the settings of a folder that has none', () => {
        expect(withRerunSettings('', 60_000)).toBe('[mcp]\ndefault_deferred = false\ntool_timeout_ms = 60000\n')
    })
})
