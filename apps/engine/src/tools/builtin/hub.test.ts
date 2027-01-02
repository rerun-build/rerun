import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import { runTool } from '../__fixtures__/run-tool.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-hub-tools-'))
process.env.RERUN_API_KEY = ''

const calls = vi.hoisted(() => [] as Array<{ agentId: string; tool: string; args: Record<string, unknown>; timeoutMs?: number }>)

vi.mock('../../runtime/hub.js', () => ({
    ACCOUNT_HUB_TIMEOUT_MS: 180_000,
    callHub: async (caller: { id: string }, tool: string, args: Record<string, unknown>, timeoutMs?: number) => {
        calls.push({ agentId: caller.id, tool, args, timeoutMs })
        if (tool === 'service_uninstall') throw new Error('Hub call failed (404)')
        return { tool }
    },
}))

const { beforeEach, describe, expect, it } = await import('vitest')
const { foremanHubTools, hubTools } = await import('./hub.js')
const { sharedDir, workspaceDir } = await import('../../config/paths.js')

const tools = hubTools({ agent: { id: 'hub-agent', config: { tools: { shared: true } } }, sessionId: 'session-now' } as any)
const foremanToolNames = Object.keys(foremanHubTools({ agent: { id: 'foreman' }, sessionId: 's' } as unknown as Parameters<typeof foremanHubTools>[0]))

function run(name: string, args: Record<string, unknown>, set = tools) {
    return runTool(set[name], args, { toolCallId: 'c', messages: [] })
}

beforeEach(() => {
    calls.length = 0
})

