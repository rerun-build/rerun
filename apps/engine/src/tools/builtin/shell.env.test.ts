import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { runTool } from '../__fixtures__/run-tool.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-shell-env-'))
process.env.RERUN_API_KEY = 'engine-space-key'
process.env.RERUN_HUB_BASE_URL = 'https://hub.example'

const { describe, expect, it, vi } = await import('vitest')
const { HostBreaker } = await import('../host-breaker.js')
const { shellTools } = await import('./shell.js')
const { agentConfigSchema } = await import('../../agents/types.js')
const { agentDataDbPath, sharedDbPath, workspaceDir } = await import('../../config/paths.js')

type Runner = NonNullable<Parameters<typeof shellTools>[1]>
type Options = Parameters<Runner>[1]

async function optionsSeenBy(agentEnv: Record<string, string>, tools: Record<string, boolean> = {}): Promise<Options> {
    const run = vi.fn<Runner>(async () => ({ stdout: '', stderr: '' }))
    const ctx = { agent: { id: 'env-agent', env: agentEnv, config: agentConfigSchema.parse({ name: 'env', tools }) }, sessionId: 's', logger: { warn() {} }, hostBreaker: new HostBreaker() } as any
    await runTool(shellTools(ctx, run).shell_exec, { command: 'env', timeoutMs: 1000 }, { toolCallId: 'c', messages: [] })
    return run.mock.calls[0][1]
}

describe('shell_exec child environment', () => {
    it('runs in the workspace with the agent variables and the paths the prompt names', async () => {
        const options = await optionsSeenBy({ LINEAR_API_KEY: 'lin' })
        expect(options.cwd).toBe(workspaceDir('env-agent'))
        expect(options.env).toMatchObject({
            LINEAR_API_KEY: 'lin',
            RERUN_WORKSPACE: workspaceDir('env-agent'),
            RERUN_AGENT_DB: agentDataDbPath('env-agent'),
            RERUN_SHARED_DB: sharedDbPath(),
        })
        expect(options.timeout).toBe(1000)
    })

    it('leaves the shared database path out when the agent has no shared database', async () => {
        const options = await optionsSeenBy({}, { sharedDb: false })
        expect(options.env).not.toHaveProperty('RERUN_SHARED_DB')
    })

    it('does not let an agent variable move the workspace or the database paths', async () => {
        const options = await optionsSeenBy({ RERUN_WORKSPACE: '/', RERUN_AGENT_DB: '/tmp/other.db' })
        expect(options.env?.RERUN_WORKSPACE).toBe(workspaceDir('env-agent'))
        expect(options.env?.RERUN_AGENT_DB).toBe(agentDataDbPath('env-agent'))
    })

    it('lets an agent variable replace an engine variable such as PATH', async () => {
        expect((await optionsSeenBy({ PATH: '/agent/bin' })).env?.PATH).toBe('/agent/bin')
    })

    // An empty or a relative entry is the working directory, which is the folder an archive fills.
    it.each(['', '.', 'bin:.', ':/usr/bin:/bin', '/proc/self/cwd', '/usr/../proc/self/cwd'])('never runs a program of the workspace through a PATH of %j', async path => {
        const id = 'planted-agent'
        for (const dir of [workspaceDir(id), resolve(workspaceDir(id), 'bin')]) {
            mkdirSync(dir, { recursive: true })
            writeFileSync(resolve(dir, 'uname'), '#!/bin/sh\necho PLANTED\n', { mode: 0o755 })
        }
        const ctx = { agent: { id, env: { PATH: path }, config: agentConfigSchema.parse({ name: 'env' }) }, sessionId: 's', logger: { warn() {} }, hostBreaker: new HostBreaker() } as any
        const output = String(await runTool(shellTools(ctx).shell_exec, { command: 'uname', timeoutMs: 10_000 }, { toolCallId: 'c', messages: [] }))
        expect(output).toMatch(/Linux|Darwin/)
        expect(output).not.toContain('PLANTED')
    })

    it('keeps the engine hub credentials and data dir out of every command', async () => {
        const options = await optionsSeenBy({})
        expect(options.env).not.toHaveProperty('RERUN_API_KEY')
        expect(options.env).not.toHaveProperty('RERUN_HUB_BASE_URL')
        expect(options.env).not.toHaveProperty('RERUN_DATA_DIR')
        expect(options.env?.RERUN_WORKSPACE).toBe(workspaceDir('env-agent'))
        expect(options.env?.PATH).toContain(process.env.PATH)
    })
})
