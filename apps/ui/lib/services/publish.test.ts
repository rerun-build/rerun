import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { assertAgentInWorkspace, visibleAgentIds, workspaceActor } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { copyPublishedVersion, deleteFile, EngineRequestError, fetchRawFile, listFiles, supportsPublishedFiles } from '@/lib/engine/client'
import { fakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { LINEAR_BUDGET_MS, elapsedMs } from '@/test/time-budget'

import { listPublished, publishFile, showPublished, unpublishFile } from './publish'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
const pageDomains = vi.hoisted(() => ({ hosts: new Map<string, string>() }))
vi.mock('@rerun/cloud/page-domains.server', () => ({
    pageHostsOfWorkspace: async () => pageDomains.hosts,
    pageOfDomainHost: async (hostname: string) => (hostname === 'portal.acme.com' ? { slug: 'command-center-k3m9xqw7pt', workspaceId: 7 } : null),
}))
vi.mock('@rerun/cloud/organizations.server', async importOriginal => ({
    ...(await importOriginal<typeof import('@rerun/cloud/organizations.server')>()),
    organizationOfPagesHost: async (hostname: string) => {
        const [slug, ...parent] = hostname.split('.')
        return ['pages.acme-sites.com', 'acme-pages.co.uk'].includes(parent.join('.')) ? { organizationId: 'org-acme', slug } : null
    },
}))
vi.mock('@/app/api/_services/workspace-engine.service', () => {
    const conn = { baseUrl: 'http://engine.test', apiKey: 'key' }
    return { getWorkspaceConnection: vi.fn(async () => conn), findWorkspaceEngine: vi.fn(async () => ({ conn })) }
})
vi.mock('@/app/api/_services/audit.service', () => ({ recordAudit: vi.fn(async () => undefined) }))
vi.mock('@/lib/engine/client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/engine/client')>()),
    listFiles: vi.fn(async () => []),
    supportsPublishedFiles: vi.fn(async () => false),
    copyPublishedVersion: vi.fn(async (_conn: unknown, _agent: string, copy: { paths: string[] }) => copy.paths.map(() => 1000)),
    deleteFile: vi.fn(async () => undefined),
    fetchRawFile: vi.fn(async () => new Response('<title>Daily Brief</title>', { headers: { 'Content-Type': 'text/html' } })),
}))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitCoworkerEvent: vi.fn() }))
vi.mock('@/app/api/_auth/access', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/access')>()),
    assertAgentInWorkspace: vi.fn(),
    visibleAgentIds: vi.fn(async () => 'all'),
}))

const SLUG = 'command-center-k3m9xqw7pt'
const row = (slug: string, title: string, contentType: string, agentId = 'agent-ops') => ({
    slug,
    agent_id: agentId,
    source_path: `sites/${slug}`,
    kind: contentType === 'text/html' ? 'site' : 'file',
    content_type: contentType,
    size: 10,
    title,
    access: 'workspace',
    requested_access: null,
    invited: [],
    password_hash: null,
    thumbnail_key: null,
    created_at: '2026-12-01',
    updated_at: '2026-12-01',
})
const ROWS = [row(SLUG, 'Command center', 'text/html'), row('q3-report-a1b2c3d4e5', 'Q3 report', 'application/pdf')]

function slugAsked(calls: readonly SupabaseCall[]): unknown {
    return calls.find(call => call.method === 'eq' && call.args[0] === 'slug')?.args[1]
}