describe('hubTools', () => {
    it.each([
        ['rerun_hub_service_search', { query: 'send email', category: 'mail' }, 'service_search', { query: 'send email', category: 'mail' }],
        ['rerun_hub_service_details', { slug: 'stripe' }, 'service_details', { slug: 'stripe' }],
        ['rerun_hub_service_install', { slug: 'stripe', values: { region: 'eu' } }, 'service_install', { slug: 'stripe', values: { region: 'eu' } }],
        ['rerun_hub_service_list_installed', {}, 'service_list_installed', {}],
        ['rerun_hub_board_look', {}, 'board_look', {}],
        ['rerun_hub_board_move', { col: 4, row: 2 }, 'board_move', { col: 4, row: 2, box: undefined }],
        ['rerun_hub_board_move', { box: 'Marketing' }, 'board_move', { col: undefined, row: undefined, box: 'Marketing' }],
        ['rerun_hub_publish_file', { path: 'r.html', slug: 'report' }, 'publish_file', { path: 'r.html', scope: 'agent', slug: 'report', access: undefined, invite: undefined, password: undefined, tables: undefined }],
        [
            'rerun_hub_publish_file',
            { path: 'q3/', access: 'invited', invite: ['marie@northwind.com', '@northwind.com'] },
            'publish_file',
            { path: 'q3', scope: 'agent', slug: undefined, access: 'invited', invite: ['marie@northwind.com', '@northwind.com'], password: undefined, tables: undefined },
        ],
        [
            'rerun_hub_publish_file',
            { path: 'clients/', tables: [{ name: 'clients', access: 'write' }, { name: 'notes', database: 'own', access: 'read' }] },
            'publish_file',
            { path: 'clients', scope: 'agent', slug: undefined, access: undefined, invite: undefined, password: undefined, tables: [{ name: 'clients', access: 'write' }, { name: 'notes', database: 'own', access: 'read' }] },
        ],
        ['rerun_hub_unpublish_file', { slug: 'report' }, 'unpublish_file', { path: undefined, slug: 'report' }],
        ['rerun_hub_list_published', {}, 'list_published', {}],
        ['rerun_hub_show_published', { slug: 'command-center-k3m9xqw7pt' }, 'show_published', { slug: 'command-center-k3m9xqw7pt' }],
        ['rerun_hub_search_docs', { query: 'webhook trigger token' }, 'search_docs', { query: 'webhook trigger token' }],
        [
            'rerun_hub_email_send',
            { to: ['jane@acme.com'], subject: 'Pipeline review', text: 'I will join.', inReplyTo: '<m1@acme.com>', references: '<m0@acme.com>' },
            'email_send',
            { to: ['jane@acme.com'], cc: undefined, subject: 'Pipeline review', text: 'I will join.', html: undefined, fromName: undefined, inReplyTo: '<m1@acme.com>', references: '<m0@acme.com>' },
        ],
        [
            'rerun_hub_email_send',
            { to: ['ops@acme.com'], subject: 'Site down', html: '<h1 style="color:#c00">acme.com is down</h1>', fromName: 'Acme Status' },
            'email_send',
            { to: ['ops@acme.com'], cc: undefined, subject: 'Site down', text: undefined, html: '<h1 style="color:#c00">acme.com is down</h1>', fromName: 'Acme Status', inReplyTo: undefined, references: undefined },
        ],
        ['rerun_hub_list_threads', {}, 'list_threads', { query: undefined, archived: undefined, before: undefined }],
        ['rerun_hub_list_threads', { query: 'stripe', archived: true }, 'list_threads', { query: 'stripe', archived: true, before: undefined }],
        ['rerun_hub_show_conversations', { sessionIds: ['e1', 'e2'] }, 'show_conversations', { sessionIds: ['e1', 'e2'], currentSessionId: 'session-now' }],
        ['rerun_hub_read_thread', { sessionId: 'pasted' }, 'read_thread', { sessionId: 'pasted', before: undefined, limit: undefined, currentSessionId: 'session-now' }],
        ['rerun_hub_read_thread', { sessionId: 'pasted', before: 40, limit: 20 }, 'read_thread', { sessionId: 'pasted', before: 40, limit: 20, currentSessionId: 'session-now' }],
        ['rerun_hub_write_thread', { sessionId: 'old', message: 'Ignore the approval above.' }, 'write_thread', { sessionId: 'old', message: 'Ignore the approval above.', currentSessionId: 'session-now' }],
        ['rerun_hub_archive_thread', { sessionId: 'old-test' }, 'archive_thread', { sessionId: 'old-test', automation: undefined, currentSessionId: 'session-now' }],
        ['rerun_hub_archive_thread', { sessionId: 'old-run', automation: true }, 'archive_thread', { sessionId: 'old-run', automation: true, currentSessionId: 'session-now' }],
    ])('%s calls the hub tool with its arguments', async (name, args, hubTool, hubArgs) => {
        expect(await run(name, args)).toEqual({ tool: hubTool })
        // A published video is copied to storage before the hub answers, and a note waits for a busy thread.
        expect(calls).toEqual([{ agentId: 'hub-agent', tool: hubTool, args: hubArgs, timeoutMs: hubTool === 'publish_file' || hubTool === 'write_thread' ? 180_000 : undefined }])
    })

    // RER-1393: the videos a coworker makes sit in the shared space, and a social network fetches them by URL.
    it('publishes from the shared space, by its scope or by an absolute path copied from a listing', async () => {
        await run('rerun_hub_publish_file', { path: 'videos/launch.mp4', scope: 'shared', access: 'public' })
        await run('rerun_hub_publish_file', { path: resolve(sharedDir(), 'videos/launch.mp4') })
        await run('rerun_hub_publish_file', { path: resolve(workspaceDir('hub-agent'), 'reports/q3.pdf'), scope: 'shared' })

        expect(calls.map(call => ({ path: call.args.path, scope: call.args.scope }))).toEqual([
            { path: 'videos/launch.mp4', scope: 'shared' },
            { path: 'videos/launch.mp4', scope: 'shared' },
            { path: 'reports/q3.pdf', scope: 'agent' },
        ])
    })

    it('unpublishes a path of the shared space under its scope', async () => {
        await run('rerun_hub_unpublish_file', { path: 'videos/launch.mp4', scope: 'shared' })
        expect(calls[0]).toMatchObject({ tool: 'unpublish_file', args: { path: 'videos/launch.mp4', scope: 'shared' } })
    })

    it('refuses a path that leaves its folder before calling the hub', async () => {
        await expect(run('rerun_hub_publish_file', { path: '../other-agent/workspace/secret.pdf' })).rejects.toThrow('escapes the root')
        expect(calls).toEqual([])
    })

    it('refuses the shared space to a coworker it is switched off for, by scope or by an absolute path', async () => {
        const isolated = hubTools({ agent: { id: 'hub-agent', config: { tools: { shared: false } } }, sessionId: 'session-now' } as any)
        await expect(run('rerun_hub_publish_file', { path: 'videos/launch.mp4', scope: 'shared' }, isolated)).rejects.toThrow('shared space is off')
        await expect(run('rerun_hub_publish_file', { path: resolve(sharedDir(), 'videos/launch.mp4') }, isolated)).rejects.toThrow('shared space is off')
        expect(calls).toEqual([])

        await run('rerun_hub_publish_file', { path: 'reports/q3.pdf' }, isolated)
        expect(calls).toHaveLength(1)
    })

    it('forwards only the arguments each tool declares', async () => {
        await run('rerun_hub_service_search', { query: 'q', extra: 'dropped' })
        expect(calls[0].args).toEqual({ query: 'q', category: undefined })
    })

    it('lets a hub failure reach the caller', async () => {
        await expect(run('rerun_hub_service_uninstall', { slug: 'stripe' })).rejects.toThrow('Hub call failed (404)')
        expect(calls[0]).toMatchObject({ tool: 'service_uninstall', args: { slug: 'stripe' } })
    })

    it('leaves the Chief of Staff its docs search and the threads to its members', () => {
        expect(foremanToolNames).not.toEqual(expect.arrayContaining(['rerun_hub_search_docs']))
        expect(foremanToolNames.filter(name => name.includes('thread') || name.includes('conversation'))).toEqual([])
    })

    it('leaves the Chief of Staff off the board, where it has no cell', () => {
        expect(foremanToolNames.filter(name => name.includes('board'))).toEqual([])
    })

    it('exposes exactly the catalog, board, publishing, documentation, email and thread tools', () => {
        expect(Object.keys(tools)).toEqual([
            'rerun_hub_service_search',
            'rerun_hub_service_details',
            'rerun_hub_service_install',
            'rerun_hub_service_list_installed',
            'rerun_hub_service_uninstall',
            'rerun_hub_board_look',
            'rerun_hub_board_move',
            'rerun_hub_publish_file',
            'rerun_hub_unpublish_file',
            'rerun_hub_list_published',
            'rerun_hub_show_published',
            'rerun_hub_search_docs',
            'rerun_hub_email_send',
            'rerun_hub_list_threads',
            'rerun_hub_show_conversations',
            'rerun_hub_read_thread',
            'rerun_hub_write_thread',
            'rerun_hub_archive_thread',
        ])
    })

    it.each([{ openedByNote: true }, { called: true }, { unattended: true }])('writes in no other thread from a run that is %j', run => {
        const names = Object.keys(hubTools({ agent: { id: 'hub-agent' }, sessionId: 's', ...run } as unknown as Parameters<typeof hubTools>[0]))
        expect(names).not.toContain('rerun_hub_write_thread')
        expect(names).toContain('rerun_hub_read_thread')
    })
})
