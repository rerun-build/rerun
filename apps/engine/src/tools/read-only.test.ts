import { describe, expect, it } from 'vitest'
import { READ_ONLY_OFF_TOOLS } from '@rerun/contracts'
import { agentConfigSchema } from '../agents/types.js'
import { readingMcp, readingRunServers, runToolsConfig } from './read-only.js'
import type { PooledMcp } from './mcp-pool.js'

const named = (name: string, annotations?: Record<string, unknown>) => ({ name, ...(annotations ? { annotations } : {}) })

const reads = (tool: ReturnType<typeof named>) => readingMcp({ agentId: 'a', name: 's', tools: [tool] as PooledMcp['tools'], call: async () => ({ content: [] }) }).tools.length === 1

describe('which actions of a connected app read', () => {
    it('reads the verb of a connected app’s action', () => {
        for (const name of ['GITHUB_LIST_COMMITS', 'GITHUB_GET_A_REPOSITORY', 'GMAIL_FETCH_EMAILS', 'search_issues', 'getFileContents', 'notion-retrieve-page']) expect(reads(named(name)), name).toBe(true)
        for (const name of ['GMAIL_SEND_EMAIL', 'GITHUB_CREATE_AN_ISSUE', 'delete_file', 'updatePage', 'slack-post-message', 'frobnicate']) expect(reads(named(name)), name).toBe(false)
    })

    it('holds back an action named after what it acts on', () => {
        for (const name of ['previewDeployment-delete', 'previewDeployment-redeploy', 'resolve_diff_thread', 'notion-resolve-suggested-edit', 'view_create', 'list_add_member']) expect(reads(named(name)), name).toBe(false)
        for (const name of ['get_status_updates', 'list_deploys', 'list_comments', 'previewDeployment-one']) expect(reads(named(name)), name).toBe(true)
    })

    it('takes the server’s own annotation over the name', () => {
        expect(reads(named('send_digest', { readOnlyHint: true }))).toBe(true)
        expect(reads(named('list_and_purge', { readOnlyHint: false }))).toBe(false)
        expect(reads(named('get_or_reset', { destructiveHint: true }))).toBe(false)
    })
})

describe('runToolsConfig', () => {
    it('turns off every family read-only turns off, whatever the switches say', () => {
        const config = runToolsConfig(agentConfigSchema.parse({ name: 'a', readOnly: true }))
        for (const family of READ_ONLY_OFF_TOOLS) expect(family === 'self' ? config.selfImprovement.enabled : config.tools[family], family).toBe(false)
        expect(config.tools.filesystem).toBe(true)
        expect(config.tools.web).toBe(true)
    })

    it('leaves a coworker that is not read-only as it is', () => {
        const config = agentConfigSchema.parse({ name: 'a' })
        expect(runToolsConfig(config)).toBe(config)
    })
})

describe('readingMcp', () => {
    const calls: string[] = []
    const server: PooledMcp = {
        agentId: 'a',
        name: 'github',
        tools: [named('list_commits'), named('create_issue')] as PooledMcp['tools'],
        call: async name => {
            calls.push(name)
            return { content: [] }
        },
    }

    it('lists and runs only the actions that read', async () => {
        const reading = readingMcp(server)
        expect(reading.tools.map(tool => tool.name)).toEqual(['list_commits'])
        await reading.call('list_commits', {})
        await expect(reading.call('create_issue', {})).rejects.toThrow('not available to a read-only coworker')
        expect(calls).toEqual(['list_commits'])
    })

    it('drops a server the engine does not relay', () => {
        const servers = readingRunServers([{ name: 'github', args: [], env: {}, headers: {}, relay: server }, { name: 'native', args: [], env: {}, headers: {}, command: 'npx' }] as never)
        expect(servers.map(entry => entry.name)).toEqual(['github'])
        expect(servers[0]!.relay!.tools.map(tool => tool.name)).toEqual(['list_commits'])
    })
})