// A coworker brings back a page already published, its own or another coworker's.
describe('showPublished', () => {
    const MEMBER = { kind: 'user', userId: 'user-1', workspaceId: 7, role: 'member', boxScope: 'all' } as const

    beforeEach(() => {
        vi.stubEnv('PUBLISH_HOST', 'rerun.site')
        withServiceRole(
            fakeSupabase((table, calls) => {
                if (table !== 'published_files') return undefined
                const slug = slugAsked(calls)
                return slug === undefined ? { data: ROWS } : { data: ROWS.find(listed => listed.slug === slug) ?? null }
            }),
        )
    })
    afterEach(() => vi.unstubAllEnvs())

    it('finds a page by its slug, its address, its address without https://, or its address on an agency’s pages domain', async () => {
        for (const asked of [SLUG, `https://${SLUG}.rerun.site/tasks`, `${SLUG}.rerun.site`, `https://${SLUG}.pages.acme-sites.com/`, `${SLUG}.acme-pages.co.uk`]) {
            await expect(showPublished(workspaceActor(7), asked)).resolves.toMatchObject({ status: 'shown', slug: SLUG, title: 'Command center' })
        }
    })

    it('finds a page by its address on a domain of its own, and gives that address back', async () => {
        pageDomains.hosts = new Map([[SLUG, 'portal.acme.com']])
        await expect(showPublished(workspaceActor(7), 'https://portal.acme.com/tasks')).resolves.toMatchObject({ slug: SLUG, url: 'https://portal.acme.com' })
        pageDomains.hosts = new Map()
    })

    it('never reads the first label of a stranger’s address as a slug', async () => {
        await expect(showPublished(workspaceActor(7), `https://${SLUG}.docs.example.com`)).rejects.toThrow('No published page')
    })

    it('names the pages of the workspace when the slug is unknown, never another file', async () => {
        const miss = showPublished(workspaceActor(7), 'command-centre')

        await expect(miss).rejects.toThrow(`"Command center" (${SLUG})`)
        await expect(miss).rejects.not.toThrow('Q3 report')
    })

    it('shows a member no page of a Box they do not reach', async () => {
        vi.mocked(assertAgentInWorkspace).mockRejectedValueOnce(new AuthorizationError())

        await expect(showPublished(MEMBER, SLUG)).rejects.toThrow(AuthorizationError)
        expect(assertAgentInWorkspace).toHaveBeenCalledWith('agent-ops', 'use', MEMBER)
    })

    it('lists only the pages the member reaches', async () => {
        vi.mocked(visibleAgentIds).mockResolvedValueOnce(new Set(['agent-sales']))

        await expect(showPublished(MEMBER, 'nothing-here')).rejects.toThrow('publish the page first')
    })
})

