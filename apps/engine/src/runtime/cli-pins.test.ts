import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CLI_PINS } from './cli-pins.js'

const REPO_DIR = resolve(import.meta.dirname, '../../../..')
const read = (file: string) => readFileSync(resolve(REPO_DIR, file), 'utf8')

describe('CLI_PINS', () => {
    // pnpm cannot read a JSON of the engine: the override is the copy, held to the pin here.
    it('is the Agent SDK the workspace overrides and locks', () => {
        const overrides = JSON.parse(read('package.json')).pnpm.overrides as Record<string, string>
        expect(overrides['@anthropic-ai/claude-agent-sdk']).toBe(CLI_PINS.claudeAgentSdk.version)
        expect(read('pnpm-lock.yaml')).toContain(`/@anthropic-ai/claude-agent-sdk@${CLI_PINS.claudeAgentSdk.version}(`)
    })

    it('carries a checksum for every asset it downloads', () => {
        for (const sha of Object.values(CLI_PINS.antigravity.sha256)) expect(sha).toMatch(/^[0-9a-f]{64}$/)
        for (const { archive, binary } of Object.values(CLI_PINS.kimi.sha256)) {
            expect(archive).toMatch(/^[0-9a-f]{64}$/)
            expect(binary).toMatch(/^[0-9a-f]{64}$/)
        }
    })
})