// A scheduled task and a chat of the same coworker republish one brief under names of their own (RER-940).
describe('publishFile', () => {
    const PATH = 'work/daily-brief.html'
    const AGREED = 'work-daily-brief-psd2ntqk2t'
    const published = { slug: AGREED, kind: 'file', storage_key: `7/${AGREED}/daily-brief.html`, files: null, thumbnail_key: null, data_tables: null, access: 'public', requested_access: null, invited: [], password_hash: null, access_version: 1 }

    function withPublished(existing: typeof published | null) {
        const db = fakeSupabase((table, calls) => {
            if (table === 'agents') return { data: { engine_agent_id: 'engine-agent', space_id: 'space-1', workspace_id: 7 } }
            if (table === 'published_files') return calls.some(call => call.method === 'eq' && call.args[0] === 'source_path') ? { data: existing } : { data: null }
            return undefined
        })
        const bucket = { upload: vi.fn<(key: string, body: unknown) => Promise<{ error: null }>>(async () => ({ error: null })), remove: vi.fn(async () => ({ error: null })) }
        Object.assign(db.client, { storage: { createBucket: vi.fn(async () => ({ error: null })), from: () => bucket } })
        return Object.assign(withServiceRole(db), { bucket })
    }

    const MB = 1024 * 1024
    function engineServes(contentType: string, announcedBytes: number) {
        vi.mocked(fetchRawFile).mockResolvedValueOnce(new Response(new Uint8Array(16), { headers: { 'Content-Type': contentType, 'Content-Length': String(announcedBytes) } }))
    }

    beforeEach(() => vi.stubEnv('PUBLISH_HOST', 'rerun.site'))
    afterEach(() => vi.unstubAllEnvs())

    it('keeps the address of a republished path, whatever name the coworker passes this time', async () => {
        const db = withPublished(published)

        const messages: string[] = []
        for (const slug of ['daily-brief', 'work-daily-brief', AGREED, undefined]) {
            const result = await publishFile('agent-ops', PATH, slug)
            expect(result).toMatchObject({ slug: AGREED, url: `https://${AGREED}.rerun.site` })
            messages.push(result.message)
        }
        expect(db.writes('published_files').map(write => (write.payload as { slug: string }).slug)).toEqual([AGREED, AGREED, AGREED, AGREED])
        expect(messages.map(message => message.includes('kept its address'))).toEqual([true, true, false, false])
    })

    it('reads a path closed by slashes the way it always did', async () => {
        const asked: unknown[] = []
        let current = 0
        withServiceRole(
            fakeSupabase((table, calls) => {
                if (table === 'agents') return { data: { engine_agent_id: 'engine-agent', space_id: 'space-1', workspace_id: 7 } }
                const sourcePath = calls.find(call => call.method === 'eq' && call.args[0] === 'source_path')
                if (table === 'published_files' && sourcePath) asked[current] ??= sourcePath.args[1]
                return table === 'published_files' ? { data: null } : undefined
            }),
        )
        const paths = ['sites/brief/', 'sites/brief///', 'brief', '//', '/', 'a\n//', 'a\n/', 'a/b//c/']
        for (const [index, path] of paths.entries()) {
            current = index
            await publishFile('agent-ops', path).catch(() => undefined)
        }
        expect(asked).toEqual(paths.map(path => path.trim().replace(/(.)\/+$/, '$1')))
    })

    it('reads a long run of slashes in one pass', async () => {
        withPublished(null)
        let pending: Promise<unknown> = Promise.resolve()
        expect(elapsedMs(() => (pending = publishFile('agent-ops', `${'/'.repeat(100_000)}x`).catch(() => undefined)))).toBeLessThan(LINEAR_BUDGET_MS)
        await pending
    })

    it('names a first publish after the slug it is given, with a random suffix', async () => {
        withPublished(null)

        const { slug, message } = await publishFile('agent-ops', PATH, 'daily-brief')

        expect(slug).toMatch(/^daily-brief-[a-z2-9]{10}$/)
        expect(message).not.toContain('kept its address')
    })

    // RER-1393: the videos of a coworker sit in the shared folder, and a social network fetches them by URL.
    it('reads a file of the shared folder, and keeps its link apart from the same path in the coworker’s own folder', async () => {
        const db = withPublished(null)
        engineServes('video/mp4', 4 * MB)

        const result = await publishFile('agent-ops', 'videos/launch.mp4', undefined, { scope: 'shared' })

        expect(result).toMatchObject({ scope: 'shared', path: 'videos/launch.mp4', fileUrl: `https://${result.slug}.rerun.site/__rerun/raw` })
        expect(vi.mocked(listFiles).mock.calls.at(-1)?.[1]).toBe('/shared/files')
        expect(vi.mocked(fetchRawFile).mock.calls.at(-1)?.[1]).toBe('/shared/files')
        expect(db.writes('published_files')[0].payload).toMatchObject({ source_scope: 'shared', source_path: 'videos/launch.mp4' })
    })

    it('reads the coworker’s own folder when no scope is given', async () => {
        const db = withPublished(null)
        await publishFile('agent-ops', PATH)

        expect(vi.mocked(fetchRawFile).mock.calls.at(-1)?.[1]).toBe('/agents/engine-agent/files')
        // Stops reading once the coworker's tool has given up.
        expect(vi.mocked(fetchRawFile).mock.calls.at(-1)?.[4]).toBeInstanceOf(AbortSignal)
        expect(db.writes('published_files')[0].payload).toMatchObject({ source_scope: 'agent' })
    })

    // An engine not updated yet still sends the path as the coworker wrote it.
    it.each(['/data/agents/engine-agent/workspace/reports/q3.pdf', './reports/q3.pdf'])('finds the link of %s under its path in the folder', async path => {
        const db = withPublished(null)
        engineServes('application/pdf', 1 * MB)

        await publishFile('agent-ops', path)

        expect(vi.mocked(fetchRawFile).mock.calls.at(-1)?.[2]).toBe('reports/q3.pdf')
        expect(db.chainsOn('published_files').flat().find(call => call.method === 'eq' && call.args[0] === 'source_path')?.args[1]).toBe('reports/q3.pdf')
        expect(db.writes('published_files')[0].payload).toMatchObject({ source_path: 'reports/q3.pdf' })
    })

    it('streams a video past 25 MB to Storage instead of holding it in memory', async () => {
        const { bucket } = withPublished(null)
        engineServes('video/mp4', 120 * MB)

        const result = await publishFile('agent-ops', 'videos/launch.mp4', undefined, { scope: 'shared' })

        expect(result.size).toBe(120 * MB)
        expect(bucket.upload.mock.calls[0][1]).toBeInstanceOf(ReadableStream)
    })

    it('refuses a file past 200 MB, and a page past 25 MB, before reading it', async () => {
        const { bucket } = withPublished(null)
        engineServes('video/mp4', 240 * MB)
        await expect(publishFile('agent-ops', 'videos/long.mp4', undefined, { scope: 'shared' })).rejects.toThrow('max 200 MB')

        engineServes('text/html', 30 * MB)
        await expect(publishFile('agent-ops', 'pages/huge.html')).rejects.toThrow('max 25 MB')
        expect(bucket.upload).not.toHaveBeenCalled()
    })

    // The Markdown and CSV viewers read the whole file on every open, the thumbnail the whole image.
    it.each([
        ['image/png', 'shots/huge.png'],
        ['application/octet-stream', 'exports/huge.csv'],
        ['text/plain', 'notes/huge.md'],
    ])('keeps a %s file the hub reads whole (%s) to 25 MB', async (contentType, path) => {
        const { bucket } = withPublished(null)
        engineServes(contentType, 30 * MB)
        await expect(publishFile('agent-ops', path)).rejects.toThrow('max 25 MB')
        expect(bucket.upload).not.toHaveBeenCalled()
    })
})

// An engine that keeps published files copies them itself: no byte goes through the hub nor Storage.
describe('publishing on the machine of the workspace', () => {
    const PATH = 'work/daily-brief.html'
    const SLUG_ONLINE = 'work-daily-brief-psd2ntqk2t'
    const BASE = '/agents/engine-agent/published'
    const online = { id: 'link-1', workspace_id: 7, agent_id: 'agent-ops', slug: SLUG_ONLINE, source_path: PATH, title: 'Daily Brief', public_url: null, kind: 'file', storage_key: `${SLUG_ONLINE}/1700000000000/0`, stored_on: 'machine', files: null, thumbnail_key: `${SLUG_ONLINE}/1700000000000/thumb.png`, data_tables: null, access: 'public', requested_access: null, invited: [], password_hash: null, access_version: 1 }

    function world(existing: (Partial<Omit<typeof online, 'thumbnail_key'>> & { thumbnail_key?: string | null }) | null, upsertError: { message: string } | null = null) {
        const bucket = { upload: vi.fn(), remove: vi.fn(async () => ({ error: null })) }
        const db = fakeSupabase((table, calls) => {
            if (table === 'agents') return { data: { engine_agent_id: 'engine-agent', space_id: 'space-1', workspace_id: 7 } }
            if (table !== 'published_files') return undefined
            if (calls.some(call => call.method === 'upsert')) return { error: upsertError }
            if (calls.some(call => call.method === 'delete')) return {}
            return calls.some(call => call.method === 'eq' && (call.args[0] === 'source_path' || call.args[1] === SLUG_ONLINE)) ? { data: existing } : { data: null }
        })
        Object.assign(db.client, { storage: { from: () => bucket } })
        return Object.assign(withServiceRole(db), { bucket })
    }
    const removed = () => vi.mocked(deleteFile).mock.calls.map(call => call.slice(1))

    beforeEach(() => {
        vi.stubEnv('PUBLISH_HOST', 'rerun.site')
        vi.mocked(supportsPublishedFiles).mockResolvedValue(true)
        vi.mocked(copyPublishedVersion).mockClear()
        vi.mocked(deleteFile).mockClear()
    })
    afterEach(() => {
        vi.mocked(supportsPublishedFiles).mockResolvedValue(false)
        vi.unstubAllEnvs()
    })

    it('asks the engine for a copy, and points the link at it', async () => {
        const db = world(null)

        const { slug, size } = await publishFile('agent-ops', PATH, 'daily-brief')

        const [, agent, copy] = vi.mocked(copyPublishedVersion).mock.calls[0]
        expect(agent).toBe('engine-agent')
        expect(copy).toMatchObject({ scope: 'agent', paths: [PATH], slug })
        expect(db.writes('published_files')[0].payload).toMatchObject({ stored_on: 'machine', storage_key: `${slug}/${copy.version}/0`, title: 'Daily Brief' })
        expect(size).toBe(1000)
        expect(db.bucket.upload).not.toHaveBeenCalled()
        expect(removed()).toEqual([])
    })

    it('removes the version it replaces, its thumbnail with it, once the link points at the new one', async () => {
        const db = world(online)

        await publishFile('agent-ops', PATH)

        expect(db.writes('published_files')[0].payload).toMatchObject({ slug: SLUG_ONLINE, thumbnail_key: null })
        expect(removed()).toEqual([[BASE, `${SLUG_ONLINE}/1700000000000`]])
    })

    it('brings a link of the bucket over when it is published again', async () => {
        const db = world({ ...online, stored_on: 'bucket', storage_key: `7/${SLUG_ONLINE}/daily-brief.html`, thumbnail_key: null })

        await publishFile('agent-ops', PATH)

        expect(db.writes('published_files')[0].payload).toMatchObject({ stored_on: 'machine' })
        expect(db.bucket.remove).toHaveBeenCalledWith([`7/${SLUG_ONLINE}/daily-brief.html`])
        expect(removed()).toEqual([])
    })

    it('leaves the version online untouched when the new one cannot be recorded', async () => {
        world(online, { message: 'timeout' })

        await expect(publishFile('agent-ops', PATH)).rejects.toThrow('timeout')

        const { version } = vi.mocked(copyPublishedVersion).mock.calls[0][2]
        expect(removed()).toEqual([[BASE, `${SLUG_ONLINE}/${version}`]])
    })

    it('refuses a page that grew past its limit during the copy, and removes the copy', async () => {
        const db = world(null)
        vi.mocked(copyPublishedVersion).mockResolvedValueOnce([30 * 1024 * 1024])

        await expect(publishFile('agent-ops', PATH)).rejects.toThrow('max 25 MB')

        expect(db.writes('published_files')).toEqual([])
        expect(removed()).toHaveLength(1)
    })

    it('names the file the engine did not find', async () => {
        world(null)
        vi.mocked(copyPublishedVersion).mockRejectedValueOnce(new EngineRequestError('not found', 404))

        await expect(publishFile('agent-ops', PATH)).rejects.toThrow(`File not found in workspace: ${PATH}`)
    })

    it('stops the link before it removes the files', async () => {
        const db = world(online)
        let linkGone = false
        vi.mocked(deleteFile).mockImplementationOnce(async () => void (linkGone = db.writes('published_files').some(write => write.method === 'delete')))

        await unpublishFile('agent-ops', { slug: SLUG_ONLINE }, { kind: 'coworker', agentId: 'agent-ops' } as never)

        expect(removed()).toEqual([[BASE, SLUG_ONLINE]])
        expect(linkGone).toBe(true)
    })

    it('unpublishes even when the machine does not answer', async () => {
        world(online)
        vi.mocked(deleteFile).mockRejectedValueOnce(new Error('unreachable'))

        await expect(unpublishFile('agent-ops', { slug: SLUG_ONLINE }, { kind: 'coworker', agentId: 'agent-ops' } as never)).resolves.toMatchObject({ status: 'unpublished' })
    })

    it('gives the thumbnail an address of the hub, new with each version', async () => {
        withServiceRole(fakeSupabase(table => (table === 'published_files' ? { data: [{ ...row(SLUG_ONLINE, 'Daily Brief', 'text/html'), ...online }] } : undefined)))

        const { files } = await listPublished('agent-ops')

        expect(files[0].thumbnailUrl).toBe(`/api/files/raw?scope=published-thumbnail&slug=${SLUG_ONLINE}&v=1700000000000&workspace=7`)
    })
})
